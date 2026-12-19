-- ============================================================================
-- PHASE 7: EPHEMERAL HUDDLES & AUTO-DELETING CLIPS (NO RECORDING / NO AI)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.huddles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_id uuid REFERENCES public.channels(id) ON DELETE CASCADE,
  started_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_locked boolean NOT NULL DEFAULT false,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_huddles_org_active
  ON public.huddles (org_id, ended_at, started_at DESC);

CREATE TABLE IF NOT EXISTS public.huddle_participants (
  huddle_id uuid NOT NULL REFERENCES public.huddles(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  PRIMARY KEY (huddle_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_huddle_participants_org
  ON public.huddle_participants (org_id, huddle_id);

-- Ephemeral Media: strictly NO transcript, NO thumbnail, NO waveform, NO embedding columns
CREATE TABLE IF NOT EXISTS public.ephemeral_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  channel_id uuid REFERENCES public.channels(id) ON DELETE CASCADE,
  dm_recipient_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  object_key text,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 26214400),
  duration_sec integer NOT NULL CHECK (duration_sec > 0 AND duration_sec <= 300),
  delete_policy text NOT NULL DEFAULT 'all_played_or_ttl' CHECK (delete_policy IN ('all_played_or_ttl', 'ttl_only')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_ephemeral_media_sweeper
  ON public.ephemeral_media (expires_at)
  WHERE deleted_at IS NULL AND object_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ephemeral_media_org_channel
  ON public.ephemeral_media (org_id, channel_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.ephemeral_media_views (
  media_id uuid NOT NULL REFERENCES public.ephemeral_media(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  playback_token_hash text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  played_at timestamptz,
  PRIMARY KEY (media_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_ephemeral_media_views_org
  ON public.ephemeral_media_views (org_id, media_id);

-- RLS Policies
ALTER TABLE public.huddles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.huddle_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ephemeral_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ephemeral_media_views ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS huddles_tenant_select ON public.huddles;
CREATE POLICY huddles_tenant_select ON public.huddles
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND (
      public.current_user_role() <> 'guest'
      OR (
        channel_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.channel_members cm
          WHERE cm.channel_id = huddles.channel_id
            AND cm.user_id = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS huddles_tenant_write ON public.huddles;
CREATE POLICY huddles_tenant_write ON public.huddles
  FOR ALL USING (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
  );

DROP POLICY IF EXISTS huddle_participants_tenant_all ON public.huddle_participants;
CREATE POLICY huddle_participants_tenant_all ON public.huddle_participants
  FOR ALL USING (org_id = public.current_org_id())
  WITH CHECK (org_id = public.current_org_id() AND user_id = auth.uid());

DROP POLICY IF EXISTS ephemeral_media_tenant_select ON public.ephemeral_media;
CREATE POLICY ephemeral_media_tenant_select ON public.ephemeral_media
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND deleted_at IS NULL
    AND (
      (dm_recipient_id IS NOT NULL AND (sender_id = auth.uid() OR dm_recipient_id = auth.uid()))
      OR (
        dm_recipient_id IS NULL
        AND (
          public.current_user_role() <> 'guest'
          OR (
            channel_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.channel_members cm
              WHERE cm.channel_id = ephemeral_media.channel_id
                AND cm.user_id = auth.uid()
            )
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS ephemeral_media_tenant_write ON public.ephemeral_media;
CREATE POLICY ephemeral_media_tenant_write ON public.ephemeral_media
  FOR ALL USING (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
    AND sender_id = auth.uid()
  );

DROP POLICY IF EXISTS ephemeral_media_views_tenant_all ON public.ephemeral_media_views;
CREATE POLICY ephemeral_media_views_tenant_all ON public.ephemeral_media_views
  FOR ALL USING (org_id = public.current_org_id() AND user_id = auth.uid())
  WITH CHECK (org_id = public.current_org_id() AND user_id = auth.uid());

