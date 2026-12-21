# TASQ-ONE — Free-Tier Capacity Gate & Upgrade Budget

**Status:** Mandatory Pre-Build Capacity Gate (Phase 0 Deliverable 2)  
**Date:** 2026-12-03  
**Purpose:** Quantify exact active-user break-even limits across all free-tier infrastructure providers once **Chat (Phase 5)**, **Automation (Phase 4)**, **Search (Phase 2)**, **Docs (Phase 6)**, and **Huddles/Clips (Phase 7)** are active, and specify the paid upgrades and monthly costs required beyond each threshold.

---

## 1. Verified Free-Tier Provider Limits (Current Baseline)

| Provider | Free Tier Allowance | Hard Cap / Behavior at Limit | Paid Upgrade Tier & Monthly Cost |
| :--- | :--- | :--- | :--- |
| **Supabase** | 500 MB DB, 5 GB egress, 1 GB storage, 50k MAUs, **200 peak concurrent Realtime connections**, **2,000,000 Realtime messages/month** | Projects pause after 7 days inactivity; Realtime rejects connections/messages over quota | **Pro Plan: \$25/mo** (8 GB DB, 250 GB egress, 100k MAUs, 500 peak Realtime conn [+\$10/1k], 5M Realtime msgs [+\$2.50/1M], no auto-pause, 7-day backups) |
| **Upstash Redis** | **500,000 commands/month**, 250 MB storage, 10 GB bandwidth | Requests rejected / rate-limited once monthly command cap is reached | **Pay-As-You-Go: \$0.20 / 100k commands** (+\$0.25/GB) OR **Fixed 250 MB: \$10/mo** (unlimited commands) |
| **Resend** | **100 emails/day**, **3,000 emails/month**, 3 domains | Hard stop until UTC midnight / monthly reset | **Pro Plan: \$20/mo** (50,000 emails/month, no daily limit; \$0.90/1k overage) |
| **Groq API** | **30 RPM, 1,000 RPD, 8,000 TPM, 200,000 TPD** (on supported free models; `llama-3.3-70b-versatile` deprecated on free/dev tiers) | HTTP 429 rate-limit rejections | **Developer Plan (PAYG):** ~1,000 RPM / 250k–300k TPM; ~\$0.17–\$0.33/1M input & \$0.36–\$0.71/1M output tokens |
| **Cloudflare R2** | **10 GB-month storage**, **1M Class A ops/mo**, **10M Class B ops/mo**, **\$0 egress** | Billing required / ops throttled beyond free allowance | **Standard PAYG:** \$0.015/GB-mo storage, \$4.50/1M Class A, \$0.36/1M Class B, **\$0.00 egress** |
| **Render (Web)** | **512 MB RAM, ~0.1 vCPU**, 750 hrs/mo, **15-min inactivity spin-down** | Cold starts (30–60s), OOM crashes under heavy SSR/PDF/imports | **Starter: \$7/mo** (0.5 vCPU, 512 MB, always-on) · **Standard: \$25/mo** (1 vCPU, 2 GB RAM, always-on) |
| **Cloudflare Realtime TURN** | **1,000 GB/month** shared egress free (STUN unlimited free) | Metered overage / requires billing method | **PAYG:** **\$0.05 / GB** egress beyond 1,000 GB/mo |

---

## 2. Workload Assumptions (Per Daily Active User — DAU)

Modeling a typical active B2B SaaS user working 22 workdays/month in an average 12-person channel / 25-person organization:

1. **Supabase Realtime Messages** *(Note: Supabase counts every delivered fan-out message to every subscribed client as 1 message)*:
   - **Chat messages:** 35 messages sent/user/day × 10 online channel subscribers = **350 deliveries/user/day**
   - **Typing & Presence (Broadcast, throttled):** Typing events throttled to ≤1 per 3s while composing (~80 emitted/day) + presence heartbeats batched every 30s (~60 emitted/day) × 10 peers = **1,400 deliveries/user/day**
   - **Task & Board sync (`postgres_changes`):** 12 task/comment updates/user/day × 10 org listeners = **120 deliveries/user/day**
   - **Collaborative Docs (Yjs Broadcast, active editors only):** ~150 updates/user/day across ~3 co-editors = **450 deliveries/user/day** (amortized across users: ~150/user/day)
   - **Total Realtime Messages:** `350 + 1,400 + 120 + 150` ≈ **2,020 messages/DAU/day** → **~44,440 messages/DAU/month**.
   - *(Note: If typing/presence is NOT throttled or channels average 25+ online users, consumption triples to ~130,000 messages/DAU/month.)*

2. **Supabase Realtime Concurrent Connections:**
   - 1 active user averages **1.35 open browser tabs** (desktop + mobile PWA / secondary tab), each holding 1 multiplexed WebSocket connection = **1.35 peak connections/concurrent user**.

3. **Postgres Storage Growth:**
   - Chat messages (~600 bytes row + B-tree + `tsvector` GIN index overhead ≈ 1.8 KB/msg × 35/day × 22 days) ≈ **1.39 MB/DAU/month**.
   - Tasks, comments, doc versions, automation logs, activity logs ≈ **0.65 MB/DAU/month**.
   - Search GIN index bloat + vacuum overhead ≈ **0.46 MB/DAU/month**.
   - **Total steady-state DB growth:** **~2.5 MB/DAU/month** (**~30 MB/DAU/year**), excluding `pgvector` embeddings (Phase 9 adds ~4 KB/item including HNSW index ≈ +2–4 MB/DAU/year).

4. **Upstash Redis Commands:**
   - Current `checkRateLimit()` pipeline executes **5 commands** per call (`INCR`, `EXPIRE NX`, `TTL`, `INCR quota`, `EXPIRE quota`).
   - API calls per DAU/day hitting rate limiter, cache (`GET`/`SET`), unread counters, automation loop/budget guards, and idempotency keys: ~45 requests/day × ~4.5 cmds avg = **~202 commands/DAU/day** → **~4,450 commands/DAU/month**.

5. **Resend Transactional Emails:**
   - Offline @mentions, task assignments, SLA breach alerts, filter digest subscriptions, invites, weekly summaries: **~2.5 emails/DAU/day** (with Monday weekly summary + filter digests spiking to ~4 emails/DAU on Mondays).

6. **Groq API Tokens & Requests:**
   - Task enhance, AI standup/channel summary, NL-to-TQL, workspace Q&A: ~6 requests/DAU/day × ~1,500 tokens avg = **9,000 tokens/DAU/day**.

7. **Cloudflare R2 Storage:**
   - Ephemeral clips (≤24h auto-deleted) hold transient peak ~5 MB/DAU; permanent task/chat/doc attachments grow at **~35 MB/DAU/month**.

8. **Render CPU / RAM:**
   - Next.js 15 Node runtime idle baseline ≈ 160–220 MB RAM. Concurrent SSR dashboards + TQL search + PDF generation (Phase 3/6) + CSV/Jira imports + automation webhook dispatch add ~15–25 MB per active concurrent request.

---

## 3. Exact Break-Even Thresholds by Active User Count

| Bottleneck Resource | Free Limit | 70% Alert Threshold | **Breaks At (DAU / Concurrent)** | Primary Cause of Breakage |
| :--- | :--- | :--- | :--- | :--- |
| **1. Render Free Web Service** | 15m sleep; 512 MB RAM; 0.1 vCPU | — (always-on needed at launch) | **1–15 concurrent users** (immediate for webhooks) | 15-minute spin-down drops Slack slash commands (<3s SLA) & webhooks; 512 MB RAM OOMs on PDF export / Jira JSON import |
| **2. Groq Free Tier (TPM / TPD)** | 8,000 TPM / 200,000 TPD | 140k TPD | **~20–25 DAU** (or **4 concurrent AI calls/min**) | 4 concurrent 2k-token Q&A/summary calls saturate 8k TPM; 22 DAU × 9k tokens hits 200k TPD |
| **3. Resend Daily Cap** | 100 emails / day | 70 emails / day | **~25–40 DAU** | Monday digest + filter subscriptions + @mentions + SLA alerts exceed 100/day hard cap |
| **4. Supabase Realtime Messages** | 2,000,000 / month | 1,400,000 / month | **~45 DAU** *(~30 DAU if Yjs docs heavily active)* | Chat fan-out + typing/presence Broadcast deliveries across channel peers (~44.4k msgs/DAU/mo) |
| **5. Upstash Redis Commands** | 500,000 / month | 350,000 / month | **~110 DAU** | 5-command rate-limit pipeline + cache + automation counters + API keys (~4.45k cmds/DAU/mo) |
| **6. Supabase Realtime Connections** | 200 peak concurrent | 140 peak concurrent | **~145 concurrent users** (~250–350 DAU) | 1.35 tabs/concurrent user × 145 users ≈ 196 WebSockets |
| **7. Cloudflare R2 Storage** | 10 GB / month | 7 GB | **~285 DAU** (at month 1) / **~95 DAU** (over 3 months) | Permanent chat/doc/task file attachments (~35 MB/DAU/mo) |
| **8. Supabase Postgres DB Size** | 500 MB | 350 MB | **~200 DAU** (over 12 months) / **~50 DAU** with `pgvector` | Chat history + `tsvector` GIN indexes + doc versions + `pgvector` HNSW indexes |
| **9. Cloudflare Realtime TURN** | 1,000 GB / month | 700 GB / month | **~300–400 active huddle users** | ~20% of WebRTC huddles falling back to TURN relay at ~675 MB/hr |

> **Capacity Gate Conclusion:** Free tier (`$0/mo`) is viable **only for internal staging and pilot demos up to ~20 DAU** (and even then, Render's 15-minute sleep breaks incoming webhooks/Slack commands). **At ~25–45 DAU**, Render, Groq, Resend, and Supabase Realtime break in sequence.

---

## 4. Phased Paid Upgrade Roadmap & Monthly Cost

### Stage A — Always-On Pilot / Early Customers (25–150 DAU)
| Upgrade | Plan | Monthly Cost | Unlocks |
| :--- | :--- | :---: | :--- |
| Render Web Service | Starter (`0.5 vCPU / 512 MB`) | \$7.00 | Eliminates 15-min cold starts for webhooks, Slack commands & crons |
| Supabase | Pro Plan | \$25.00 | 8 GB DB, 500 peak Realtime conn, 5M Realtime msgs, daily backups, no sleep |
| Resend | Pro Plan | \$20.00 | 50,000 emails/mo, removes 100/day hard cap |
| Groq API | Developer Tier (PAYG) | ~\$5.00 | ~1,000 RPM, ~250k–300k TPM (estimated ~10M tokens/mo) |
| Upstash Redis | PAYG (or Fixed 250 MB) | \$1.00–\$10.00 | PAYG ~\$0.20/100k cmds (~500k–1M cmds/mo) |
| Cloudflare R2 + TURN | Free tier sufficient | \$0.00 | <10 GB storage, <1 TB TURN egress |
| **Stage A Total** | | **~\$58 – \$67 / month** | Supports ~100–150 DAU cleanly |

### Stage B — Growth Scale (500 DAU / ~20–40 SMB Orgs)
| Upgrade | Plan | Monthly Cost | Consumption Estimate |
| :--- | :--- | :---: | :--- |
| Render Web Service | Standard (`1 vCPU / 2 GB RAM`) | \$25.00 | Handles concurrent SSR, PDF exports, Jira/CSV imports & automation |
| Supabase | Pro + Realtime overages | ~\$77.50 | \$25 base + ~\$10 (675 peak conn) + ~\$42.50 (22M Realtime msgs) |
| Upstash Redis | Fixed 250 MB (or PAYG ~2.5M cmds) | \$5.00–\$10.00 | Predictable rate-limiting, caching & automation queues |
| Resend | Pro Plan | \$20.00 | ~27,500 emails/mo (under 50k limit) |
| Groq API | Developer Tier (PAYG) | ~\$15.00 | ~30–40M tokens/mo across summaries, Q&A, NL-to-TQL |
| Cloudflare R2 | PAYG (~50 GB) | ~\$1.50 | 50 GB storage (\$0.75) + Class A/B ops |
| Cloudflare Realtime TURN | PAYG (~1.2 TB egress) | ~\$10.00 | 1,000 GB free + 200 GB @ \$0.05/GB |
| **Stage B Total** | | **~\$154 – \$159 / month** | **~\$0.31 / DAU / month** |

### Stage C — Optional Paid Tiers Documented (Blocked by Supabase Plan)
- **SAML SSO & SCIM (Phase 8):** Requires Supabase Pro (\$25/mo) + Supabase Enterprise/Add-on pricing or dedicated Auth IdP; documented behind a feature flag (`enterprise_security`) and not enabled on Free Tier.
- **Large Huddles (>4 participants SFU, Phase 7):** P2P mesh is \$0 server cost up to ~4 participants; larger rooms require Cloudflare Realtime SFU (\$0.05/GB after 1 TB shared free pool) or LiveKit Cloud (\$50+/mo).
