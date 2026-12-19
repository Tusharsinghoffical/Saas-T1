import { createServerDbClient } from "@/infrastructure/supabase/supabaseServer";
import { DocPage, DocPageVersion, DocSpace } from "../entities/DocSanitizer";

export interface IDocRepository {
  listSpaces(orgId: string): Promise<DocSpace[]>;
  getSpaceById(spaceId: string, orgId: string): Promise<DocSpace | null>;
  createSpace(input: {
    orgId: string;
    key: string;
    name: string;
    description?: string | null;
    isPrivate: boolean;
    createdBy: string;
  }): Promise<DocSpace>;
  softDeleteSpace(spaceId: string, orgId: string): Promise<void>;

  listPages(orgId: string, spaceId: string): Promise<DocPage[]>;
  getPageById(pageId: string, orgId: string): Promise<DocPage | null>;
  createPage(input: {
    orgId: string;
    spaceId: string;
    parentPageId?: string | null;
    title: string;
    slug: string;
    contentHtml: string;
    contentMarkdown: string;
    isTemplate?: boolean;
    linkedTaskIds?: string[];
    createdBy: string;
  }): Promise<DocPage>;
  updatePage(
    pageId: string,
    orgId: string,
    updates: Partial<{
      title: string;
      contentHtml: string;
      contentMarkdown: string;
      parentPageId: string | null;
      linkedTaskIds: string[];
      updatedBy: string;
    }>
  ): Promise<DocPage>;
  softDeletePage(pageId: string, orgId: string): Promise<void>;

  listVersions(pageId: string, orgId: string): Promise<DocPageVersion[]>;
  createVersion(input: {
    orgId: string;
    pageId: string;
    title: string;
    contentHtml: string;
    contentMarkdown: string;
    editedBy: string;
  }): Promise<DocPageVersion>;
  getVersionById(versionId: string, pageId: string, orgId: string): Promise<DocPageVersion | null>;

  listComments(pageId: string, orgId: string): Promise<any[]>;
  addComment(input: {
    orgId: string;
    pageId: string;
    userId: string;
    anchorText?: string | null;
    body: string;
  }): Promise<any>;
  deleteComment(commentId: string, orgId: string, userId: string, isAdmin: boolean): Promise<void>;

  listWhiteboards(orgId: string, spaceId?: string | null): Promise<any[]>;
  saveWhiteboard(input: {
    id?: string;
    orgId: string;
    spaceId?: string | null;
    title: string;
    canvasJson: Record<string, unknown>;
    createdBy: string;
  }): Promise<any>;
}

function mapSpace(r: any): DocSpace {
  return {
    id: r.id,
    orgId: r.org_id,
    key: r.key,
    name: r.name,
    description: r.description ?? null,
    isPrivate: Boolean(r.is_private),
    createdAt: r.created_at,
  };
}

function mapPage(r: any): DocPage {
  return {
    id: r.id,
    orgId: r.org_id,
    spaceId: r.space_id,
    parentPageId: r.parent_page_id ?? null,
    title: r.title,
    slug: r.slug,
    contentHtml: r.content_html || "",
    contentMarkdown: r.content_markdown || "",
    position: Number(r.position || 0),
    isTemplate: Boolean(r.is_template),
    linkedTaskIds: r.linked_task_ids || [],
    createdBy: r.created_by ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export class SupabaseDocRepository implements IDocRepository {
  async listSpaces(orgId: string): Promise<DocSpace[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("doc_spaces")
      .select("*")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (data || []).map(mapSpace);
  }

  async getSpaceById(spaceId: string, orgId: string): Promise<DocSpace | null> {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("doc_spaces")
      .select("*")
      .eq("id", spaceId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();
    return data ? mapSpace(data) : null;
  }

  async createSpace(input: {
    orgId: string;
    key: string;
    name: string;
    description?: string | null;
    isPrivate: boolean;
    createdBy: string;
  }): Promise<DocSpace> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("doc_spaces")
      .insert({
        org_id: input.orgId,
        key: input.key.toUpperCase(),
        name: input.name,
        description: input.description ?? null,
        is_private: input.isPrivate,
        created_by: input.createdBy,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create doc space");
    return mapSpace(data);
  }

  async softDeleteSpace(spaceId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    await (admin as any)
      .from("doc_spaces")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", spaceId)
      .eq("org_id", orgId);
  }

  async listPages(orgId: string, spaceId: string): Promise<DocPage[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("doc_pages")
      .select("*")
      .eq("org_id", orgId)
      .eq("space_id", spaceId)
      .is("deleted_at", null)
      .order("position", { ascending: true });
    if (error) throw new Error(error.message);
    return (data || []).map(mapPage);
  }

  async getPageById(pageId: string, orgId: string): Promise<DocPage | null> {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("doc_pages")
      .select("*")
      .eq("id", pageId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();
    return data ? mapPage(data) : null;
  }

  async createPage(input: {
    orgId: string;
    spaceId: string;
    parentPageId?: string | null;
    title: string;
    slug: string;
    contentHtml: string;
    contentMarkdown: string;
    isTemplate?: boolean;
    linkedTaskIds?: string[];
    createdBy: string;
  }): Promise<DocPage> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("doc_pages")
      .insert({
        org_id: input.orgId,
        space_id: input.spaceId,
        parent_page_id: input.parentPageId ?? null,
        title: input.title,
        slug: input.slug,
        content_html: input.contentHtml,
        content_markdown: input.contentMarkdown,
        is_template: Boolean(input.isTemplate),
        linked_task_ids: input.linkedTaskIds || [],
        created_by: input.createdBy,
        updated_by: input.createdBy,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create doc page");
    return mapPage(data);
  }

  async updatePage(
    pageId: string,
    orgId: string,
    updates: Partial<{
      title: string;
      contentHtml: string;
      contentMarkdown: string;
      parentPageId: string | null;
      linkedTaskIds: string[];
      updatedBy: string;
    }>
  ): Promise<DocPage> {
    const admin = createServerDbClient();
    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (updates.title !== undefined) payload.title = updates.title;
    if (updates.contentHtml !== undefined) payload.content_html = updates.contentHtml;
    if (updates.contentMarkdown !== undefined) payload.content_markdown = updates.contentMarkdown;
    if (updates.parentPageId !== undefined) payload.parent_page_id = updates.parentPageId;
    if (updates.linkedTaskIds !== undefined) payload.linked_task_ids = updates.linkedTaskIds;
    if (updates.updatedBy !== undefined) payload.updated_by = updates.updatedBy;

    const { data, error } = await (admin as any)
      .from("doc_pages")
      .update(payload)
      .eq("id", pageId)
      .eq("org_id", orgId)
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to update doc page");
    return mapPage(data);
  }

  async softDeletePage(pageId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    await (admin as any)
      .from("doc_pages")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", pageId)
      .eq("org_id", orgId);
  }

  async listVersions(pageId: string, orgId: string): Promise<DocPageVersion[]> {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("doc_page_versions")
      .select("*")
      .eq("org_id", orgId)
      .eq("page_id", pageId)
      .order("version_number", { ascending: false })
      .limit(30);
    return (data || []).map((r: any) => ({
      id: r.id,
      pageId: r.page_id,
      versionNumber: r.version_number,
      title: r.title,
      contentHtml: r.content_html,
      contentMarkdown: r.content_markdown,
      editedBy: r.edited_by ?? null,
      createdAt: r.created_at,
    }));
  }

  async createVersion(input: {
    orgId: string;
    pageId: string;
    title: string;
    contentHtml: string;
    contentMarkdown: string;
    editedBy: string;
  }): Promise<DocPageVersion> {
    const admin = createServerDbClient();
    const { data: latest } = await (admin as any)
      .from("doc_page_versions")
      .select("version_number")
      .eq("org_id", input.orgId)
      .eq("page_id", input.pageId)
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle();
    const nextNum = (latest?.version_number || 0) + 1;

    const { data, error } = await (admin as any)
      .from("doc_page_versions")
      .insert({
        org_id: input.orgId,
        page_id: input.pageId,
        version_number: nextNum,
        title: input.title,
        content_html: input.contentHtml,
        content_markdown: input.contentMarkdown,
        edited_by: input.editedBy,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to snapshot version");
    return {
      id: data.id,
      pageId: data.page_id,
      versionNumber: data.version_number,
      title: data.title,
      contentHtml: data.content_html,
      contentMarkdown: data.content_markdown,
      editedBy: data.edited_by ?? null,
      createdAt: data.created_at,
    };
  }

  async getVersionById(versionId: string, pageId: string, orgId: string) {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("doc_page_versions")
      .select("*")
      .eq("id", versionId)
      .eq("page_id", pageId)
      .eq("org_id", orgId)
      .maybeSingle();
    if (!data) return null;
    return {
      id: data.id,
      pageId: data.page_id,
      versionNumber: data.version_number,
      title: data.title,
      contentHtml: data.content_html,
      contentMarkdown: data.content_markdown,
      editedBy: data.edited_by ?? null,
      createdAt: data.created_at,
    };
  }

  async listComments(pageId: string, orgId: string) {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("doc_comments")
      .select("*, profiles:user_id(full_name)")
      .eq("org_id", orgId)
      .eq("page_id", pageId)
      .is("deleted_at", null)
      .order("created_at", { ascending: true });
    return data || [];
  }

  async addComment(input: {
    orgId: string;
    pageId: string;
    userId: string;
    anchorText?: string | null;
    body: string;
  }) {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("doc_comments")
      .insert({
        org_id: input.orgId,
        page_id: input.pageId,
        user_id: input.userId,
        anchor_text: input.anchorText ?? null,
        body: input.body,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to add doc comment");
    return data;
  }

  async deleteComment(commentId: string, orgId: string, userId: string, isAdmin: boolean) {
    const admin = createServerDbClient();
    let q = (admin as any)
      .from("doc_comments")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", commentId)
      .eq("org_id", orgId);
    if (!isAdmin) q = q.eq("user_id", userId);
    await q;
  }

  async listWhiteboards(orgId: string, spaceId?: string | null) {
    const admin = createServerDbClient();
    let q = (admin as any)
      .from("whiteboards")
      .select("*")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false });
    if (spaceId) q = q.eq("space_id", spaceId);
    const { data } = await q;
    return data || [];
  }

  async saveWhiteboard(input: {
    id?: string;
    orgId: string;
    spaceId?: string | null;
    title: string;
    canvasJson: Record<string, unknown>;
    createdBy: string;
  }) {
    const admin = createServerDbClient();
    if (input.id) {
      const { data, error } = await (admin as any)
        .from("whiteboards")
        .update({
          title: input.title,
          canvas_json: input.canvasJson,
          updated_at: new Date().toISOString(),
        })
        .eq("id", input.id)
        .eq("org_id", input.orgId)
        .select()
        .single();
      if (error || !data) throw new Error(error?.message || "Failed to update whiteboard");
      return data;
    }
    const { data, error } = await (admin as any)
      .from("whiteboards")
      .insert({
        org_id: input.orgId,
        space_id: input.spaceId ?? null,
        title: input.title,
        canvas_json: input.canvasJson,
        created_by: input.createdBy,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create whiteboard");
    return data;
  }
}

export const docRepository = new SupabaseDocRepository();
