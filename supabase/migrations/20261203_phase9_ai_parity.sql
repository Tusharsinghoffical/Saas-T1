-- ============================================================================
-- PHASE 9: AI PARITY, PGVECTOR EMBEDDINGS (EXCLUDES EPHEMERAL MEDIA)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.content_embeddings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  source_type text NOT NULL CHECK (source_type IN ('task', 'doc', 'message')),
  source_id uuid NOT NULL,
  chunk_text text NOT NULL,
  embedding vector(384) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, source_type, source_id)
);

CREATE INDEX IF NOT EXISTS idx_content_embeddings_org_source
  ON public.content_embeddings (org_id, source_type, updated_at DESC);

ALTER TABLE public.content_embeddings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS content_embeddings_tenant_select ON public.content_embeddings;
CREATE POLICY content_embeddings_tenant_select ON public.content_embeddings
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
  );

DROP POLICY IF EXISTS content_embeddings_tenant_write ON public.content_embeddings;
CREATE POLICY content_embeddings_tenant_write ON public.content_embeddings
  FOR ALL USING (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
  );
