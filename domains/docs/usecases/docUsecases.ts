import { RequestContext } from "@/shared/types/context";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { recordActivityLogUseCase } from "@/domains/activity";
import {
  extractMentionTokens,
  hasExplicitMention,
  notifyWorkspaceUsersUseCase,
} from "@/domains/notifications";
import {
  exportDocAsMarkdown,
  sanitizeDocHtml,
  slugifyDocTitle,
} from "../entities/DocSanitizer";
import { IDocRepository, docRepository } from "../repository/docRepository";

export async function createDocSpaceUseCase(
  context: RequestContext,
  input: { key: string; name: string; description?: string | null; isPrivate?: boolean },
  repo: IDocRepository = docRepository
) {
  if (context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can create Doc spaces.");
  }
  const key = input.key.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,12}$/.test(key)) {
    throw new ValidationError("Space key must be 2-12 alphanumeric characters.");
  }
  const space = await repo.createSpace({
    orgId: context.orgId,
    key,
    name: input.name.trim(),
    description: input.description ?? null,
    isPrivate: Boolean(input.isPrivate),
    createdBy: context.userId,
  });
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "doc_space.created",
    entity: "doc_spaces",
    entityId: space.id,
    diff: { key: space.key, name: space.name },
  }).catch(() => false);
  return space;
}

export async function createDocPageUseCase(
  context: RequestContext,
  input: {
    spaceId: string;
    parentPageId?: string | null;
    title: string;
    contentHtml?: string;
    contentMarkdown?: string;
    isTemplate?: boolean;
    linkedTaskIds?: string[];
  },
  repo: IDocRepository = docRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot create doc pages.");
  }
  const space = await repo.getSpaceById(input.spaceId, context.orgId);
  if (!space) throw new NotFoundError("Doc space not found.");

  const safeHtml = sanitizeDocHtml(input.contentHtml || "");
  const page = await repo.createPage({
    orgId: context.orgId,
    spaceId: input.spaceId,
    parentPageId: input.parentPageId ?? null,
    title: input.title.trim(),
    slug: slugifyDocTitle(input.title),
    contentHtml: safeHtml,
    contentMarkdown: input.contentMarkdown || "",
    isTemplate: Boolean(input.isTemplate),
    linkedTaskIds: input.linkedTaskIds || [],
    createdBy: context.userId,
  });

  await repo.createVersion({
    orgId: context.orgId,
    pageId: page.id,
    title: page.title,
    contentHtml: safeHtml,
    contentMarkdown: page.contentMarkdown,
    editedBy: context.userId,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "doc_page.created",
    entity: "doc_pages",
    entityId: page.id,
    diff: { title: page.title, spaceId: page.spaceId },
  }).catch(() => false);

  let mentionedIds: string[] = [];
  if (input.contentMarkdown && hasExplicitMention(input.contentMarkdown)) {
    const res = await notifyWorkspaceUsersUseCase({
      orgId: context.orgId,
      actorId: context.userId,
      mentionText: input.contentMarkdown,
      type: "doc.mentioned",
      title: page.title,
      message: `Mentioned you in doc "${page.title}"`,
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
      type: "doc.updated",
      title: page.title,
      message: `Published new doc "${page.title}"`,
      spaceId: page.spaceId,
      pageId: page.id,
      linkPath: `/docs?spaceId=${page.spaceId}&pageId=${page.id}`,
    });
  }

  return page;
}

export async function updateDocPageUseCase(
  context: RequestContext,
  pageId: string,
  input: {
    title?: string;
    contentHtml?: string;
    contentMarkdown?: string;
    linkedTaskIds?: string[];
  },
  repo: IDocRepository = docRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot edit doc pages.");
  }
  const existing = await repo.getPageById(pageId, context.orgId);
  if (!existing) throw new NotFoundError("Doc page not found.");

  const safeHtml =
    input.contentHtml !== undefined ? sanitizeDocHtml(input.contentHtml) : undefined;

  const updated = await repo.updatePage(pageId, context.orgId, {
    title: input.title?.trim(),
    contentHtml: safeHtml,
    contentMarkdown: input.contentMarkdown,
    linkedTaskIds: input.linkedTaskIds,
    updatedBy: context.userId,
  });

  await repo.createVersion({
    orgId: context.orgId,
    pageId,
    title: updated.title,
    contentHtml: updated.contentHtml,
    contentMarkdown: updated.contentMarkdown,
    editedBy: context.userId,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "doc_page.updated",
    entity: "doc_pages",
    entityId: pageId,
    diff: { title: updated.title },
  }).catch(() => false);

  let newlyMentionedIds: string[] = [];
  if (input.contentMarkdown) {
    const prevTokens = new Set(extractMentionTokens(existing.contentMarkdown || ""));
    const newTokens = extractMentionTokens(input.contentMarkdown).filter(
      (t) => !prevTokens.has(t)
    );
    if (newTokens.length > 0) {
      const mentionSubset = newTokens.map((t) => `@${t}`).join(" ");
      const res = await notifyWorkspaceUsersUseCase({
        orgId: context.orgId,
        actorId: context.userId,
        mentionText: `${mentionSubset} ${input.contentMarkdown}`,
        type: "doc.mentioned",
        title: updated.title,
        message: `Mentioned you in doc "${updated.title}"`,
        spaceId: updated.spaceId,
        pageId: updated.id,
        linkPath: `/docs?spaceId=${updated.spaceId}&pageId=${updated.id}`,
      });
      newlyMentionedIds = res.notifiedUserIds;
    }
  }

  if (newlyMentionedIds.length === 0) {
    await notifyWorkspaceUsersUseCase({
      orgId: context.orgId,
      actorId: context.userId,
      includeAllOrgMembers: true,
      type: "doc.updated",
      title: updated.title,
      message: `Updated doc "${updated.title}"`,
      spaceId: updated.spaceId,
      pageId: updated.id,
      linkPath: `/docs?spaceId=${updated.spaceId}&pageId=${updated.id}`,
    });
  }

  return updated;
}

export async function restoreDocVersionUseCase(
  context: RequestContext,
  pageId: string,
  versionId: string,
  repo: IDocRepository = docRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot restore doc versions.");
  }
  const version = await repo.getVersionById(versionId, pageId, context.orgId);
  if (!version) throw new NotFoundError("Doc version not found.");

  const restored = await repo.updatePage(pageId, context.orgId, {
    title: version.title,
    contentHtml: sanitizeDocHtml(version.contentHtml),
    contentMarkdown: version.contentMarkdown,
    updatedBy: context.userId,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "doc_page.restored",
    entity: "doc_pages",
    entityId: pageId,
    diff: { versionNumber: version.versionNumber },
  }).catch(() => false);
  return restored;
}

export async function exportDocMarkdownUseCase(
  context: RequestContext,
  pageId: string,
  repo: IDocRepository = docRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot export docs.");
  }
  const page = await repo.getPageById(pageId, context.orgId);
  if (!page) throw new NotFoundError("Doc page not found.");
  return {
    filename: `${page.slug}.md`,
    markdown: exportDocAsMarkdown(page.title, page.contentMarkdown),
  };
}
