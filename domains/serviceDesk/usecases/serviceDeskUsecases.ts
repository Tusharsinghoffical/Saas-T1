import { RequestContext } from "@/shared/types/context";
import {
  ForbiddenError,
  NotFoundError,
} from "@/shared/errors/domainErrors";
import { recordActivityLogUseCase } from "@/domains/activity";
import { hasExplicitMention, notifyWorkspaceUsersUseCase } from "@/domains/notifications";
import {
  canSeeInternalComment,
  computeSlaDueAt,
  isSlaBreached,
  ServicePriority,
} from "../entities/SlaPolicy";
import {
  IServiceDeskRepository,
  serviceDeskRepository,
} from "../repository/serviceDeskRepository";

export async function createServiceQueueUseCase(
  context: RequestContext,
  input: {
    name: string;
    slaPolicyJson?: Record<string, number>;
    cannedResponsesJson?: Array<{ title: string; body: string }>;
  },
  repo: IServiceDeskRepository = serviceDeskRepository
) {
  if (context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can create service queues.");
  }
  const queue = await repo.createQueue({
    orgId: context.orgId,
    name: input.name.trim(),
    slaPolicyJson: input.slaPolicyJson ?? {
      urgentMinutes: 60,
      highMinutes: 240,
      mediumMinutes: 480,
      lowMinutes: 1440,
    },
    cannedResponsesJson: input.cannedResponsesJson ?? [],
    createdBy: context.userId,
  });
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "service_queue.created",
    entity: "service_queues",
    entityId: queue.id,
    diff: { name: queue.name },
  }).catch(() => false);
  return queue;
}

export async function submitServiceRequestUseCase(
  context: RequestContext,
  input: {
    queueId: string;
    subject: string;
    description: string;
    priority: ServicePriority;
  },
  repo: IServiceDeskRepository = serviceDeskRepository
) {
  const queue = await repo.getQueueById(input.queueId, context.orgId);
  if (!queue) {
    throw new NotFoundError("Service queue not found in your organization.");
  }
  const slaDueAt = computeSlaDueAt(input.priority, queue.sla_policy_json || {});
  const req = await repo.createRequest({
    orgId: context.orgId,
    queueId: queue.id,
    requesterId: context.userId,
    subject: input.subject.trim(),
    description: input.description.trim(),
    priority: input.priority,
    slaDueAt,
  });
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "service_request.submitted",
    entity: "service_requests",
    entityId: req.id,
    diff: { priority: input.priority, slaDueAt },
  }).catch(() => false);

  await notifyWorkspaceUsersUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    includeAdmins: true,
    includeManagers: true,
    type: "service_desk.created",
    title: req.subject,
    message: `New Help Desk request: "${req.subject}"`,
    priority: input.priority,
    requestId: req.id,
    linkPath: `/service-desk?requestId=${req.id}`,
  });

  return { ...req, slaBreached: isSlaBreached(req.sla_due_at, req.status) };
}

export async function addServiceRequestCommentUseCase(
  context: RequestContext,
  input: { requestId: string; body: string; isInternal: boolean },
  repo: IServiceDeskRepository = serviceDeskRepository
) {
  const req = await repo.getRequestById(input.requestId, context.orgId);
  if (!req) {
    throw new NotFoundError("Service request not found.");
  }
  if (!canSeeInternalComment(context.role) && req.requester_id !== context.userId) {
    throw new ForbiddenError("You can only comment on your own service requests.");
  }
  if (input.isInternal && !canSeeInternalComment(context.role)) {
    throw new ForbiddenError("Only Agents (Admin/Manager) can post internal notes.");
  }
  const comment = await repo.addComment({
    orgId: context.orgId,
    requestId: req.id,
    authorId: context.userId,
    body: input.body.trim(),
    isInternal: input.isInternal,
  });

  if (!input.isInternal) {
    const snippet = input.body.trim().slice(0, 140);
    let mentionedIds: string[] = [];
    if (hasExplicitMention(input.body)) {
      const res = await notifyWorkspaceUsersUseCase({
        orgId: context.orgId,
        actorId: context.userId,
        mentionText: input.body,
        type: "service_desk.mentioned",
        title: req.subject,
        message: `Mentioned you on Help Desk request "${req.subject}"`,
        reason: snippet,
        requestId: req.id,
        linkPath: `/service-desk?requestId=${req.id}`,
      });
      mentionedIds = res.notifiedUserIds;
    }

    if (mentionedIds.length === 0) {
      const fromAgent = canSeeInternalComment(context.role);
      await notifyWorkspaceUsersUseCase({
        orgId: context.orgId,
        actorId: context.userId,
        recipientUserIds: fromAgent && req.requester_id ? [req.requester_id] : [],
        includeAdmins: !fromAgent,
        includeManagers: !fromAgent,
        type: "service_desk.replied",
        title: req.subject,
        message: `New reply on Help Desk request "${req.subject}"`,
        reason: snippet,
        requestId: req.id,
        linkPath: `/service-desk?requestId=${req.id}`,
      });
    }
  }

  return comment;
}

export async function listServiceRequestCommentsUseCase(
  context: RequestContext,
  requestId: string,
  repo: IServiceDeskRepository = serviceDeskRepository
) {
  const req = await repo.getRequestById(requestId, context.orgId);
  if (!req) {
    throw new NotFoundError("Service request not found.");
  }
  const isAgent = canSeeInternalComment(context.role);
  if (!isAgent && req.requester_id !== context.userId) {
    throw new ForbiddenError("You can only view your own service requests.");
  }
  return repo.listComments(req.id, context.orgId, isAgent);
}
