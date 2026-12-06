import asyncio

import httpx

_http_client: httpx.AsyncClient | None = None
_http_loop: asyncio.AbstractEventLoop | None = None


def get_http_client() -> httpx.AsyncClient:
    """Return a shared pooled httpx.AsyncClient bound to the active event loop."""
    global _http_client, _http_loop
    try:
        current_loop = asyncio.get_running_loop()
    except RuntimeError:
        current_loop = None

    if (
        _http_client is None
        or _http_client.is_closed
        or _http_loop is not current_loop
        or (_http_loop is not None and _http_loop.is_closed())
    ):
        _http_client = httpx.AsyncClient(
            timeout=httpx.Timeout(20.0, connect=5.0),
            limits=httpx.Limits(max_connections=100, max_keepalive_connections=20),
        )
        _http_loop = current_loop
    return _http_client


async def close_http_client() -> None:
    """Close the shared httpx.AsyncClient on application shutdown."""
    global _http_client, _http_loop
    if _http_client is not None and not _http_client.is_closed:
        await _http_client.aclose()
    _http_client = None
    _http_loop = None
