# SOC 2 & ISO/IEC 27001 Technical Controls Mapping

> **Important Note (Global Rule G10):** This document maps implemented technical controls in TASQ-ONE to common Trust Services Criteria (SOC 2) and ISO/IEC 27001:2022 Annex A controls. It is an engineering reference only and does **not** claim formal external audit certification or compliance.

| Control Area | TASQ-ONE Technical Implementation | Evidence / Code Location | SOC 2 Ref | ISO 27001 Ref |
| :--- | :--- | :--- | :--- | :--- |
| **Tenant Isolation** | PostgreSQL RLS with `org_id NOT NULL` on all tenant tables + JWT claim checks | `supabase/database.sql`, `tests/rls/` | CC6.1, CC6.3 | A.5.15, A.8.3 |
| **Role-Based Access Control** | Fail-closed `requireRole`, middleware route confinement, `custom_roles` matrix | `shared/middleware/rbacGuard.ts`, `middleware.ts`, `domains/security/` | CC6.2, CC6.3 | A.5.15, A.5.18 |
| **Multi-Factor Auth (MFA)** | TOTP (RFC 6238) + AES-256-GCM encrypted secret + SHA-256 recovery codes + org enforcement | `domains/security/entities/SecurityPolicy.ts` | CC6.1 | A.8.5 |
| **Network & SSRF Controls** | IPv4 CIDR allowlist matcher + DNS/IP SSRF guard on webhooks & link previews | `domains/security/entities/SecurityPolicy.ts`, `domains/integrations/entities/SsrfGuard.ts` | CC6.6 | A.8.20, A.8.22 |
| **Encryption at Rest & Secrets** | AES-256-GCM envelope vault for OAuth/TOTP/webhook secrets; SHA-256 hashed API keys | `domains/integrations/entities/CryptoVault.ts` | CC6.7 | A.8.24 |
| **Audit Logging & Export** | Immutable `activity_logs` on mutations + filtered CSV export with formula-injection neutralization | `domains/activity/`, `domains/security/usecases/securityUsecases.ts` | CC7.2, CC7.3 | A.8.15 |
| **Session Governance** | `user_security_sessions` listing & Admin/self revocation + configurable session timeout | `domains/security/repository/securityRepository.ts` | CC6.1 | A.8.5 |
| **Data Minimization & Ephemeral Media** | Soft-delete (`deleted_at`), 30-day R2 cleanup cron, 3-layer auto-delete for `ephemeral_media` | `app/api/v1/cron/r2-cleanup/`, `app/api/v1/cron/ephemeral-sweep/` | P4.2, C1.2 | A.8.10 |
