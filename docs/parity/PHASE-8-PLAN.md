# Phase 8 Implementation Plan — Enterprise Security & Governance

**Feature Flag:** `enterprise_security` (default `false` in `domains/featureFlags/entities/FeatureFlag.ts`).

---

## 1. Existing Infrastructure & Reuse (G1)
- **Feature Flags:** `assertOrgFeatureEnabledUseCase(context, "enterprise_security")`.
- **RBAC & Security:** `requireRole(["admin"])` for security policy & custom role mutations, `handleAuthError`, `checkIdempotencyHeader`, `jsonNoCache`, `checkRateLimit`, Zod `.strict()`, `recordActivityLogUseCase`.
- **Audit & Compliance:** Reuse `activity_logs` for filtered audit log queries & CSV export (with formula-injection neutralization).
- **Crypto:** Reuse Node `crypto` (`AES-256-GCM` from `domains/integrations/entities/CryptoVault.ts` for TOTP secret encryption at rest, SHA-256 for recovery codes).

---

## 2. New Database Tables (G3)
Migration: `supabase/migrations/20261203_phase8_enterprise_security.sql` (plus `supabase/database.sql` & `infrastructure/supabase/database.types.ts`):
1. `custom_roles` (`id`, `org_id NOT NULL`, `name`, `base_role`, `permissions text[]`, `deleted_at`)
2. `org_security_policies` (`org_id PK`, `require_mfa`, `session_timeout_minutes`, `ip_allowlist_cidrs text[]`, `data_retention_days`, `guest_max_expiry_days`, `sso_config jsonb`, `updated_at`)
3. `user_mfa_enrollments` (`user_id PK`, `org_id NOT NULL`, `totp_secret_encrypted`, `recovery_code_hashes text[]`, `enabled`, `verified_at`, `updated_at`)
4. `user_security_sessions` (`id`, `org_id NOT NULL`, `user_id`, `ip_address`, `user_agent`, `last_seen_at`, `revoked_at`, `created_at`)

All tables have `org_id NOT NULL`, RLS enabled with strict tenant isolation + Admin-only write policies for org policies & custom roles.

---

## 3. New Domain (`domains/security/`, G2)
- `entities/SecurityPolicy.ts`:
  - `PERMISSION_MATRIX` allowlist & `validateCustomPermissions`.
  - RFC 6238 TOTP generator/verifier (`generateTotpSecretBase32`, `computeTotpCode`, `verifyTotpCode`) + `generateRecoveryCodes` / `hashRecoveryCode`.
  - IPv4/CIDR allowlist parser & matcher (`isIpAllowedByCidrs`) — rejects invalid CIDRs and fails closed if an allowlist is configured and client IP does not match.
  - Formula-injection-safe CSV formatter for `activity_logs` export.
- `repository/securityRepository.ts`: `SupabaseSecurityRepository`.
- `usecases/securityUsecases.ts`: `upsertOrgSecurityPolicyUseCase`, `createCustomRoleUseCase`, `deleteCustomRoleUseCase`, `enrollMfaUseCase`, `verifyAndEnableMfaUseCase`, `revokeSecuritySessionUseCase`, `exportAuditLogsCsvUseCase`.
- `api/securityController.ts` + `app/api/v1/security/`:
  - `policies/route.ts` (`GET`, `PUT`)
  - `roles/route.ts` (`GET`, `POST`, `DELETE`)
  - `mfa/route.ts` (`GET`, `POST`, `PATCH`)
  - `sessions/route.ts` (`GET`, `DELETE`)
  - `audit/route.ts` (`GET`)

---

## 4. UI & Documentation (G7, G10)
- `components/security/EnterpriseSecurityWorkspace.tsx` loaded via `next/dynamic` (`ssr: false`) at `/admin/security` + `"Enterprise Security"` link in `app/(admin)/layout.tsx`.
- `docs/parity/SOC2-ISO27001-MAPPING.md` mapping implemented controls to SOC 2 Trust Services Criteria & ISO/IEC 27001 Annex A without unverified compliance claims (G10).
