import uuid
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from mcp.server.mcpserver.exceptions import ToolError

from app.config import get_settings
from app.database import get_db
from app.dependencies import get_current_auth
from app.mcp import server as mcp_server
from app.mcp.auth_middleware import current_mcp_auth
from app.mcp.tool_catalog import MCP_TOOLS_CATALOG
from app.schemas.audit import (
    McpApiKeyCreatedResponse,
    McpApiKeyCreateRequest,
    McpApiKeyResponse,
)
from app.security.auth import AuthContext
from app.services import mcp_key_service

router = APIRouter(tags=["mcp-settings"])


@router.get("/api/v1/mcp/info")
async def get_mcp_info(auth: AuthContext = Depends(get_current_auth)):
    settings = get_settings()
    endpoint = f"{settings.BACKEND_URL.rstrip('/')}/mcp"
    schemas = {item.name: item for item in await mcp_server.mcp.list_tools()}
    return {
        "status": "online",
        "transport": "streamable-http",
        "protocol_sdk": "mcp-python-sdk-v2",
        "endpoint_url": endpoint,
        "auth_header": "X-FirstPass-API-Key",
        "workspace_id": str(auth.workspace_id),
        "tools": [
            {**item, "input_schema": schemas[item["name"]].input_schema,
             "output_schema": schemas[item["name"]].output_schema}
            for item in MCP_TOOLS_CATALOG if item["name"] in schemas
        ],
    }


@router.get("/api/v1/mcp/keys", response_model=list[McpApiKeyResponse])
async def list_keys(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await mcp_key_service.list_mcp_keys(db, auth.workspace_id)


@router.post("/api/v1/mcp/keys", response_model=McpApiKeyCreatedResponse, status_code=201)
async def create_key(
    payload: McpApiKeyCreateRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    record, raw_key = await mcp_key_service.create_mcp_key(
        db,
        auth,
        name=payload.name,
        scopes=payload.scopes,
        expires_in_days=payload.expires_in_days,
    )
    return McpApiKeyCreatedResponse(
        id=record.id,
        name=record.name,
        key_prefix=record.key_prefix,
        scopes=record.scopes,
        last_used_at=record.last_used_at,
        expires_at=record.expires_at,
        revoked_at=record.revoked_at,
        created_at=record.created_at,
        raw_key=raw_key,
    )


@router.post("/api/v1/mcp/keys/{key_id}/revoke", response_model=McpApiKeyResponse)
async def revoke_key(
    key_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await mcp_key_service.revoke_mcp_key(db, auth, key_id)


class McpPlaygroundRequest(BaseModel):
    tool_name: str
    arguments: dict = Field(default_factory=dict)


@router.post("/api/v1/mcp/playground")
async def execute_mcp_tool_playground(
    payload: McpPlaygroundRequest,
    auth: AuthContext = Depends(get_current_auth),
):
    """Execute a registered MCP tool through the exact same MCP server handler."""
    allowed_names = {t["name"] for t in MCP_TOOLS_CATALOG}
    if payload.tool_name not in allowed_names:
        raise HTTPException(status_code=404, detail=f"Unknown MCP tool: {payload.tool_name}")

    token = current_mcp_auth.set(auth)
    try:
        result = await mcp_server.mcp.call_tool(payload.tool_name, payload.arguments)
        return {"tool_name": payload.tool_name, "result": result.model_dump(mode="json", by_alias=True, exclude_none=True)}
    except ToolError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid tool arguments: {exc}") from exc
    finally:
        current_mcp_auth.reset(token)
