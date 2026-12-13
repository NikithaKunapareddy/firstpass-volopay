import uuid
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies import get_current_auth
from app.schemas.audit import ActivityEventResponse, DashboardSummaryResponse
from app.schemas.buyer import (
    BuyerCreate,
    BuyerRequirementsResponse,
    BuyerRequirementsUpdate,
    BuyerResponse,
    BuyerUpdate,
)
from app.security.auth import AuthContext
from app.services import activity_service, buyer_service, report_service

router = APIRouter(tags=["buyers", "dashboard"])


@router.get("/api/v1/dashboard/summary", response_model=DashboardSummaryResponse)
async def dashboard_summary(
    currency: str | None = Query(default=None, min_length=3, max_length=10),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await report_service.get_dashboard_summary(db, auth.workspace_id, currency=currency.upper() if currency else None)


@router.get("/api/v1/dashboard/recent-activity", response_model=list[ActivityEventResponse])
async def dashboard_recent_activity(
    limit: int = Query(default=20, ge=1, le=100),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await activity_service.list_activity_events(
        db, workspace_id=auth.workspace_id, limit=limit
    )


@router.get("/api/v1/activity", response_model=list[ActivityEventResponse])
async def list_activity(
    entity_type: str | None = None,
    entity_id: uuid.UUID | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await activity_service.list_activity_events(
        db,
        workspace_id=auth.workspace_id,
        entity_type=entity_type,
        entity_id=entity_id,
        limit=limit,
    )


@router.get("/api/v1/buyers", response_model=list[BuyerResponse])
async def list_buyers(
    search: str | None = None,
    include_inactive: bool = False,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    buyers = await buyer_service.list_buyers(
        db, auth.workspace_id, search=search, include_inactive=include_inactive
    )
    for b in buyers:
        if b.requirements is not None:
            b.requirements.document_requirements = b.document_requirements  # type: ignore[attr-defined]
    return buyers


@router.post("/api/v1/buyers", response_model=BuyerResponse, status_code=201)
async def create_buyer(
    payload: BuyerCreate,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await buyer_service.create_buyer(db, auth, payload)


@router.get("/api/v1/buyers/{buyer_id}", response_model=BuyerResponse)
async def get_buyer(
    buyer_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    b = await buyer_service.get_buyer(db, auth.workspace_id, buyer_id)
    if b.requirements is not None:
        b.requirements.document_requirements = b.document_requirements  # type: ignore[attr-defined]
    return b


@router.patch("/api/v1/buyers/{buyer_id}", response_model=BuyerResponse)
async def update_buyer(
    buyer_id: uuid.UUID,
    payload: BuyerUpdate,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await buyer_service.update_buyer(db, auth, buyer_id, payload)


@router.delete("/api/v1/buyers/{buyer_id}")
async def delete_buyer(
    buyer_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await buyer_service.archive_buyer(db, auth, buyer_id)


@router.get("/api/v1/buyers/{buyer_id}/requirements", response_model=BuyerRequirementsResponse)
async def get_buyer_requirements(
    buyer_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    b = await buyer_service.get_buyer(db, auth.workspace_id, buyer_id)
    if b.requirements is None:
        req = await buyer_service.upsert_buyer_requirements(
            db, auth, buyer_id, BuyerRequirementsUpdate(accepted_currency=b.default_currency)
        )
        return req
    b.requirements.document_requirements = b.document_requirements  # type: ignore[attr-defined]
    return b.requirements


@router.put("/api/v1/buyers/{buyer_id}/requirements", response_model=BuyerRequirementsResponse)
async def update_buyer_requirements(
    buyer_id: uuid.UUID,
    payload: BuyerRequirementsUpdate,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await buyer_service.upsert_buyer_requirements(db, auth, buyer_id, payload)


@router.get("/api/v1/buyers/{buyer_id}/rule-versions")
async def list_buyer_rule_versions(
    buyer_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    versions = await buyer_service.list_buyer_rule_versions(db, auth.workspace_id, buyer_id)
    return [
        {
            "id": str(v.id),
            "version_number": v.version_number,
            "changed_fields": v.changed_fields,
            "previous_snapshot": v.previous_snapshot,
            "new_snapshot": v.new_snapshot,
            "changed_by_label": v.changed_by_label,
            "created_at": v.created_at.isoformat(),
        }
        for v in versions
    ]
