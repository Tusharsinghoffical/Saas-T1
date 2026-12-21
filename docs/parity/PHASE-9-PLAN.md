# Phase 9 Implementation Plan — AI Parity & Hybrid Search

**Feature Flag:** `ai_parity` (default `false` in `domains/featureFlags/entities/FeatureFlag.ts`).

---

## 1. Existing Infrastructure & Reuse (G1)
- **Feature Flags:** `assertOrgFeatureEnabledUseCase(context, "ai_parity")`.
- **Groq Client:** `infrastructure/ai/groqClient.ts` — remove silent `getDemoCompletion` fallbacks (G9) and fail explicitly when `GROQ_API_KEY` is unconfigured or errors occur.
- **TQL Parser:** Reuse `parseTql` from `domains/search/entities/TqlParser.ts` to validate any NL-to-TQL output before returning or executing.
- **RBAC & Rate Limiting:** `requireRole(["admin", "manager", "employee"])` (guests excluded), `checkRateLimit`, Zod `.strict()`, `jsonNoCache`, `recordActivityLogUseCase`.

---

## 2. Database & Hard Ephemeral Exclusion (G3, G4)
Migration: `supabase/migrations/20261203_phase9_ai_parity.sql` (plus `supabase/database.sql` & `infrastructure/supabase/database.types.ts`):
- `CREATE EXTENSION IF NOT EXISTS vector;`
- `content_embeddings` (`id`, `org_id NOT NULL`, `source_type` CHECK IN `('task', 'doc', 'message')`, `source_id`, `chunk_text`, `embedding vector(384)`, `updated_at`).
- **Hard Exclusion of Ephemeral Media:** `source_type` check constraint + domain guard `assertIndexableSourceType` structurally prevent `ephemeral_media` or `huddles` from ever being indexed or queried by AI.

---

## 3. New Domain (`domains/ai/`, G2)
- `entities/AiGuardrails.ts`: `assertIndexableSourceType`, `sanitizeUntrustedAiInput`, `wrapUntrustedPromptData`, `computeDeterministicEmbedding384`, `cosineSimilarity`, `compileNaturalLanguageToTql`.
- `repository/aiRepository.ts`: `SupabaseAiRepository` (tenant-scoped embeddings & workspace context fetch).
- `usecases/aiUsecases.ts`: `indexWorkspaceContentUseCase`, `hybridSearchAndQaUseCase`, `summarizeWorkspaceContextUseCase`, `nlToTqlUseCase`, `messageToTaskDraftUseCase`.
- `api/aiController.ts` + `app/api/v1/ai/parity/route.ts`.

---

## 4. UI (G7)
- `components/ai/AiParityWorkspace.tsx` (`next/dynamic` `ssr: false` on `/admin/ai`, `/manager/ai`, `/employee/ai`) + `"AI Copilot"` sidebar link.
