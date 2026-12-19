# Phase 5 Plan — Communication (Slack Parity) & Restricted Guest Role

**Feature Flags:** `team_chat`, `guest_access` (both per-organization, default `false` / OFF)  
**Target:** Public/Private/Project/Team channels, DMs & Group DMs, Threads, `@mentions`, Reactions, Pins, Bookmarks, Realtime Broadcast delivery, Unread markers, Typing/Presence & DND, SSRF-safe Link Previews, Task <-> Chat linking, Scheduled messages, Retention/Moderation/Admin Export, and time-limited Channel-scoped Guest collaborators (`/guest/dashboard`).

---

## 1. Reuse Inventory (G1)
- **RBAC & Flags:** `requireRole`, `handleAuthError`, `assertOrgFeatureEnabledUseCase(context, "team_chat" | "guest_access")`.
- **SSRF Guard:** `assertSafeOutboundWebhookUrl` (`domains/integrations/entities/SsrfGuard.ts`) for link preview unfurling.
- **Realtime:** Supabase Realtime Broadcast (`channel:chat:${orgId}:${channelId}`) for instant message, typing, and presence delivery without `postgres_changes` WAL pressure.
- **Middleware:** Existing `/guest/*` confinement in `middleware.ts` (`evaluateRoleAccess`).

---

## 2. Database Schema & Types (G3)
1. `channels` (`id`, `org_id NOT NULL`, `name`, `topic`, `channel_type`, `project_id`, `team_id`, `is_archived`, `retention_days`, `created_by`, `created_at`, `updated_at`, `deleted_at`)
2. `channel_members` (`org_id NOT NULL`, `channel_id`, `user_id`, `member_role`, `last_read_at`, `joined_at`)
3. `messages` (`id`, `org_id NOT NULL`, `channel_id`, `parent_message_id`, `sender_id`, `body`, `attachments_json`, `linked_task_id`, `is_pinned`, `edited_at`, `deleted_at`, `created_at`, `search_vector`)
4. `message_reactions`, `message_bookmarks`, `scheduled_messages`, `message_reports`, `guest_invitations`, `user_presence_settings`
- RLS enabled on all 9 tables: `guest` users can ONLY read/post in channels where they have an active `channel_members` row (and non-expired `guest_invitations`), and cannot query `profiles` directory.

---

## 3. DDS Domain (`domains/messaging/`) & API Routes (G2, G4)
- `GET / POST / PATCH / DELETE /api/v1/chat/channels` (create, archive, join/leave, retention, admin export)
- `GET / POST / PATCH / DELETE /api/v1/chat/messages` (list with unread/thread support, send, edit, soft-delete, pin, react, bookmark, convert to task)
- `POST /api/v1/chat/link-preview` (SSRF-guarded metadata fetch)
- `GET / POST / DELETE /api/v1/chat/scheduled` & `GET /api/v1/cron/scheduled-messages`
- `POST / PATCH /api/v1/chat/moderation` (report message, admin resolve/delete)
- `GET / POST / DELETE /api/v1/guests` (Admin/Manager time-limited guest invite & revocation)
- `POST /api/v1/chat/presence` (DND & status)

---

## 4. UI (`components/chat/`, `/[role]/chat`, `/guest/dashboard`) (G7)
- `ChatWorkspace.tsx` (Channel sidebar, DMs, live thread drawer, reactions, pins, bookmarks, convert-to-task, scheduled messages, moderation, Realtime Broadcast subscription).
- `/guest/dashboard` (`GuestPortal.tsx`) strictly confined to invited channels.
