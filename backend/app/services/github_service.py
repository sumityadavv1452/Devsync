import re
from typing import Any

import httpx
from fastapi import status

from app.core.http_client import get_http_client
from app.schemas.github import GitHubCommitOut, GitHubPullOut, GitHubRepoOut

GITHUB_API_BASE = "https://api.github.com"
TASK_KEY_PATTERN = re.compile(r"\b([A-Z]{2,16}-\d+)\b")
CLOSING_KEY_PATTERN = re.compile(
    r"\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#?([A-Z]{2,16}-\d+)\b",
    re.IGNORECASE,
)


class GitHubAPIError(Exception):
    """Domain exception mapped to clear HTTP responses for GitHub API failures."""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def extract_task_keys(text: str | None) -> list[str]:
    """Extract unique uppercase DevSync task keys (e.g. DEV-12) from text."""
    if not text:
        return []
    seen: list[str] = []
    for match in TASK_KEY_PATTERN.findall(text.upper()):
        if match not in seen:
            seen.append(match)
    return seen


def extract_closing_task_keys(text: str | None) -> set[str]:
    """Extract task keys preceded by closing keywords like closes/fixes/resolves."""
    if not text:
        return set()
    return {match.upper() for match in CLOSING_KEY_PATTERN.findall(text)}


class GitHubService:
    """Async GitHub REST API v3 client wrapper."""

    @staticmethod
    def _headers(token: str, accept: str = "application/vnd.github+json") -> dict[str, str]:
        return {
            "Authorization": f"Bearer {token}",
            "Accept": accept,
            "X-GitHub-Api-Version": "2022-11-28",
        }

    @staticmethod
    def _raise_for_github_status(response: httpx.Response, context: str) -> None:
        if response.status_code == 401:
            raise GitHubAPIError(
                status.HTTP_401_UNAUTHORIZED,
                "GitHub access token is invalid or expired. Please reconnect your GitHub account.",
            )
        if response.status_code == 403:
            raise GitHubAPIError(
                status.HTTP_403_FORBIDDEN,
                "GitHub API access forbidden or rate-limited. Reconnect GitHub with repo and admin:repo_hook scopes.",
            )
        if response.status_code == 404:
            raise GitHubAPIError(
                status.HTTP_404_NOT_FOUND,
                f"GitHub resource not found while attempting to {context}.",
            )
        if response.status_code >= 400:
            raise GitHubAPIError(
                status.HTTP_502_BAD_GATEWAY,
                f"GitHub API error ({response.status_code}) while attempting to {context}.",
            )

    async def list_user_repos(self, token: str) -> list[GitHubRepoOut]:
        client = get_http_client()
        response = await client.get(
            f"{GITHUB_API_BASE}/user/repos",
            headers=self._headers(token),
            params={
                "sort": "updated",
                "direction": "desc",
                "per_page": 100,
                "affiliation": "owner,collaborator,organization_member",
            },
        )
        self._raise_for_github_status(response, "list repositories")
        payload: list[dict[str, Any]] = response.json()
        return [
            GitHubRepoOut(
                full_name=repo["full_name"],
                name=repo["name"],
                private=bool(repo.get("private", False)),
                default_branch=repo.get("default_branch") or "main",
                html_url=repo["html_url"],
                description=repo.get("description"),
                updated_at=repo.get("updated_at"),
            )
            for repo in payload
        ]

    async def get_repo_commits(
        self, token: str, repo_full_name: str, limit: int = 20
    ) -> list[GitHubCommitOut]:
        client = get_http_client()
        response = await client.get(
            f"{GITHUB_API_BASE}/repos/{repo_full_name}/commits",
            headers=self._headers(token),
            params={"per_page": limit},
        )
        self._raise_for_github_status(response, f"fetch commits for {repo_full_name}")
        payload: list[dict[str, Any]] = response.json()
        commits: list[GitHubCommitOut] = []
        for item in payload:
            commit_data = item.get("commit", {})
            author_meta = commit_data.get("author") or {}
            gh_author = item.get("author") or {}
            message = commit_data.get("message") or ""
            sha = item["sha"]
            commits.append(
                GitHubCommitOut(
                    sha=sha,
                    short_sha=sha[:7],
                    message=message,
                    author_name=author_meta.get("name")
                    or gh_author.get("login")
                    or "unknown",
                    author_login=gh_author.get("login"),
                    author_avatar_url=gh_author.get("avatar_url"),
                    html_url=item["html_url"],
                    committed_at=author_meta.get("date"),
                    linked_task_keys=extract_task_keys(message),
                )
            )
        return commits

    async def get_repo_pulls(
        self, token: str, repo_full_name: str, state: str = "all"
    ) -> list[GitHubPullOut]:
        client = get_http_client()
        response = await client.get(
            f"{GITHUB_API_BASE}/repos/{repo_full_name}/pulls",
            headers=self._headers(token),
            params={
                "state": state,
                "sort": "updated",
                "direction": "desc",
                "per_page": 30,
            },
        )
        self._raise_for_github_status(
            response, f"fetch pull requests for {repo_full_name}"
        )
        payload: list[dict[str, Any]] = response.json()
        pulls: list[GitHubPullOut] = []
        for pr in payload:
            user_data = pr.get("user") or {}
            head_data = pr.get("head") or {}
            base_data = pr.get("base") or {}
            combined_text = f"{pr.get('title', '')}\n{pr.get('body') or ''}\n{head_data.get('ref', '')}"
            pulls.append(
                GitHubPullOut(
                    number=int(pr["number"]),
                    title=pr["title"],
                    state=pr["state"],
                    merged=bool(pr.get("merged_at")),
                    author_login=user_data.get("login") or "unknown",
                    author_avatar_url=user_data.get("avatar_url"),
                    head_ref=head_data.get("ref") or "",
                    base_ref=base_data.get("ref") or "main",
                    html_url=pr["html_url"],
                    diff_url=pr["diff_url"],
                    created_at=pr["created_at"],
                    updated_at=pr["updated_at"],
                    linked_task_keys=extract_task_keys(combined_text),
                )
            )
        return pulls

    async def get_pr_diff(
        self,
        token: str,
        repo_full_name: str,
        pr_number: int,
        max_chars: int = 24000,
    ) -> str:
        client = get_http_client()
        response = await client.get(
            f"{GITHUB_API_BASE}/repos/{repo_full_name}/pulls/{pr_number}",
            headers=self._headers(token, accept="application/vnd.github.v3.diff"),
        )
        self._raise_for_github_status(
            response, f"fetch diff for {repo_full_name}#{pr_number}"
        )
        diff_text = response.text
        if len(diff_text) > max_chars:
            return (
                diff_text[:max_chars]
                + "\n\n... [diff truncated to stay within AI context limits]"
            )
        return diff_text

    async def get_pull_request_details(
        self, token: str, repo_full_name: str, pr_number: int
    ) -> dict[str, Any]:
        client = get_http_client()
        response = await client.get(
            f"{GITHUB_API_BASE}/repos/{repo_full_name}/pulls/{pr_number}",
            headers=self._headers(token),
        )
        self._raise_for_github_status(
            response, f"fetch pull request {repo_full_name}#{pr_number}"
        )
        pr = response.json()
        return {
            "number": int(pr["number"]),
            "title": str(pr.get("title") or f"PR #{pr_number}"),
            "body": str(pr.get("body") or ""),
            "head_sha": str((pr.get("head") or {}).get("sha") or "unknown"),
            "html_url": str(pr.get("html_url") or ""),
            "state": str(pr.get("state") or "open"),
            "merged": bool(pr.get("merged_at")),
            "author_login": str((pr.get("user") or {}).get("login") or "unknown"),
        }

    async def post_pr_comment(
        self, token: str, repo_full_name: str, pr_number: int, body: str
    ) -> bool:
        client = get_http_client()
        response = await client.post(
            f"{GITHUB_API_BASE}/repos/{repo_full_name}/issues/{pr_number}/comments",
            headers=self._headers(token),
            json={"body": body},
        )
        return response.status_code in (200, 201)

    async def create_repo_webhook(
        self,
        token: str,
        repo_full_name: str,
        webhook_url: str,
        secret: str,
    ) -> tuple[int | None, str | None]:
        """Register a GitHub webhook; returns (hook_id, warning_message)."""
        client = get_http_client()
        response = await client.post(
            f"{GITHUB_API_BASE}/repos/{repo_full_name}/hooks",
            headers=self._headers(token),
            json={
                "name": "web",
                "active": True,
                "events": ["push", "pull_request", "issues"],
                "config": {
                    "url": webhook_url,
                    "content_type": "json",
                    "secret": secret,
                    "insecure_ssl": "0",
                },
            },
        )

        if response.status_code in (200, 201):
            return int(response.json()["id"]), None

        if response.status_code in (401, 403):
            return (
                None,
                "Repository linked, but GitHub denied webhook creation (requires admin:repo_hook permission).",
            )

        if response.status_code == 422:
            return (
                None,
                "Repository linked, but GitHub skipped webhook registration (hook may already exist or URL is local/unreachable).",
            )

        return (
            None,
            f"Repository linked, but webhook registration returned HTTP {response.status_code}.",
        )


github_service = GitHubService()
