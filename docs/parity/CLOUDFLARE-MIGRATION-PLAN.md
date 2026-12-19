# TASQ-ONE Migration Plan: Render (Docker) → Cloudflare Workers (OpenNext)

## 1. Codebase & Dependency Audit Findings

| Area | Current State | Cloudflare Workers Compatibility | Action Required |
| :--- | :--- | :--- | :--- |
| **Next.js & OpenNext** | `next@15.5.29`, `@opennextjs/cloudflare@^1.20.19`, `wrangler.jsonc`, `open-next.config.ts` | Compatible (`nodejs_compat` enabled) | Ensure `npm ci` + `npx opennextjs-cloudflare build` succeeds in CI & Cloudflare. |
| **Image Optimization (`sharp`)** | `next.config.mjs` has `images.remotePatterns` without `unoptimized: true` | `sharp` native C++ binaries do not run inside Cloudflare Workers isolates | Set `images: { unoptimized: true, remotePatterns: [...] }` in `next.config.mjs`. |
| **SSRF DNS Guard (`dns/promises`)** | `domains/integrations/entities/SsrfGuard.ts` imports `dns/promises` (`dns.lookup`) | `node:dns` in Workers `nodejs_compat` may have partial `lookup` support | Add Cloudflare DoH (`https://cloudflare-dns.com/dns-query`) fallback if `dns.lookup` throws `ERR_NOT_IMPLEMENTED`, failing closed on lookup failure. |
| **PostgreSQL (`pg`)** | `pg` is in `devDependencies` (`tests/rls/`), **zero** imports in `app/`, `domains/`, `infrastructure/`, `shared/`, `lib/` | Safe — runtime uses Supabase JS HTTP/REST (`@supabase/supabase-js`) | No change needed. |
| **Filesystem (`fs` / `child_process`)** | **Zero** imports in `app/`, `domains/`, `infrastructure/`, `shared/`, `lib/`, `middleware.ts` | Safe | No change needed. |
| **Crypto & HTML Sanitization** | Uses Node `crypto` (`AES-256-GCM`, `HMAC-SHA256`, `SHA-256`, `timingSafeEqual`) & `sanitize-html` | Supported under `nodejs_compat` | Verify during `opennextjs-cloudflare build`. |
| **Cloudflare R2 & Turnstile** | `infrastructure/storage/r2Storage.ts` uses pure `crypto` + `fetch` (zero AWS SDK); Turnstile uses `fetch` | 100% Workers-compatible | Keep unchanged. |
| **Hardcoded Render URLs** | `tasq-one.onrender.com` in `next.config.mjs`, `lib/env.ts`, `app/auth/callback/route.ts`, `app/layout.tsx`, `app/download/page.tsx`, `app/privacy/page.tsx`, `app/terms/page.tsx`, `.github/workflows/cron-*.yml` | Points to old Render host | Update fallbacks to `https://saas-t1.tasqoneworkos.workers.dev` (or `${{ vars.APP_URL }}`). |
| **CI/CD & Render Config** | `.github/workflows/deploy.yml` builds Docker + optional `RENDER_DEPLOY_HOOK_URL`; `render.yaml` + `Dockerfile` present | Redundant after Workers cutover | Update `deploy.yml` to verify `opennextjs-cloudflare build` + `wrangler deploy`; remove `render.yaml` only after live Worker verification. |

---

## 2. Required Environment Variables & Secrets (Cloudflare Workers)

Configure these in **Cloudflare Dashboard → Workers & Pages → `saas-t1` → Settings → Variables and Secrets** (or `npx wrangler secret put <KEY>`):

- **Public / Non-Secret Vars (`wrangler.jsonc` `vars` or Dashboard):**
  - `NEXT_PUBLIC_APP_URL` = `https://saas-t1.tasqoneworkos.workers.dev` (or your custom domain)
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
  - `NEXT_PUBLIC_POSTHOG_KEY` / `NEXT_PUBLIC_POSTHOG_HOST`
  - `NEXT_PUBLIC_SENTRY_DSN`
  - `NEXT_PUBLIC_ENABLE_BILLING` (`false`)
- **Encrypted Secrets:**
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `CRON_SECRET`
  - `GROQ_API_KEY`
  - `UPSTASH_REDIS_REST_URL`
  - `UPSTASH_REDIS_REST_TOKEN`
  - `TURNSTILE_SECRET_KEY`
  - `CLOUDFLARE_R2_ACCESS_KEY_ID`, `CLOUDFLARE_R2_SECRET_ACCESS_KEY`, `CLOUDFLARE_R2_BUCKET`, `CLOUDFLARE_R2_ENDPOINT`
  - `RESEND_API_KEY`, `EMAIL_FROM`
  - `INTEGRATIONS_ENCRYPTION_KEY`
  - `SENTRY_DSN`

---

## 3. Execution Steps

1. **Runtime Compatibility Fixes:**
   - Update `next.config.mjs` (`images.unoptimized: true`, `corsOrigin` fallback to `saas-t1.tasqoneworkos.workers.dev`, remove `output: "standalone"` or gate it).
   - Add DoH fallback in `domains/integrations/entities/SsrfGuard.ts` if `dns.lookup` is unsupported in the Workers isolate.
   - Update `tasq-one.onrender.com` fallbacks in `lib/env.ts`, `app/auth/callback/route.ts`, `app/layout.tsx`, `domains/users/repository/userRepository.ts`, `domains/auth/api/authController.ts`.
2. **CI/CD & Cron Migration:**
   - Update `.github/workflows/deploy.yml` to run `npx opennextjs-cloudflare build` and deploy via `wrangler` (using `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID` GitHub secrets, or Cloudflare Git integration).
   - Update `.github/workflows/cron-triggers-daily.yml` and `cron-triggers-weekly.yml` target URLs to `saas-t1.tasqoneworkos.workers.dev`.
3. **Verification:**
   - Run ESLint, `tsc --noEmit`, all 33 Vitest suites (including real Postgres RLS), and `npx opennextjs-cloudflare build` in CI.
4. **Post-Cutover Cleanup:**
   - Only after the live Cloudflare Worker responds healthy (`/api/v1/health` 200 OK), remove obsolete `render.yaml` and Render deploy hook references.
