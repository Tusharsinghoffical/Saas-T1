import { z } from "zod";
import { requireRole } from "@/shared/middleware/rbacGuard";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { checkRateLimit } from "@/infrastructure/redis/redisClient";
import { ForbiddenError, NotFoundError, RateLimitError, ValidationError } from "@/shared/errors/domainErrors";
import { hasExplicitMention, notifyWorkspaceUsersUseCase } from "@/domains/notifications";
import { docRepository } from "../repository/docRepository";
import {
  createDocPageUseCase,
  createDocSpaceUseCase,
  exportDocMarkdownUseCase,
  restoreDocVersionUseCase,
  updateDocPageUseCase,
} from "../usecases/docUsecases";

const createSpaceSchema = z
  .object({
    key: z.string().min(2).max(12),
    name: z.string().min(1).max(120),
    description: z.string().max(500).nullable().optional(),
    isPrivate: z.boolean().default(false),
  })
  .strict();

const createPageSchema = z
  .object({
    spaceId: z.string().uuid(),
    parentPageId: z.string().uuid().nullable().optional(),
    title: z.string().min(1).max(200),
    contentHtml: z.string().max(200000).default(""),
    contentMarkdown: z.string().max(200000).default(""),
    isTemplate: z.boolean().default(false),
    linkedTaskIds: z.array(z.string().uuid()).max(25).default([]),
  })
  .strict();

const updatePageSchema = z
  .object({
    action: z.enum(["update", "restore"]).default("update"),
    pageId: z.string().uuid(),
    versionId: z.string().uuid().optional(),
    title: z.string().min(1).max(200).optional(),
    contentHtml: z.string().max(200000).optional(),
    contentMarkdown: z.string().max(200000).optional(),
    linkedTaskIds: z.array(z.string().uuid()).max(25).optional(),
  })
  .strict();

const commentSchema = z
  .object({
    pageId: z.string().uuid(),
    anchorText: z.string().max(200).nullable().optional(),
    body: z.string().min(1).max(2000),
  })
  .strict();

const whiteboardSchema = z
  .object({
    id: z.string().uuid().optional(),
    spaceId: z.string().uuid().nullable().optional(),
    title: z.string().min(1).max(120),
    canvasJson: z.record(z.unknown()).default({ nodes: [] }),
  })
  .strict();

export const docController = {
  async listSpaces() {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "docs_wiki");
    const existing = await docRepository.listSpaces(context.orgId);
    if (existing.length > 0) return existing;
    try {
      const starterSpace = await docRepository.createSpace({
        orgId: context.orgId,
        key: "TEAM",
        name: "Team Notes & Guides",
        description: "Shared team guides, meeting notes, and SOPs.",
        isPrivate: false,
        createdBy: context.userId,
      });
      await createDocPageUseCase(context, {
        spaceId: starterSpace.id,
        title: "Welcome to Team Docs",
        contentMarkdown:
          "# Welcome to Team Docs\n\nUse this space to write guides, meeting notes, and checklists.\n\n- Tag teammates with @name\n- Add topic tags like #onboarding #sop #notes\n- Save versions automatically every time you click Save",
        contentHtml:
          "<h1>Welcome to Team Docs</h1><p>Use this space to write guides, meeting notes, and checklists.</p><ul><li>Tag teammates with @name</li><li>Add topic tags like #onboarding #sop #notes</li><li>Save versions automatically every time you click Save</li></ul>",
      }).catch(() => null);
      return [starterSpace];
    } catch {
      return existing;
    }
  },

  async createSpace(body: unknown) {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "docs_wiki");
    const parsed = createSpaceSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid space.");
    return await createDocSpaceUseCase(context, parsed.data);
  },

  async deleteSpace(spaceId: string) {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "docs_wiki");
    await docRepository.softDeleteSpace(spaceId, context.orgId);
    return { deleted: true };
  },

  async getPagesOrExport(searchParams: URLSearchParams) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "docs_wiki");
    const exportPageId = searchParams.get("exportPageId");
    if (exportPageId) {
      return await exportDocMarkdownUseCase(context, exportPageId);
    }
    const versionsPageId = searchParams.get("versionsPageId");
    if (versionsPageId) {
      return await docRepository.listVersions(versionsPageId, context.orgId);
    }
    const spaceId = searchParams.get("spaceId");
    if (!spaceId) throw new ValidationError("Query parameter 'spaceId' is required.");
    return await docRepository.listPages(context.orgId, spaceId);
  },

  async createPage(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "docs_wiki");
    const rl = await checkRateLimit(`docs:${context.orgId}:${context.userId}`, 40, 60);
    if (!rl.success) throw new RateLimitError("Too many doc operations.", rl.resetInSeconds);
    const parsed = createPageSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid page.");
    return await createDocPageUseCase(context, parsed.data);
  },

  async updatePage(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "docs_wiki");
    const parsed = updatePageSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid update.");
    if (parsed.data.action === "restore") {
      if (!parsed.data.versionId) throw new ValidationError("versionId is required to restore.");
      return await restoreDocVersionUseCase(context, parsed.data.pageId, parsed.data.versionId);
    }
    return await updateDocPageUseCase(context, parsed.data.pageId, parsed.data);
  },

  async deletePage(pageId: string) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "docs_wiki");
    const page = await docRepository.getPageById(pageId, context.orgId);
    if (!page) throw new NotFoundError("Doc page not found.");
    if (context.role !== "admin" && page.createdBy !== context.userId) {
      throw new ForbiddenError("You can only delete pages you created. Admins have master delete.");
    }
    await docRepository.softDeletePage(pageId, context.orgId);
    return { deleted: true };
  },

  async listComments(pageId: string) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "docs_wiki");
    return await docRepository.listComments(pageId, context.orgId);
  },

  async addComment(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "docs_wiki");
    const parsed = commentSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid comment.");
    const comment = await docRepository.addComment({
      orgId: context.orgId,
      pageId: parsed.data.pageId,
      userId: context.userId,
      anchorText: parsed.data.anchorText,
      body: parsed.data.body.trim(),
    });
    const page = await docRepository.getPageById(parsed.data.pageId, context.orgId).catch(() => null);
    if (page) {
      const snippet = parsed.data.body.trim().slice(0, 140);
      let mentionedIds: string[] = [];
      if (hasExplicitMention(parsed.data.body)) {
        const res = await notifyWorkspaceUsersUseCase({
          orgId: context.orgId,
          actorId: context.userId,
          mentionText: parsed.data.body,
          type: "doc.mentioned",
          title: page.title,
          message: `Mentioned you on note "${page.title}"`,
          reason: snippet,
          spaceId: page.spaceId,
          pageId: page.id,
          linkPath: `/docs?spaceId=${page.spaceId}&pageId=${page.id}`,
        });
        mentionedIds = res.notifiedUserIds;
      }
      if (mentionedIds.length === 0) {
        await notifyWorkspaceUsersUseCase({
          orgId: context.orgId,
          actorId: context.userId,
          includeAllOrgMembers: true,
          type: "doc.commented",
          title: page.title,
          message: `Commented on note "${page.title}"`,
          reason: snippet,
          spaceId: page.spaceId,
          pageId: page.id,
          linkPath: `/docs?spaceId=${page.spaceId}&pageId=${page.id}`,
        });
      }
    }
    return comment;
  },

  async deleteComment(commentId: string) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "docs_wiki");
    await docRepository.deleteComment(
      commentId,
      context.orgId,
      context.userId,
      context.role === "admin"
    );
    return { deleted: true };
  },

  async listWhiteboards(spaceId?: string | null) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "whiteboard_canvas");
    return await docRepository.listWhiteboards(context.orgId, spaceId);
  },

  async saveWhiteboard(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "whiteboard_canvas");
    const parsed = whiteboardSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid whiteboard.");
    return await docRepository.saveWhiteboard({
      id: parsed.data.id,
      orgId: context.orgId,
      spaceId: parsed.data.spaceId,
      title: parsed.data.title.trim(),
      canvasJson: parsed.data.canvasJson,
      createdBy: context.userId,
    });
  },
};
