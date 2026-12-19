# Phase 9 Report — AI Parity & Hybrid Search

## 1. Summary of Implemented Capabilities

Phase 9 delivers **AI Parity & Hybrid Search** (`ai_parity`, default OFF) with strict ephemeral media exclusion and zero silent demo fallbacks:

- **Groq Client Cleanup (`infrastructure/ai/groqClient.ts`):**
  - Removed `getDemoCompletion` fallbacks completely per Global Rule G9; missing/placeholder `GROQ_API_KEY` or API errors now fail explicitly with `{ success: false, content: "", error }`.
  - Model configurable via `process.env.GROQ_MODEL`.
- **Database & pgvector (`supabase/migrations/20261203_phase9_ai_parity.sql`, `supabase/database.sql`, `infrastructure/supabase/database.types.ts`):**
  - Enabled `vector` extension (`CREATE EXTENSION IF NOT EXISTS vector`).
  - Added `content_embeddings` (`org_id NOT NULL`, `source_type` CHECK `('task', 'doc', 'message')`, `source_id`, `chunk_text`, `embedding vector(384)`, `updated_at`) with RLS policies excluding `guest` users.
- **Domain Layer (`domains/ai/`):**
  - `entities/AiGuardrails.ts`: `assertIndexableSourceType` (hard-blocks `ephemeral_media`, `ephemeral_clip`, `huddle`, `voice_note`), `sanitizeUntrustedAiInput`, `wrapUntrustedPromptData`, `computeDeterministicEmbedding384`, `cosineSimilarity`, and `compileNaturalLanguageToTql`.
  - `repository/aiRepository.ts`: `SupabaseAiRepository` (tenant-scoped embeddings & context queries; never reads `ephemeral_media`).
  - `usecases/aiUsecases.ts`: `indexWorkspaceContentUseCase`, `hybridSearchAndQaUseCase` (vector + keyword scoring + `[sourceType:sourceId]` citations), `summarizeWorkspaceContextUseCase` (`task`, `doc`, `message`, `sprint`, `standup`, `catchup`), `nlToTqlUseCase` (validated via `parseTql`), and `messageToTaskDraftUseCase`.
  - `api/aiController.ts`: `assertOrgFeatureEnabledUseCase(context, "ai_parity")`, `requireRole(["admin", "manager", "employee"])`, Upstash rate limiting (`20/min`), Zod `.strict()`.
- **API & UI:**
  - `app/api/v1/ai/parity/route.ts` (`POST` with `checkIdempotencyHeader` and `jsonNoCache`).
  - `components/ai/AiParityWorkspace.tsx` (`next/dynamic` `ssr: false` on `/admin/ai`, `/manager/ai`, `/employee/ai`) + `"AI Copilot"` in Admin, Manager, and Employee sidebars.
- **Docs & Legal (G10):**
  - Updated `README.md`, `docs/01-PRD.md`, `docs/03-ARCHITECTURE.md`, `docs/16-PRIVACY-POLICY.md`, `docs/18-SECURITY-POLICY.md`, and `docs/19-TERMS-AND-CONDITIONS-AUP.md`.

---

## 2. Verification Results (Raw Outputs)

- **TypeScript (`npx tsc --noEmit`):** Exited `0` (0 errors).
- **ESLint (`npm run lint`):** Exited `0` (0 errors, 0 warnings).
- **Vitest (`npm test`):**
  ```text
  Test Files  21 passed | 10 skipped (31)
       Tests  149 passed | 25 skipped (174)
  ```
  - `tests/domains/ai_parity.test.ts`: 4/4 passed (explicit Groq error without demo fallback, hard exclusion of `ephemeral_media`/`huddle`, prompt-injection sanitization, 384-d embeddings + NL-to-TQL validated by `parseTql`, guest denial).
  - `tests/integration/services.test.ts`: updated Groq tests for explicit G9 error behavior; all passed.
  - `tests/rls/phase9_ai_rls.test.ts`: 1 skipped (requires `DATABASE_URL` live Postgres with `pgvector`).
- **Playwright (`npx playwright test`):**
  ```text
  9 skipped
  ```
  - `tests/e2e/phase9_ai.spec.ts`: skipped in sandbox (requires `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`).
- **Production Build (`rm -rf .next && npm run build`):** Exited `0`.
  - `/admin/dashboard`: `10.7 kB` (`402 kB` First Load JS)
  - `/manager/dashboard`: `7.55 kB` (`399 kB` First Load JS)
  - `/employee/dashboard`: `10.2 kB` (`375 kB` First Load JS)
  - `/admin/ai`, `/manager/ai`, `/employee/ai`: `1.46-1.47 kB` (`184 kB` First Load JS)
  - `/api/v1/ai/parity`: `566 B` (`183 kB` First Load JS)

---

## 3. Honest List of What Is NOT Done

1. **Remote Supabase Migration Execution:** `supabase/migrations/20261203_phase9_ai_parity.sql` (including `CREATE EXTENSION IF NOT EXISTS vector`) has not been applied to the remote Supabase project from this sandbox.
2. **Live Postgres RLS & Playwright E2E:** `tests/rls/phase9_ai_rls.test.ts` and `tests/e2e/phase9_ai.spec.ts` skipped in sandbox without `DATABASE_URL` and `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`.
3. **External Embedding Provider:** Uses deterministic 384-d local feature-hash embeddings for zero-cost `pgvector` hybrid search; upgrading to an external embedding API is optional if semantic recall beyond keyword + hash vectors is desired.
