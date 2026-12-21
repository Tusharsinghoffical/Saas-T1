-- ============================================================================
-- PHASE 10: SERVICE DESK, SLA TIMERS, NOTIFICATION PREFERENCES & I18N
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.service_queues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  name text NOT NULL,
  sla_policy_json jsonb NOT NULL DEFAULT '{"urgentMinutes":60,"highMinutes":240,"mediumMinutes":480,"lowMinutes":1440}'::jsonb,
  canned_responses_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_service_queues_org
  ON public.service_queues (org_id)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  queue_id uuid NOT NULL REFERENCES public.service_queues(id) ON DELETE CASCADE,
  task_id uuid REFERENCES public.tasks(id) ON DELETE SET NULL,
  requester_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject text NOT NULL,
  description text NOT NULL DEFAULT '',
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  sla_due_at timestamptz NOT NULL,
  breached_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_service_requests_org_sla
  ON public.service_requests (org_id, status, sla_due_at)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.service_request_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  request_id uuid NOT NULL REFERENCES public.service_requests(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL,
  is_internal boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_service_request_comments_req
  ON public.service_request_comments (org_id, request_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  digest_frequency text NOT NULL DEFAULT 'immediate' CHECK (digest_frequency IN ('immediate', 'hourly', 'daily', 'off')),
  quiet_hours_start text,
  quiet_hours_end text,
  web_push_subscription jsonb,
  preferred_locale text NOT NULL DEFAULT 'en' CHECK (preferred_locale IN ('en', 'hi')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.service_queues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_request_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_queues_tenant_select ON public.service_queues;
CREATE POLICY service_queues_tenant_select ON public.service_queues
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND deleted_at IS NULL
  );

DROP POLICY IF EXISTS service_queues_admin_write ON public.service_queues;
CREATE POLICY service_queues_admin_write ON public.service_queues
  FOR ALL USING (
    org_id = public.current_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  );

DROP POLICY IF EXISTS service_requests_tenant_select ON public.service_requests;
CREATE POLICY service_requests_tenant_select ON public.service_requests
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND deleted_at IS NULL
    AND (
      public.current_user_role() IN ('admin', 'manager')
      OR requester_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS service_requests_tenant_insert ON public.service_requests;
CREATE POLICY service_requests_tenant_insert ON public.service_requests
  FOR INSERT WITH CHECK (
    org_id = public.current_org_id()
    AND requester_id = auth.uid()
  );

DROP POLICY IF EXISTS service_requests_agent_update ON public.service_requests;
CREATE POLICY service_requests_agent_update ON public.service_requests
  FOR UPDATE USING (
    org_id = public.current_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  );

-- Internal comments are strictly hidden from requesters/guests
DROP POLICY IF EXISTS service_request_comments_select ON public.service_request_comments;
CREATE POLICY service_request_comments_select ON public.service_request_comments
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND (
      public.current_user_role() IN ('admin', 'manager')
      OR (
        is_internal = false
        AND EXISTS (
          SELECT 1 FROM public.service_requests sr
          WHERE sr.id = service_request_comments.request_id
            AND sr.requester_id = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS service_request_comments_insert ON public.service_request_comments;
CREATE POLICY service_request_comments_insert ON public.service_request_comments
  FOR INSERT WITH CHECK (
    org_id = public.current_org_id()
    AND author_id = auth.uid()
    AND (
      is_internal = false
      OR public.current_user_role() IN ('admin', 'manager')
    )
  );

DROP POLICY IF EXISTS notification_preferences_self_all ON public.notification_preferences;
CREATE POLICY notification_preferences_self_all ON public.notification_preferences
  FOR ALL USING (
    org_id = public.current_org_id()
    AND user_id = auth.uid()
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND user_id = auth.uid()
  );
