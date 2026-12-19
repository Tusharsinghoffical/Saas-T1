# Phase 6 Plan — Docs & Wiki (Confluence / Notion Style)

**Feature Flags:** `docs_wiki`, `whiteboard_canvas` (both per-org, default `false` / OFF)  
**Target:** Doc Spaces, nested Page Tree, rich-text & Markdown editor, Version History / Diff / Restore, Inline Comments, Templates, Page Permissions, Markdown Export, FTS `search_vector` indexing, strict HTML sanitization (`sanitize-html`), and optional Whiteboard Canvas.

---

## 1. Reuse Inventory (G1)
- **HTML Sanitization:** `sanitize-html@2.17.7` (already in `package.json`).
- **RBAC, Flags & Audit:** `requireRole`, `handleAuthError`, `assertOrgFeatureEnabledUseCase`, `recordActivityLogUseCase`, `checkRateLimit`, `jsonNoCache`, `checkIdempotencyHeader`.

---

## 2. Database Schema & Types (G3)
1. `doc_spaces` (`id`, `org_id NOT NULL`, `key`, `name`, `description`, `is_private`, `created_by`, `created_at`, `updated_at`, `deleted_at`)
2. `doc_pages` (`id`, `org_id NOT NULL`, `space_id`, `parent_page_id`, `title`, `slug`, `content_html`, `content_markdown`, `position`, `is_template`, `linked_task_ids uuid[]`, `search_vector tsvector`, `created_by`, `updated_by`, `created_at`, `updated_at`, `deleted_at`) + GIN index on `search_vector`
3. `doc_page_versions` (`id`, `org_id NOT NULL`, `page_id`, `version_number`, `title`, `content_html`, `content_markdown`, `edited_by`, `created_at`)
4. `doc_comments` (`id`, `org_id NOT NULL`, `page_id`, `user_id`, `anchor_text`, `body`, `resolved_at`, `created_at`, `deleted_at`)
5. `doc_page_permissions` (`org_id NOT NULL`, `page_id`, `user_id`, `permission`)
6. `whiteboards` (`id`, `org_id NOT NULL`, `space_id`, `title`, `canvas_json`, `created_by`, `updated_at`, `deleted_at`)
- RLS enabled on all 6 tables (`org_id` isolated, `guest` denied).

---

## 3. DDS Domain (`domains/docs/`), APIs & Dynamic UI (G2, G4, G7)
- `DocSanitizer.ts`: Strict allowlist HTML sanitizer (strips `<script>`, `<iframe>`, `on*`, `javascript:`), Markdown exporter, and line diff.
- API Routes: `/api/v1/docs/{spaces,pages,comments,whiteboards}`.
- UI: `components/docs/DocsWorkspace.tsx` (`next/dynamic({ ssr: false })`) mounted at `/admin/docs`, `/manager/docs`, `/employee/docs`.
