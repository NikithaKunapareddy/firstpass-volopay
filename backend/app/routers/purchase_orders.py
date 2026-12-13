import uuid
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies import get_current_auth
from app.schemas.purchase_order import (
    GoodsReceiptCreate,
    PurchaseOrderCreate,
    PurchaseOrderResponse,
    PurchaseOrderUpdate,
)
from app.security.auth import AuthContext
from app.services import po_service

router = APIRouter(tags=["purchase-orders"])


@router.get("/api/v1/purchase-orders", response_model=list[PurchaseOrderResponse])
async def list_purchase_orders(
    buyer_id: uuid.UUID | None = None,
    status: str | None = None,
    search: str | None = None,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await po_service.list_purchase_orders(
        db,
        auth.workspace_id,
        buyer_id=buyer_id,
        status_filter=status,
        search=search,
    )


@router.post("/api/v1/purchase-orders", response_model=PurchaseOrderResponse, status_code=201)
async def create_purchase_order(
    payload: PurchaseOrderCreate,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await po_service.create_purchase_order(db, auth, payload)


@router.get("/api/v1/purchase-orders/{po_id}", response_model=PurchaseOrderResponse)
async def get_purchase_order(
    po_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await po_service.get_purchase_order(db, auth.workspace_id, po_id)


@router.patch("/api/v1/purchase-orders/{po_id}", response_model=PurchaseOrderResponse)
async def update_purchase_order(
    po_id: uuid.UUID,
    payload: PurchaseOrderUpdate,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await po_service.update_purchase_order(db, auth, po_id, payload)


@router.post("/api/v1/purchase-orders/{po_id}/goods-receipts", response_model=PurchaseOrderResponse, status_code=201)
async def create_goods_receipt(
    po_id: uuid.UUID,
    payload: GoodsReceiptCreate,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await po_service.create_goods_receipt(db, auth, po_id, payload)
