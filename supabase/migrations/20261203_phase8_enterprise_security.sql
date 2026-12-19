-- ============================================================================
-- PHASE 8: ENTERPRISE SECURITY, CUSTOM ROLES, MFA & SESSION GOVERNANCE
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.custom_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  base_role text NOT NULL CHECK (base_role IN ('manager', 'employee')),
  permissions text[] NOT NULL DEFAULT '{}',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_custom_roles_org
  ON public.custom_roles (org_id)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.org_security_policies (
  org_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  require_mfa boolean NOT NULL DEFAULT false,
  session_timeout_minutes integer NOT NULL DEFAULT 480 CHECK (session_timeout_minutes BETWEEN 15 AND 43200),
  ip_allowlist_cidrs text[] NOT NULL DEFAULT '{}',
  data_retention_days integer NOT NULL DEFAULT 365 CHECK (data_retention_days BETWEEN 30 AND 3650),
  guest_max_expiry_days integer NOT NULL DEFAULT 30 CHECK (guest_max_expiry_days BETWEEN 1 AND 90),
  sso_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_mfa_enrollments (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  totp_secret_encrypted text NOT NULL,
  recovery_code_hashes text[] NOT NULL DEFAULT '{}',
  enabled boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_mfa_org
  ON public.user_mfa_enrollments (org_id, enabled);

CREATE TABLE IF NOT EXISTS public.user_security_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ip_address text,
  user_agent text,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_security_sessions_org_user
  ON public.user_security_sessions (org_id, user_id, revoked_at);

ALTER TABLE public.custom_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_security_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_mfa_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_security_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS custom_roles_tenant_select ON public.custom_roles;
CREATE POLICY custom_roles_tenant_select ON public.custom_roles
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND deleted_at IS NULL
    AND public.current_user_role() <> 'guest'
  );

DROP POLICY IF EXISTS custom_roles_admin_write ON public.custom_roles;
CREATE POLICY custom_roles_admin_write ON public.custom_roles
  FOR ALL USING (
    org_id = public.current_org_id()
    AND public.current_user_role() = 'admin'
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_user_role() = 'admin'
  );

DROP POLICY IF EXISTS org_security_policies_select ON public.org_security_policies;
CREATE POLICY org_security_policies_select ON public.org_security_policies
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
  );

DROP POLICY IF EXISTS org_security_policies_admin_write ON public.org_security_policies;
CREATE POLICY org_security_policies_admin_write ON public.org_security_policies
  FOR ALL USING (
    org_id = public.current_org_id()
    AND public.current_user_role() = 'admin'
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_user_role() = 'admin'
  );

DROP POLICY IF EXISTS user_mfa_self_all ON public.user_mfa_enrollments;
CREATE POLICY user_mfa_self_all ON public.user_mfa_enrollments
  FOR ALL USING (
    org_id = public.current_org_id()
    AND (user_id = auth.uid() OR public.current_user_role() = 'admin')
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND user_id = auth.uid()
  );

DROP POLICY IF EXISTS user_security_sessions_all ON public.user_security_sessions;
CREATE POLICY user_security_sessions_all ON public.user_security_sessions
  FOR ALL USING (
    org_id = public.current_org_id()
    AND (user_id = auth.uid() OR public.current_user_role() = 'admin')
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND user_id = auth.uid()
  );
