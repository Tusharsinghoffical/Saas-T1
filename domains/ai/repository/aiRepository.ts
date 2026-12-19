import { createServerDbClient } from "@/infrastructure/supabase/supabaseServer";
import { IndexableAiSource } from "../entities/AiGuardrails";

export interface EmbeddedChunkRecord {
  id: string;
  orgId: string;
  sourceType: IndexableAiSource;
  sourceId: string;
  chunkText: string;
  embedding: number[];
  updatedAt: string;
}

export interface LiveWorkspaceSnippet {
  sourceType: IndexableAiSource;
  sourceId: string;
  text: string;
}

export interface IAiRepository {
  upsertEmbedding(input: {
    orgId: string;
    sourceType: IndexableAiSource;
    sourceId: string;
    chunkText: string;
    embedding: number[];
  }): Promise<void>;
  listOrgEmbeddings(orgId: string, limit?: number): Promise<EmbeddedChunkRecord[]>;
  fetchSummarySourceText(
    orgId: string,
    targetType: "task" | "doc" | "message" | "sprint" | "standup" | "catchup",
    targetId?: string,
    userId?: string,
    role?: string
  ): Promise<string[]>;
  fetchLiveQaContext?(
    orgId: string,
    userId: string,
    role: string,
    query: string,
    limit?: number
  ): Promise<LiveWorkspaceSnippet[]>;
}

function parsePgVector(raw: unknown): number[] {
  if (Array.isArray(raw)) return raw.map(Number);
  if (typeof raw === "string") {
    return raw
      .replace(/^\[|\]$/g, "")
      .split(",")
      .filter(Boolean)
      .map(Number);
  }
  return [];
}

async function getAccessibleChannelIds(
  db: any,
  orgId: string,
  userId?: string
): Promise<string[]> {
  const [publicRes, memberRes] = await Promise.all([
    (db.from("channels") as any)
      .select("id")
      .eq("org_id", orgId)
      .eq("is_dm", false)
      .is("archived_at", null)
      .limit(40),
    userId
      ? (db.from("channel_members") as any)
          .select("channel_id")
          .eq("user_id", userId)
          .limit(60)
      : Promise.resolve({ data: [] }),
  ]);

  const ids = new Set<string>();
  for (const ch of publicRes.data ?? []) {
    if (ch?.id) ids.add(String(ch.id));
  }
  for (const m of memberRes.data ?? []) {
    if (m?.channel_id) ids.add(String(m.channel_id));
  }
  return Array.from(ids);
}

export class SupabaseAiRepository implements IAiRepository {
  async upsertEmbedding(input: {
    orgId: string;
    sourceType: IndexableAiSource;
    sourceId: string;
    chunkText: string;
    embedding: number[];
  }): Promise<void> {
    const admin = createServerDbClient();
    const vectorLiteral = `[${input.embedding.join(",")}]`;
    const { error } = await (admin.from("content_embeddings") as any).upsert(
      {
        org_id: input.orgId,
        source_type: input.sourceType,
        source_id: input.sourceId,
        chunk_text: input.chunkText,
        embedding: vectorLiteral,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "org_id,source_type,source_id" }
    );
    if (error) throw new Error(`Failed to upsert embedding: ${error.message}`);
  }

  async listOrgEmbeddings(orgId: string, limit: number = 200): Promise<EmbeddedChunkRecord[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("content_embeddings") as any)
      .select("id, org_id, source_type, source_id, chunk_text, embedding, updated_at")
      .eq("org_id", orgId)
      .order("updated_at", { ascending: false })
      .limit(limit);
    if (error) return [];
    return (data ?? []).map((r: any) => ({
      id: r.id,
      orgId: r.org_id,
      sourceType: r.source_type,
      sourceId: r.source_id,
      chunkText: r.chunk_text,
      embedding: parsePgVector(r.embedding),
      updatedAt: r.updated_at,
    }));
  }

  async fetchLiveQaContext(
    orgId: string,
    userId: string,
    role: string,
    query: string,
    limit: number = 40
  ): Promise<LiveWorkspaceSnippet[]> {
    const db = createServerDbClient();
    const isEmployee = role === "employee";
    const isAdmin = role === "admin";
    const snippets: LiveWorkspaceSnippet[] = [];

    // 1. Role-scoped non-deleted tasks
    let tasksQ = (db.from("tasks") as any)
      .select("id, title, description, status, priority, assignee_id, created_by")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(limit);

    if (isEmployee) {
      tasksQ = tasksQ.or(`assignee_id.eq.${userId},created_by.eq.${userId}`);
    }

    // 2. Role-scoped docs
    let docsQ = (db.from("doc_pages") as any)
      .select("id, title, content_markdown, visibility, created_by")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(20);

    if (!isAdmin) {
      docsQ = docsQ.or(`visibility.eq.org,created_by.eq.${userId}`);
    }

    const [tasksRes, docsRes, channelIds] = await Promise.all([
      tasksQ,
      docsQ,
      getAccessibleChannelIds(db, orgId, userId),
    ]);

    for (const t of tasksRes.data ?? []) {
      const desc = t.description ? ` — ${String(t.description).slice(0, 220)}` : "";
      snippets.push({
        sourceType: "task",
        sourceId: t.id,
        text: `Task: ${t.title} [Status: ${t.status}, Priority: ${t.priority}]${desc}`,
      });
    }

    for (const d of docsRes.data ?? []) {
      const body = d.content_markdown ? ` — ${String(d.content_markdown).slice(0, 260)}` : "";
      snippets.push({
        sourceType: "doc",
        sourceId: d.id,
        text: `Doc: ${d.title}${body}`,
      });
    }

    // 3. Accessible chat messages (never queries ephemeral_media)
    if (channelIds.length > 0) {
      const { data: msgRows } = await (db.from("messages") as any)
        .select("id, body, created_at")
        .eq("org_id", orgId)
        .in("channel_id", channelIds)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(25);

      for (const m of msgRows ?? []) {
        if (!m?.body) continue;
        snippets.push({
          sourceType: "message",
          sourceId: m.id,
          text: `Chat message: ${String(m.body).slice(0, 240)}`,
        });
      }
    }

    // Prioritize keyword matches so query-relevant workspace context stays within limit
    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    if (terms.length === 0) return snippets.slice(0, limit);

    return snippets
      .map((item) => {
        const lower = item.text.toLowerCase();
        const hits = terms.filter((term) => lower.includes(term)).length;
        return { item, hits };
      })
      .sort((a, b) => b.hits - a.hits)
      .slice(0, limit)
      .map((x) => x.item);
  }

  async fetchSummarySourceText(
    orgId: string,
    targetType: "task" | "doc" | "message" | "sprint" | "standup" | "catchup",
    targetId?: string,
    userId?: string,
    role?: string
  ): Promise<string[]> {
    const admin = createServerDbClient();
    const isEmployee = role === "employee" && Boolean(userId);
    const isAdmin = role === "admin";

    if (targetType === "doc") {
      let q = (admin.from("doc_pages") as any)
        .select("title, content_markdown, visibility, created_by")
        .eq("org_id", orgId)
        .is("deleted_at", null);

      if (targetId) {
        q = q.eq("id", targetId);
      } else {
        q = q.order("updated_at", { ascending: false }).limit(8);
      }
      if (!isAdmin && userId) {
        q = q.or(`visibility.eq.org,created_by.eq.${userId}`);
      }
      const { data } = await q;
      return (data ?? []).map(
        (d: any) => `Doc: ${d.title}\n${String(d.content_markdown || "").slice(0, 500)}`
      );
    }

    if (targetType === "message") {
      const accessibleIds = await getAccessibleChannelIds(admin, orgId, userId);
      if (targetId && !accessibleIds.includes(targetId)) {
        return [];
      }
      if (accessibleIds.length === 0) return [];

      let q = (admin.from("messages") as any)
        .select("body, created_at")
        .eq("org_id", orgId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(30);

      q = targetId ? q.eq("channel_id", targetId) : q.in("channel_id", accessibleIds);
      const { data } = await q;
      return (data ?? []).map((m: any) => `[${m.created_at}] ${m.body}`);
    }

    // Tasks / sprint / standup / catchup (never queries ephemeral_media)
    let tasksQ = (admin.from("tasks") as any)
      .select("id, title, status, priority, updated_at")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(25);

    if (targetId && targetType === "task") {
      tasksQ = tasksQ.eq("id", targetId);
    }
    if (isEmployee && userId) {
      tasksQ = tasksQ.or(`assignee_id.eq.${userId},created_by.eq.${userId}`);
    }

    const { data } = await tasksQ;
    return (data ?? []).map(
      (t: any) => `[Task ${t.id}] (${t.status}/${t.priority}) ${t.title}`
    );
  }
}

export const aiRepository = new SupabaseAiRepository();
