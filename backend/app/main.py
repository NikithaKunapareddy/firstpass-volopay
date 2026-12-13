from contextlib import asynccontextmanager
import logging
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.config import get_settings
from app.database import AsyncSessionLocal
from app.mcp.auth_middleware import McpAuthMiddleware
from app.mcp.server import create_mcp_asgi_app, mcp
from app.routers import auth, buyers, documents, enterprise, invoices, mcp_keys, purchase_orders, reports

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("firstpass")


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with mcp.session_manager.run():
        logger.info("FirstPass backend & MCP session manager started.")
        yield
        logger.info("FirstPass backend shutting down.")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="FirstPass API & MCP Server",
        version="0.1.0",
        description="Supplier-owned multi-buyer invoice readiness and exception-resolution platform.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=500,
            content={"detail": "Internal server error"},
        )

    @app.get("/healthz", tags=["health"])
    async def healthz():
        return {"status": "ok", "service": "firstpass-backend"}

    @app.get("/api/v1/health", tags=["health"])
    async def api_health():
        db_ok = True
        try:
            async with AsyncSessionLocal() as session:
                await session.execute(text("SELECT 1"))
        except Exception:
            db_ok = False
        return {
            "status": "ok" if db_ok else "degraded",
            "database": "connected" if db_ok else "error",
            "mcp_endpoint": f"{settings.BACKEND_URL.rstrip('/')}/mcp",
            "ai_inside_app": False,
        }

    app.include_router(auth.router)
    app.include_router(buyers.router)
    app.include_router(purchase_orders.router)
    app.include_router(invoices.router)
    app.include_router(documents.router)
    app.include_router(reports.router)
    app.include_router(mcp_keys.router)
    app.include_router(enterprise.router)

    # Mount authenticated Streamable HTTP MCP server at /mcp
    mcp_starlette_app = create_mcp_asgi_app()
    app.mount("/", McpAuthMiddleware(mcp_starlette_app))

    return app


app = create_app()
