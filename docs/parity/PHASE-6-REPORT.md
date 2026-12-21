# Phase 6 Report — Docs, Wiki & Whiteboards (Confluence / Notion Parity)

## 1. Summary of Implemented Capabilities

Phase 6 introduces multi-tenant **Docs & Wiki** (`docs_wiki`) and **Whiteboard Canvas** (`whiteboard_canvas`), both gated behind per-organization feature flags (default OFF):

- **Database & RLS (`supabase/migrations/20261203_phase6_docs_wiki.sql`, `supabase/database.sql`, `infrastructure/supabase/database.types.ts`):**
  - Added 6 tenant-isolated tables with `org_id NOT NULL`, RLS policies, indexes, and `deleted_at` soft-delete support:
    - `doc_spaces` (`key`, `name`, `is_private`)
    - `doc_pages` (`space_id`, `parent_page_id`, `title`, `slug`, `content_html`, `content_markdown`, `linked_task_ids`, `search_vector` GIN)
    - `doc_page_versions` (immutable historical snapshots per edit/restore)
    - `doc_comments` (inline review comments with `anchor_text`)
    - `doc_page_permissions` (per-page access overrides)
    - `whiteboards` (`space_id`, `title`, `canvas_json`)
- **Domain Layer (`domains/docs/`):**
  - `entities/DocSanitizer.ts`: `sanitizeDocHtml` (using `sanitize-html` allowlist stripping `<script>`, `<iframe>`, inline event handlers, `javascript:` URIs), `slugifyDocTitle`, `exportDocAsMarkdown`, `computeSimpleLineDiff`.
  - `repository/docRepository.ts`: `SupabaseDocRepository` scoped by `orgId`.
  - `usecases/docUsecases.ts`: `createDocSpaceUseCase`, `createDocPageUseCase`, `updateDocPageUseCase`, `restoreDocVersionUseCase`, `exportDocMarkdownUseCase` with `activity_logs` recording and role checks (rejecting `guest` writes and restricting space creation to `admin`/`manager`).
  - `api/docController.ts`: feature-flag checks (`docs_wiki`, `whiteboard_canvas`), `requireRole`, Zod `.strict()` schemas, and Upstash-backed rate limiting.
- **API Routes (`app/api/v1/docs/`):**
  - `spaces/route.ts` (`GET`, `POST`, `DELETE`)
  - `pages/route.ts` (`GET`, `POST`, `PATCH`, `DELETE`)
  - `comments/route.ts` (`GET`, `POST`, `DELETE`)
  - `whiteboards/route.ts` (`GET`, `POST`)
  - All endpoints return `Cache-Control: private, no-cache, no-store, must-revalidate` via `jsonNoCache` and support `checkIdempotencyHeader` on `POST`.
- **Frontend (`components/docs/DocsWorkspace.tsx`, `app/(admin|manager|employee)/.../docs/page.tsx`):**
  - Dynamically loaded via `next/dynamic` (`ssr: false` inside `"use client"` page wrappers) with Spaces sidebar, nested page tree, Markdown/HTML editor, version history + restore, inline comments, `.md` export, and interactive SVG whiteboard tab.
  - Added `"Docs & Wiki"` navigation item to Admin, Manager, and Employee layouts.
- **Docs & Legal Updates (G10):**
  - Updated `README.md`, `docs/01-PRD.md`, `docs/03-ARCHITECTURE.md`, `docs/16-PRIVACY-POLICY.md`, `docs/18-SECURITY-POLICY.md`, and `docs/19-TERMS-AND-CONDITIONS-AUP.md`.

---

## 2. Security Controls Summary

- **XSS Prevention (`domains/docs/entities/DocSanitizer.ts`):** All rich-text HTML is sanitized server-side with `sanitize-html`, allowing only structured prose tags and `http`/`https`/`mailto` links while stripping `<script>`, `<iframe>`, `onerror`, and `javascript:` URIs.
- **Tenant & Role Isolation:** Every table enforces `org_id NOT NULL` + RLS. `guest` accounts are blocked from internal `doc_spaces`, `doc_pages`, and `whiteboards` at both API/use-case level and Postgres RLS level.
- **No-Cache & Idempotency:** All `/api/v1/docs/*` responses emit `private, no-cache, no-store, must-revalidate` and check idempotency headers on `POST`.

---

## 3. Verification Results (Raw Outputs)

- **TypeScript (`npx tsc --noEmit`):** Exited `0` (0 errors).
- **ESLint (`npm run lint`):** Exited `0` (0 errors, 0 warnings).
- **Vitest (`npm test`):**
  ```text
  Test Files  18 passed | 7 skipped (25)
       Tests  138 passed | 20 skipped (158)
  ```
  - `tests/domains/docs_wiki.test.ts`: 5/5 passed (XSS stripping, slugify, Markdown export, line diff, RBAC rejections).
  - `tests/rls/phase6_docs_rls.test.ts`: 2 skipped (requires `DATABASE_URL` live Postgres).
- **Playwright (`npx playwright test`):**
  ```text
  6 skipped
  ```
  - `tests/e2e/phase6_docs.spec.ts`: skipped in sandbox (requires `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`).
- **Production Build (`rm -rf .next && npm run build`):** Exited `0`.
  - `/admin/dashboard`: `10.7 kB` (`402 kB` First Load JS)
  - `/manager/dashboard`: `7.55 kB` (`399 kB` First Load JS)
  - `/employee/dashboard`: `10.2 kB` (`374 kB` First Load JS)
  - `/admin/docs`, `/manager/docs`, `/employee/docs`: `1.46 kB` (`184 kB` First Load JS)
  - `/api/v1/docs/{spaces,pages,comments,whiteboards}`: `542-543 B` (`183 kB` First Load JS)

---

## 4. Free-Tier Budget Estimate (G6)

- **Supabase Postgres:** 6 new tables + `search_vector` GIN index on `doc_pages` + `doc_page_versions` rows (~2–5 KB per page revision; capped naturally by per-org usage).
- **Supabase Realtime / Resend / R2:** 0 added Realtime channels, 0 added emails, 0 added R2 objects (whiteboard JSON and Markdown/HTML live in Postgres).
- **Upstash Redis:** 1–2 rate-limit commands per doc/whiteboard write.

---

## 5. Honest List of What Is NOT Done

1. **Remote Supabase Migration Execution:** `supabase/migrations/20261203_phase6_docs_wiki.sql` has been written and matched in `supabase/database.sql` and `infrastructure/supabase/database.types.ts`, but has not been applied to the remote Supabase project from this sandbox.
2. **Live Postgres RLS Execution:** `tests/rls/phase6_docs_rls.test.ts` (and the 6 earlier RLS files) skipped because `DATABASE_URL` is not configured in this local sandbox; CI runs them against `postgres:15-alpine`.
3. **Live Browser E2E Execution:** `tests/e2e/phase6_docs.spec.ts` skipped because `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` are not configured in this sandbox.
4. **CRDT Collaborative Editing:** Phase 6 implements single-writer save with immutable version history + restore; real-time multi-cursor CRDT (Yjs) is deferred.
