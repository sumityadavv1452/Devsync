import secrets
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import RedirectResponse
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.core.security import (
    create_access_token,
    create_oauth_state_token,
    create_refresh_token,
    decode_token,
    encrypt_secret,
    hash_password,
    verify_password,
)
from app.models.user import User
from app.schemas.auth import (
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
    UserOut,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])

GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize"
GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token"
GITHUB_USER_URL = "https://api.github.com/user"
GITHUB_EMAILS_URL = "https://api.github.com/user/emails"
GITHUB_SCOPES = "read:user user:email repo admin:repo_hook"


def _build_token_response(user: User) -> TokenResponse:
    subject = str(user.id)
    access_token = create_access_token(subject=subject)
    refresh_token = create_refresh_token(subject=subject)
    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=UserOut.from_user(user),
    )


async def _ensure_unique_username(db: AsyncSession, base_username: str) -> str:
    candidate = "".join(
        ch for ch in base_username if ch.isalnum() or ch in {"_", "-"}
    )[:48]
    if len(candidate) < 3:
        candidate = f"dev_{secrets.token_hex(3)}"

    existing = await db.execute(select(User.id).where(User.username == candidate))
    if existing.scalar_one_or_none() is None:
        return candidate

    for _ in range(5):
        suffixed = f"{candidate[:40]}_{secrets.token_hex(3)}"
        check = await db.execute(select(User.id).where(User.username == suffixed))
        if check.scalar_one_or_none() is None:
            return suffixed

    return f"user_{secrets.token_hex(6)}"


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new account with email and password",
)
async def register(
    payload: RegisterRequest,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    normalized_email = payload.email.lower()
    existing = await db.execute(
        select(User).where(
            or_(User.email == normalized_email, User.username == payload.username)
        )
    )
    conflict = existing.scalar_one_or_none()
    if conflict is not None:
        detail = (
            "Email already registered"
            if conflict.email == normalized_email
            else "Username already taken"
        )
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)

    user = User(
        email=normalized_email,
        username=payload.username,
        hashed_password=hash_password(payload.password),
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return _build_token_response(user)


@router.post(
    "/login",
    response_model=TokenResponse,
    summary="Authenticate with email and password",
)
async def login(
    payload: LoginRequest,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    normalized_email = payload.email.lower()
    result = await db.execute(select(User).where(User.email == normalized_email))
    user = result.scalar_one_or_none()

    if (
        user is None
        or user.hashed_password is None
        or not verify_password(payload.password, user.hashed_password)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    return _build_token_response(user)


@router.post(
    "/refresh",
    response_model=TokenResponse,
    summary="Issue a fresh access and refresh token pair",
)
async def refresh_tokens(
    payload: RefreshRequest,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    try:
        decoded = decode_token(payload.refresh_token, expected_type="refresh")
        user_id = decoded["sub"]
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token",
        ) from exc

    from uuid import UUID

    try:
        parsed_id = UUID(str(user_id))
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token subject",
        ) from exc

    result = await db.execute(select(User).where(User.id == parsed_id))
    user = result.scalar_one_or_none()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
        )

    return _build_token_response(user)


@router.get(
    "/me",
    response_model=UserOut,
    summary="Return the currently authenticated user",
)
async def read_current_user(current_user: User = Depends(get_current_user)) -> UserOut:
    return UserOut.from_user(current_user)


@router.get(
    "/github/login",
    summary="Redirect user to GitHub OAuth2 authorization screen",
)
async def github_login() -> RedirectResponse:
    if not settings.GITHUB_CLIENT_ID:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GitHub OAuth is not configured on this server",
        )

    state = create_oauth_state_token()
    params = urlencode(
        {
            "client_id": settings.GITHUB_CLIENT_ID,
            "redirect_uri": settings.GITHUB_OAUTH_REDIRECT_URI,
            "scope": GITHUB_SCOPES,
            "state": state,
        }
    )
    return RedirectResponse(
        url=f"{GITHUB_AUTHORIZE_URL}?{params}",
        status_code=status.HTTP_302_FOUND,
    )


@router.get(
    "/github/callback",
    summary="Handle GitHub OAuth2 callback, upsert user, and redirect with JWT",
)
async def github_callback(
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> RedirectResponse:
    frontend_callback = f"{settings.FRONTEND_URL.rstrip('/')}/auth/callback"

    if error:
        return RedirectResponse(
            url=f"{frontend_callback}?{urlencode({'error': error})}",
            status_code=status.HTTP_302_FOUND,
        )

    if not code or not state:
        return RedirectResponse(
            url=f"{frontend_callback}?{urlencode({'error': 'missing_code_or_state'})}",
            status_code=status.HTTP_302_FOUND,
        )

    try:
        decode_token(state, expected_type="oauth_state")
    except jwt.PyJWTError:
        return RedirectResponse(
            url=f"{frontend_callback}?{urlencode({'error': 'invalid_oauth_state'})}",
            status_code=status.HTTP_302_FOUND,
        )

    if not settings.GITHUB_CLIENT_ID or not settings.GITHUB_CLIENT_SECRET:
        return RedirectResponse(
            url=f"{frontend_callback}?{urlencode({'error': 'github_oauth_unconfigured'})}",
            status_code=status.HTTP_302_FOUND,
        )

    async with httpx.AsyncClient(timeout=15.0) as client:
        token_res = await client.post(
            GITHUB_TOKEN_URL,
            headers={"Accept": "application/json"},
            data={
                "client_id": settings.GITHUB_CLIENT_ID,
                "client_secret": settings.GITHUB_CLIENT_SECRET,
                "code": code,
                "redirect_uri": settings.GITHUB_OAUTH_REDIRECT_URI,
            },
        )
        if token_res.status_code != 200:
            return RedirectResponse(
                url=f"{frontend_callback}?{urlencode({'error': 'github_token_exchange_failed'})}",
                status_code=status.HTTP_302_FOUND,
            )

        token_data = token_res.json()
        gh_access_token = token_data.get("access_token")
        if not gh_access_token:
            return RedirectResponse(
                url=f"{frontend_callback}?{urlencode({'error': 'github_access_token_missing'})}",
                status_code=status.HTTP_302_FOUND,
            )

        gh_headers = {
            "Authorization": f"Bearer {gh_access_token}",
            "Accept": "application/vnd.github+json",
        }
        profile_res = await client.get(GITHUB_USER_URL, headers=gh_headers)
        if profile_res.status_code != 200:
            return RedirectResponse(
                url=f"{frontend_callback}?{urlencode({'error': 'github_profile_fetch_failed'})}",
                status_code=status.HTTP_302_FOUND,
            )
        profile = profile_res.json()

        email = profile.get("email")
        if not email:
            emails_res = await client.get(GITHUB_EMAILS_URL, headers=gh_headers)
            if emails_res.status_code == 200:
                emails_list = emails_res.json()
                primary_verified = next(
                    (
                        item["email"]
                        for item in emails_list
                        if item.get("primary") and item.get("verified")
                    ),
                    None,
                )
                any_verified = next(
                    (item["email"] for item in emails_list if item.get("verified")),
                    None,
                )
                email = primary_verified or any_verified

    github_id = int(profile["id"])
    github_login_name = str(profile.get("login") or f"github_{github_id}")
    avatar_url = profile.get("avatar_url")
    resolved_email = (
        str(email).lower()
        if email
        else f"{github_id}+{github_login_name}@users.noreply.github.com".lower()
    )

    encrypted_token = encrypt_secret(gh_access_token)

    result = await db.execute(select(User).where(User.github_id == github_id))
    user = result.scalar_one_or_none()

    if user is None:
        email_result = await db.execute(
            select(User).where(User.email == resolved_email)
        )
        user = email_result.scalar_one_or_none()

    if user is None:
        unique_username = await _ensure_unique_username(db, github_login_name)
        user = User(
            email=resolved_email,
            username=unique_username,
            avatar_url=avatar_url,
            github_id=github_id,
            github_access_token=encrypted_token,
        )
        db.add(user)
    else:
        user.github_id = github_id
        user.github_access_token = encrypted_token
        if avatar_url:
            user.avatar_url = avatar_url

    await db.commit()
    await db.refresh(user)

    tokens = _build_token_response(user)
    redirect_params = urlencode(
        {
            "token": tokens.access_token,
            "refresh_token": tokens.refresh_token,
        }
    )
    return RedirectResponse(
        url=f"{frontend_callback}?{redirect_params}",
        status_code=status.HTTP_302_FOUND,
    )
