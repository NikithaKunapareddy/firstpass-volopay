"""supabase_rls_policies

Revision ID: 0002_rls
Revises: c6c0af94f36b
Create Date: 2026-12-12 00:35:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_rls"
down_revision: Union[str, Sequence[str], None] = "c6c0af94f36b"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

WORKSPACE_SCOPED_TABLES = [
    "workspace_members",
    "buyer_profiles",
    "buyer_requirements",
    "buyer_document_requirements",
    "purchase_orders",
    "purchase_order_lines",
    "goods_receipts",
    "goods_receipt_lines",
    "invoice_cases",
    "invoice_lines",
    "documents",
    "validation_runs",
    "validation_findings",
    "finding_resolutions",
    "activity_events",
    "mcp_api_keys",
]


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    # Helper function in public schema to check Supabase auth.uid() membership
    op.execute(
        sa.text(
            """
            CREATE OR REPLACE FUNCTION public.firstpass_is_workspace_member(ws_id uuid)
            RETURNS boolean
            LANGUAGE sql
            SECURITY DEFINER
            STABLE
            AS $$
                SELECT EXISTS (
                    SELECT 1
                    FROM public.workspace_members wm
                    WHERE wm.workspace_id = ws_id
                      AND wm.user_id = auth.uid()
                );
            $$;
            """
        )
    )

    op.execute(sa.text("ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;"))
    op.execute(
        sa.text(
            """
            CREATE POLICY workspace_select_member ON public.workspaces
            FOR SELECT TO authenticated
            USING (public.firstpass_is_workspace_member(id));
            """
        )
    )

    for table in WORKSPACE_SCOPED_TABLES:
        op.execute(sa.text(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY;"))
        op.execute(
            sa.text(
                f"""
                CREATE POLICY {table}_workspace_isolation ON public.{table}
                FOR ALL TO authenticated
                USING (public.firstpass_is_workspace_member(workspace_id))
                WITH CHECK (public.firstpass_is_workspace_member(workspace_id));
                """
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    for table in WORKSPACE_SCOPED_TABLES:
        op.execute(sa.text(f"DROP POLICY IF EXISTS {table}_workspace_isolation ON public.{table};"))
        op.execute(sa.text(f"ALTER TABLE public.{table} DISABLE ROW LEVEL SECURITY;"))

    op.execute(sa.text("DROP POLICY IF EXISTS workspace_select_member ON public.workspaces;"))
    op.execute(sa.text("ALTER TABLE public.workspaces DISABLE ROW LEVEL SECURITY;"))
    op.execute(sa.text("DROP FUNCTION IF EXISTS public.firstpass_is_workspace_member(uuid);"))
