# Phase 4 Plan — Automation, Public API & Integrations

**Feature Flags:** `automation_engine`, `public_api`, `outgoing_webhooks`, `integrations_hub` (all per-org, default `false` / OFF)  
**Target:** No-code Trigger-Condition-Action automation engine with loop guards; Scoped hashed Public REST API keys + OpenAPI `/api/v1/openapi.json`; Outgoing webhooks (HMAC-SHA256, backoff, DLQ, replay, full IP/DNS SSRF guard) & incoming webhooks; First-party integration connections (Slack 2-way, Google Calendar, GitHub/GitLab, Figma/Drive unfurl, Email-to-Task) with AES-256-GCM encrypted token storage.

---

## 1. Reuse Inventory (G1)
- **RBAC & Feature Flags:** `requireRole`, `handleAuthError`, `assertOrgFeatureEnabledUseCase`.
- **HTTP, Rate Limit, Audit:** `jsonNoCache`, `checkIdempotencyHeader`, `checkRateLimit`, `recordActivityLogUseCase`.
- **Existing Slack Infrastructure:** `infrastructure/slack/slackClient.ts` (extended/paired with full IP/DNS SSRF guard for generic outgoing webhooks).

---

## 2. Database Schema & Types (G3)
1. `automation_rules` (`id`, `org_id NOT NULL`, `project_id`, `name`, `trigger_type`, `condition_json`, `action_json`, `is_active`, `run_count`, `last_run_at`, `created_by`, `created_at`, `updated_at`, `deleted_at`)
2. `automation_runs` (`id`, `org_id NOT NULL`, `rule_id`, `task_id`, `status`, `error_message`, `executed_at`)
3. `api_keys` (`id`, `org_id NOT NULL`, `name`, `key_prefix`, `key_hash`, `scopes text[]`, `last_used_at`, `expires_at`, `revoked_at`, `created_by`, `created_at`)
4. `webhook_endpoints` (`id`, `org_id NOT NULL`, `name`, `url`, `secret_encrypted`, `events text[]`, `is_active`, `created_by`, `created_at`, `deleted_at`)
5. `webhook_deliveries` (`id`, `org_id NOT NULL`, `endpoint_id`, `event_type`, `payload`, `status` (`pending` | `delivered` | `dead_letter`), `attempts`, `next_retry_at`, `last_status_code`, `last_error`, `created_at`)
6. `incoming_webhook_tokens` (`id`, `org_id NOT NULL`, `project_id`, `name`, `token_hash`, `is_active`, `created_by`, `created_at`, `deleted_at`)
7. `integration_connections` (`id`, `org_id NOT NULL`, `provider`, `config_json`, `encrypted_tokens`, `is_active`, `created_by`, `created_at`, `updated_at`, `deleted_at`)
- RLS enabled on all 7 tables (`org_id` isolated, `guest` denied, Admin/Manager scoped).

---

## 3. DDS Domains (`domains/automation/`, `domains/integrations/`) (G2, G4)
- **Automation (`domains/automation/`):**
  - Pure rule evaluator (`evaluateRuleConditions`, `MAX_AUTOMATION_DEPTH = 3`, cooldown safeguard).
  - Repository, Usecases (CRUD + `executeAutomationTriggerUseCase`), Controller (`automationController`).
- **Integrations & Public API (`domains/integrations/`):**
  - `SsrfGuard.ts`: Rejects private/loopback/link-local IPv4 & IPv6 CIDRs, metadata endpoints (`169.254.169.254`), non-HTTPS (in prod), and resolves DNS A/AAAA via `dns.lookup` before outbound webhook fetch.
  - `CryptoVault.ts`: AES-256-GCM encryption for `encrypted_tokens` / webhook secrets, HMAC-SHA256 payload signing (`X-Tasq-Signature-256`), and SHA-256 API key hashing (`tq_live_...`).
  - Public API key authenticator (`authenticatePublicApiKey(request, requiredScope)`), outgoing webhook dispatcher + DLQ replay + retry cron, incoming webhook processor, Slack slash command verifier, and Email-to-Task processor.

---

## 4. API Routes & Dynamic UI (G7)
- `GET / POST / DELETE /api/v1/automation/rules`
- `GET / POST / DELETE /api/v1/public/keys` (Admin-only) & `GET /api/v1/openapi.json`
- `GET / POST / DELETE /api/v1/webhooks/endpoints` & `POST /api/v1/webhooks/deliveries/replay` & `GET /api/v1/cron/webhook-retries`
- `POST /api/v1/webhooks/incoming/[token]` & `GET / POST / DELETE /api/v1/integrations`
- `POST /api/v1/integrations/slack/commands` & `POST /api/v1/integrations/email-inbound`
- `components/automation/AutomationIntegrationsWorkspace.tsx` + `/admin/automation`, `/manager/automation`.
