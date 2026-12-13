# FirstPass System Architecture

## 1. High-Level Overview

FirstPass is a supplier-owned, multi-buyer invoice-readiness and exception-resolution SaaS platform. It separates AI reasoning (performed externally by Claude) from deterministic business rules and persistence (executed inside FirstPass).

```text
                  SUPPLIER USER
                        |
        +---------------+---------------+
        |                               |
   CLAUDE CHAT                     FIRSTPASS UI
 (External Reasoning)            (Next.js App Router)
        |                               |
  Streamable HTTP                       | HTTPS REST JSON
  (X-FirstPass-API-Key)                 | (Bearer JWT)
        |                               |
        +---------------+---------------+
                        |
                 FASTAPI BACKEND
             (/mcp  +  /api/v1/*)
                        |
         +--------------+--------------+
         |              |              |
   DETERMINISTIC    SHARED         WORKSPACE
    VALIDATION     SERVICES         STORAGE
      ENGINE     (Decimal/Audit)   (Supabase /
         |              |           Local Signed)
         +--------------+--------------+
                        |
              POSTGRESQL + SUPABASE
             (17 Tables + RLS + Auth)
```

## 2. Core Architectural Principles

1. **Zero AI inside FirstPass**:
   - No OpenAI, Anthropic, Gemini, OCR, or embedding SDKs or API keys exist anywhere in the codebase.
   - All validation checks use pure Python `Decimal` arithmetic, exact SKU/ID matching, date comparison, syntactic GSTIN checks, and SHA-256 document hashing.
2. **Single Shared Service Layer**:
   - Both the REST API (`backend/app/routers/*`) and the 13 MCP tools (`backend/app/mcp/server.py`) invoke the exact same service modules (`backend/app/services/*`) and validation engine (`backend/app/validators/invoice_validator.py`).
   - There is no divergent validation logic between Claude and the web UI.
3. **Workspace Isolation & Defense in Depth**:
   - Every business table carries `workspace_id`.
   - Every repository/service query explicitly scopes by the authenticated `AuthContext.workspace_id`.
   - PostgreSQL Row Level Security (RLS) policies in Alembic migration `0002_rls` provide an independent database-level isolation layer for Supabase `authenticated` roles.
4. **Honest Evidence & File Provenance**:
   - Metadata filenames supplied by Claude (`source_document_names`) are stored distinctly from files actually uploaded to private Storage (`documents` table).
   - Missing required storage files always block submission readiness even if Claude noted a filename.
5. **Immutable Audit & Validation History**:
   - Every validation run creates a new `validation_runs` row and new `validation_findings` rows without deleting prior runs.
   - Every resolution or waiver appends a `finding_resolutions` row and logs an `activity_events` record.

## 3. Enterprise 3D & Interactive UI Layer

- **Three.js WebGL Visualizers**: `ThreePrismHero` (crystalline core, orbital torus rings, mouse parallax) and `ThreeNetworkBg` (split-screen login mesh).
- **HTML5 2D Canvas Telemetry**: `FinancialCanvasWave` (`requestAnimationFrame` harmonic waveform with pointer-reactive focus).
- **Kinetic Primitives & 3D Perspective**: Framer Motion `Button` variants (`spectrum`, `emerald`, `violet`, `amber`, `primary`, `danger`) with specular sheen and `TiltCard3D` perspective cards.
- **Validation Dependency Graph**: Interactive React Flow (`@xyflow/react`) pipeline diagram in `ValidationPipelineFlow` reflecting real backend run results per node.

