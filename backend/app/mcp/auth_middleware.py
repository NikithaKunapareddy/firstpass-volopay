import contextvars
import json
from starlette.types import ASGIApp, Receive, Scope, Send

from app.database import AsyncSessionLocal
from app.security.auth import AuthContext
from app.services.mcp_key_service import authenticate_mcp_key

current_mcp_auth: contextvars.ContextVar[AuthContext | None] = contextvars.ContextVar(
    "current_mcp_auth", default=None
)


async def _send_json_error(send: Send, status_code: int, payload: dict) -> None:
    body = json.dumps(payload).encode("utf-8")
    await send(
        {
            "type": "http.response.start",
            "status": status_code,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode("ascii")),
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})


class McpAuthMiddleware:
    """Authenticates every /mcp request using X-FirstPass-API-Key before reaching MCPServer."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        if path.rstrip("/") != "/mcp":
            await _send_json_error(send, 404, {"detail": "Not Found"})
            return

        # Normalize /mcp/ -> /mcp so Starlette route matches without redirect
        if path != "/mcp":
            scope = dict(scope, path="/mcp")

        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        raw_key = headers.get("x-firstpass-api-key", "").strip()
        if not raw_key:
            auth_header = headers.get("authorization", "").strip()
            if auth_header.lower().startswith("bearer "):
                raw_key = auth_header[7:].strip()
        if not raw_key:
            await _send_json_error(
                send,
                401,
                {
                    "error": "unauthorized",
                    "detail": "Missing X-FirstPass-API-Key header.",
                },
            )
            return

        async with AsyncSessionLocal() as db:
            auth_ctx = await authenticate_mcp_key(db, raw_key)

        if auth_ctx is None:
            await _send_json_error(
                send,
                401,
                {
                    "error": "unauthorized",
                    "detail": "Invalid, expired, or revoked FirstPass MCP API key.",
                },
            )
            return

        token = current_mcp_auth.set(auth_ctx)
        try:
            await self.app(scope, receive, send)
        finally:
            current_mcp_auth.reset(token)
