# TASQ-ONE — Parity Threat Model (Phases 0–10)

**Date:** 2026-12-03  
**Scope:** New attack surfaces introduced by Slack & Atlassian parity (Chat & Guests, Public API Keys, Outgoing Webhooks/SSRF, OAuth Integrations, Rich-Text Docs/Whiteboard, Ephemeral Audio/Video Huddles & Clips), plus existing baseline boundary observations.

---

## 1. Threat Actors & Trust Boundaries

| Actor | Trust Level | Boundary |
| :--- | :--- | :--- |
| **Unauthenticated Internet User** | Untrusted | Public routes (`/`, `/login`, `/signup`, `/api/v1/health`, incoming webhooks, public Service Desk portal if enabled) |
| **External Integration / Webhook Caller** | Untrusted / Signed | HMAC-signed webhooks, Slack slash commands, GitHub/GitLab webhooks, inbound email |
| **Org Guest (`guest`)** | Low Trust (Constrained) | Confined to `/guest/*` routes, invited channels/projects only, time-limited, zero org directory or admin visibility |
| **Org Employee (`employee`)** | Standard Tenant User | Own assigned/created tasks, authorized channels/docs; cannot mutate org settings or invite users |
| **Org Manager (`manager`)** | Scoped Team Lead | Team-scoped management (`team_id` / `manager_id`); cannot cross into sibling teams or org admin settings |
| **Org Admin (`admin`)** | Tenant Privileged | Full org control within `org_id`; **never** cross-tenant (`org_B`) |
| **Malicious Insider / Compromised Tenant** | Adversarial | Attempts IDOR across `org_id`, SSRF against Render/VPC/cloud metadata, stored XSS via docs/chat, or prompt injection via AI |

---

## 2. Existing Baseline Risks Observed in Discovery (Must Address / Guard)

1. **`requireAuth()` Org Auto-Heal (`shared/middleware/rbacGuard.ts:129-149`)**: If a user has a verified role but `org_id` is null, `requireAuth()` attaches them to the first row in `organizations`. **Risk:** Any unattached user could bind to an unrelated tenant. **Control:** Never invoke auto-heal for `guest` or API-key callers; deprecate auto-heal in Phase 8 and require explicit `org_id` in JWT/profile (fail closed).
2. **`dashboardRepository.ts` / `taskRepository.ts` Admin Fallbacks**: Certain read methods fall back to `createAdminClient()` if the user-scoped query errors or returns 0 rows. **Risk:** Bypasses RLS defense-in-depth. **Control:** New Phase 1–10 repositories must strictly use the user-scoped Supabase client (or verified `org_id` + membership checks) and never fall back to `createAdminClient()` on read failures.

---

## 3. Surface-by-Surface Threat Analysis

### Surface A: Chat & Guests (Phase 5 + Phase 0 Groundwork)

| Threat (STRIDE) | Attack Vector | Impact | Mandatory Mitigation |
| :--- | :--- | :--- | :--- |
| **Elevation of Privilege** | Guest calls `/admin/*`, `/manager/*`, `/employee/*`, or `/api/v1/tasks` / `/api/v1/org/members` | Unauthorized access to org tasks, member directory, or admin actions | 1. Confine `guest` in `middleware.ts` (`evaluateRoleAccess`) to `/guest/*`.<br>2. Exclude `guest` from `requireRole(["admin","manager","employee"])` on all internal endpoints.<br>3. RLS policies on `profiles`, `teams`, `tasks`, `activity_logs` explicitly block `current_role() = 'guest'` except explicit `channel_members` / `project_members` joins.<br>4. Enforce `guest_expires_at > now()` in both `requireAuth()` and RLS. |
| **Information Disclosure** | Guest enumerates org member emails/phones via `@mention` autocomplete or `/api/v1/org/members` | PII / org-chart leak | Guests only query members sharing at least one invited channel/project (`id, full_name, avatar_url` only — never email, phone, or role list). |
| **Cross-Tenant Leakage** | Guest invited to Org A tries to read Org B channels or reuse session across orgs | Cross-tenant data breach | Every `channels`, `channel_messages`, `channel_members` row carries `org_id NOT NULL` + RLS `org_id = current_org_id()`. |
| **Realtime Spoofing / Eavesdropping** | Attacker subscribes to `realtime:channel:<uuid>` or injects Broadcast typing/message events | Cross-tenant chat eavesdropping or fake typing events | Use Supabase Realtime Private Channels (authorization via RLS on `realtime.messages`) + unguessable UUIDv4 channel IDs; durable messages validated server-side via REST/RPC before Broadcast. |
| **DoS / Cost Exhaustion** | Flood of chat messages, typing indicators, or huge message bodies | Exhausts 2M/mo Realtime messages & DB storage | Rate-limit messages per user/org via Upstash; throttle typing Broadcasts client+server side; batch presence (30s); enforce per-org max message length (e.g. 10 KB) and retention auto-purge. |

#### Why Cross-Org Tenant Bridging (Slack Connect Style) Was NOT Built
Cross-org shared channels break the single-`org_id` PostgreSQL RLS invariant (`org_id = current_org_id()`), create dual-controller retention/deletion conflicts (e.g. Org A has a 30-day message retention policy while Org B requires 1-year audit retention; DPDP Act 2023 controller ambiguity), complicate eDiscovery/export boundaries, and introduce transitive guest privilege escalation across tenant boundaries. Instead, external collaborators are modeled as **single-org, time-limited, channel/project-scoped `guest` accounts** inside the host organization.

---

### Surface B: Public API Keys (Phase 4)

| Threat | Attack Vector | Impact | Mandatory Mitigation |
| :--- | :--- | :--- | :--- |
| **Credential Theft from DB** | SQL dump or backup leak exposes plaintext API keys | Full API impersonation | Generate high-entropy keys (`tq_live_<32 bytes random>`), store only `SHA-256(key)` (or HMAC with server pepper) + `key_prefix` (first 8 chars); show plaintext **once** at creation. |
| **Over-Privileged / Stale Keys** | Leaked read key used to delete tasks or export org | Privilege escalation | Explicit scope list (`tasks:read`, `tasks:write`, `projects:read`, `messages:write`, etc.) checked in `requireApiKeyScope()`; optional `expires_at`; instant revocation (`revoked_at`) + audit log entry. |
| **Cross-Tenant Key Confusion** | Key bound to Org A accesses Org B resource ID | Cross-tenant IDOR | API key resolves to `{ orgId, keyId, scopes, createdBy }` server-side; all downstream usecases enforce `orgId` ownership + manager/project constraints. |
| **Abuse / Scraping** | High-volume API polling exhausts Render / Supabase / Upstash | Service DoS | Dual rate limits: per-key (e.g., 60 req/min) AND per-org ceiling via Upstash Redis, returning `429` + `Retry-After`. |

---

### Surface C: Outgoing Webhooks & Link Unfurlers (SSRF — Phases 4, 5)

| Threat | Attack Vector | Impact | Mandatory Mitigation |
| :--- | :--- | :--- | :--- |
| **SSRF to Internal / Metadata IPs** | Admin registers webhook `http://169.254.169.254/latest/meta-data/`, `http://127.0.0.1:5432`, `http://[::1]`, or `http://10.0.0.5` (or link preview in chat) | Cloud metadata / internal network probing | 1. Require strict `https://` scheme (no `http://`, `file://`, `gopher://`).<br>2. Resolve DNS (`dns.lookup(..., { all: true })`) before connecting and reject private/reserved ranges: `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `100.64.0.0/10`, `::1`, `fc00::/7`, `fe80::/10`, `0.0.0.0/8`.<br>3. Disable HTTP redirects (`redirect: "manual"` — reject 3xx).<br>4. Enforce 5s timeout and 1 MB max response body for link previews.<br>5. Re-validate IP at connect time (DNS rebinding defense). |
| **Webhook Spoofing (Receiver Side)** | Attacker forges webhook payloads to customer endpoint | Fraudulent automation triggers | Sign every outgoing delivery with `X-TASQ-Signature: t=<unix>,v1=<HMAC-SHA256(secret, t + "." + body)>` and enforce replay tolerance (≤5 min). |
| **Amplification / Infinite Loop** | Webhook triggers task update which fires webhook again | Runaway Upstash/Render load | Automation loop guard (max recursion depth = 3, correlation ID dedup) + dead-letter queue after exponential backoff retries. |

---

### Surface D: Integrations & OAuth Tokens (Phase 4)

| Threat | Attack Vector | Impact | Mandatory Mitigation |
| :--- | :--- | :--- | :--- |
| **OAuth CSRF / Account Hijack** | Attacker tricks Org Admin into completing attacker's OAuth callback URL | Attacker's GitHub/Google Calendar linked to victim org | Cryptographically random `state` nonce stored in Upstash Redis (bound to `userId` + `orgId`, 10-min TTL, single-use) + PKCE where supported. |
| **Token Theft at Rest** | Database read leak exposes Google/GitHub/Slack OAuth access & refresh tokens | Compromise of customer's third-party repos/calendars | Encrypt `access_token` and `refresh_token` at application layer with AES-256-GCM using a dedicated `INTEGRATION_ENCRYPTION_KEY` env var (validated by Zod at boot) before storing in Postgres. |
| **Over-Broad OAuth Scopes** | Requesting full repo write or full Gmail access unnecessarily | Excessive blast radius | Request minimum least-privilege scopes per connector (e.g., Calendar event sync only, GitHub PR/commit status read). |
| **Forged Inbound Webhook (GitHub/Slack)** | Unauthenticated POST to `/api/v1/integrations/slack/events` or `/github/webhook` | Unauthorized task/comment creation | Verify provider cryptographic signatures (`X-Slack-Signature` with 5-min timestamp check; `X-Hub-Signature-256` with `crypto.timingSafeEqual`). |

---

### Surface E: Rich-Text Docs, Whiteboard & Imports (XSS — Phases 1, 6)

| Threat | Attack Vector | Impact | Mandatory Mitigation |
| :--- | :--- | :--- | :--- |
| **Stored XSS in Wiki Pages / Comments** | User saves `<img src=x onerror=alert(1)>`, `<script>`, `javascript:` links, or malicious TipTap/Lexical JSON node attributes (`href: "javascript:..."`) | Session/cookie theft or unauthorized admin actions | 1. Store structured ProseMirror/Lexical JSON validated against a strict node/mark schema.<br>2. Sanitize all rendered HTML and imported Markdown/HTML with `sanitize-html` using a strict tag/attribute/protocol allow-list (`https:`, `http:`, `mailto:` only).<br>3. Maintain strict CSP (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`).<br>4. Add automated XSS payload test suite in Phase 6. |
| **CSV / Formula Injection on Exports** | Task/doc title `=CMD\|' /C calc'!A0` exported to CSV | Excel execution on admin workstation | Prefix cells starting with `=`, `+`, `-`, `@`, `\t`, `\r` with a single quote `'` in all CSV export utilities. |
| **SVG / HTML File Upload XSS** | Uploading `.svg` or `.html` to R2 and serving inline | Stored XSS on R2 origin | Maintain strict MIME allow-list (reject `image/svg+xml`, `text/html`, `application/javascript`), verify magic bytes server-side, and set `Content-Disposition: attachment` on untrusted downloads. |

---

### Surface F: Ephemeral Media — Live Huddles & Auto-Delete Clips (Phase 7)

| Threat | Attack Vector | Impact | Mandatory Mitigation |
| :--- | :--- | :--- | :--- |
| **Unauthorized Huddle Eavesdropping** | Attacker guesses huddle room ID or subscribes to WebRTC signaling topic | Joins private call / obtains TURN credentials | 1. Unguessable UUIDv4 room IDs.<br>2. Signaling over authorized Supabase Realtime channel scoped to `org_id` + channel membership.<br>3. TURN short-lived credentials issued only after server-side membership + feature-flag check, rate-limited per user/org. |
| **Lingering / Undeleted Clips** | Client aborts before reporting playback completion, or deletes fail | Media persists beyond promised TTL | **Three-layer deletion**: (1) Immediate R2 + DB deletion when final recipient finishes validated playback; (2) Lazy deletion on any access after `expires_at`; (3) 10–15 min cron sweeper + **R2 bucket lifecycle rule** (1-day expiry on `ephemeral/` prefix). |
| **Premature Clip Deletion Attack** | One recipient sends fake `played` callback immediately or replays for other recipients | Clip disappears before others watch it | Server binds playback token (`playback_id`) to `(clip_id, recipient_user_id, issued_at)` and enforces minimum elapsed playback check / single-recipient completion tracking. |
| **MIME Spoofing / Oversized Upload** | User requests clip upload claiming `video/webm`, uploads HTML/executable or >25 MB | Malware hosting / storage abuse | Verify magic bytes from first bytes of uploaded object (via range GET or upload proxy check) against strict audio/video MIME allow-list; enforce R2 signed PUT `content-length-range` / size ≤ 25 MB; hard caps: audio ≤ 5m, video ≤ 3m. |
| **AI Policy Violation** | Automation or AI summary attempts to transcribe or summarize `ephemeral_media` | Violates hard no-AI/no-storage guarantee | Ephemeral clips are excluded from Phase 9 indexing, have zero thumbnail/waveform/transcript columns, and `Permissions-Policy` only unlocks `camera=(self), microphone=(self)` when huddle/clip feature flag is enabled. |
| **Misleading Privacy Expectations** | Users assume recipients cannot screen-record | Legal/trust risk | Mandatory consent notice on huddle join and honest clip UI copy: deletion applies to TASQ-ONE's servers, not recipient local screen capture. |

---

## 4. Threat Model Verification Plan

Every mitigation above maps to automated negative tests in the phase where the surface is introduced:
- **Phase 0**: Cross-tenant `org_feature_flags` RLS & `guest` confinement negative tests.
- **Phase 2**: TQL SQL-injection fuzz tests.
- **Phase 4**: Private-IP / redirect SSRF tests + HMAC signature verification + encrypted OAuth token tests.
- **Phase 5**: Guest directory enumeration negative tests + cross-org channel isolation tests.
- **Phase 6**: XSS payload sanitization tests.
- **Phase 7**: Real/faithful R2 object lifecycle tests (exists → final-play delete → TTL sweeper delete → aborted playback preserved → cross-tenant/non-member denied).
- **Phase 8**: Custom role escalation negative tests.
- **Phase 9**: Prompt-injection & `pgvector` cross-tenant isolation tests.
