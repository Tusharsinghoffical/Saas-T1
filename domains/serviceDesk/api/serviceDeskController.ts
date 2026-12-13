import { z } from "zod";
import { requireRole } from "@/shared/middleware/rbacGuard";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { checkRateLimit } from "@/infrastructure/redis/redisClient";
import { ForbiddenError, RateLimitError, ValidationError } from "@/shared/errors/domainErrors";
import { notifyWorkspaceUsersUseCase } from "@/domains/notifications";
import { canSeeInternalComment, isSlaBreached } from "../entities/SlaPolicy";
import { serviceDeskRepository } from "../repository/serviceDeskRepository";
import {
  addServiceRequestCommentUseCase,
  createServiceQueueUseCase,
  listServiceRequestCommentsUseCase,
  submitServiceRequestUseCase,
} from "../usecases/serviceDeskUsecases";

const CreateQueueSchema = z
  .object({
    name: z.string().min(2).max(100),
    slaPolicyJson: z
      .object({
        urgentMinutes: z.number().int().min(15).max(10080),
        highMinutes: z.number().int().min(15).max(10080),
        mediumMinutes: z.number().int().min(15).max(10080),
        lowMinutes: z.number().int().min(15).max(20160),
      })
      .strict()
      .optional(),
    cannedResponsesJson: z
      .array(
        z.object({
          title: z.string().min(1).max(80),
          body: z.string().min(1).max(2000),
        })
      )
      .max(25)
      .optional(),
  })
  .strict();

const SubmitRequestSchema = z
  .object({
    queueId: z.string().uuid(),
    subject: z.string().min(3).max(200),
    description: z.string().max(5000).default(""),
    priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
  })
  .strict();

const UpdateStatusSchema = z
  .object({
    requestId: z.string().uuid(),
    status: z.enum(["open", "in_progress", "resolved", "closed"]),
  })
  .strict();

const CommentSchema = z
  .object({
    requestId: z.string().uuid(),
    body: z.string().min(1).max(4000),
    isInternal: z.boolean().default(false),
  })
  .strict();

export const serviceDeskController = {
  async listQueues() {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "service_desk");
    const existing = await serviceDeskRepository.listQueues(context.orgId);
    if (existing.length > 0) return existing;
    if (context.role === "admin" || context.role === "manager") {
      try {
        const created = await serviceDeskRepository.createQueue({
          orgId: context.orgId,
          name: "General Support",
          slaPolicyJson: {
            urgentMinutes: 60,
            highMinutes: 240,
            mediumMinutes: 480,
            lowMinutes: 1440,
          },
          cannedResponsesJson: [
            {
              title: "We are looking into this",
              body: "Thanks for reaching out! We received your request and are working on it now.",
            },
            {
              title: "Need a bit more detail",
              body: "Could you share a screenshot or exact steps so we can fix this faster?",
            },
            {
              title: "Resolved",
              body: "This issue has been fixed. Please let us know if you need anything else!",
            },
          ],
          createdBy: context.userId,
        });
        return [created];
      } catch {
        return existing;
      }
    }
    return existing;
  },

  async createQueue(body: unknown) {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "service_desk");
    const parsed = CreateQueueSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid queue.");
    return createServiceQueueUseCase(context, parsed.data);
  },

  async listRequests() {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "service_desk");
    const isAgent = canSeeInternalComment(context.role);
    const rows = await serviceDeskRepository.listRequests(
      context.orgId,
      isAgent ? undefined : context.userId
    );
    return rows.map((r) => ({
      ...r,
      slaBreached: isSlaBreached(r.sla_due_at, r.status),
    }));
  },

  async submitRequest(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "service_desk");
    const rl = await checkRateLimit(`sd:req:${context.userId}`, 20, 60);
    if (!rl.success) throw new RateLimitError(`Rate limit exceeded. Retry in ${rl.resetInSeconds}s.`);
    const parsed = SubmitRequestSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid request.");
    return submitServiceRequestUseCase(context, parsed.data);
  },

  async updateRequestStatus(body: unknown) {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "service_desk");
    const parsed = UpdateStatusSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid status.");
    const existing = await serviceDeskRepository.getRequestById(parsed.data.requestId, context.orgId);
    if (!existing) throw new ForbiddenError("Service request not found in your organization.");
    const updated = await serviceDeskRepository.updateRequestStatus(
      parsed.data.requestId,
      context.orgId,
      parsed.data.status
    );
    if (existing.requester_id) {
      await notifyWorkspaceUsersUseCase({
        orgId: context.orgId,
        actorId: context.userId,
        recipientUserIds: [existing.requester_id],
        type: "service_desk.updated",
        title: existing.subject,
        message: `Help Desk status changed to "${parsed.data.status.replace("_", " ")}"`,
        requestId: existing.id,
        linkPath: `/service-desk?requestId=${existing.id}`,
      });
    }
    return updated;
  },

  async listComments(requestId: string) {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "service_desk");
    if (!requestId) throw new ValidationError("requestId is required.");
    return listServiceRequestCommentsUseCase(context, requestId);
  },

  async addComment(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "service_desk");
    const parsed = CommentSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid comment.");
    return addServiceRequestCommentUseCase(context, parsed.data);
  },

  async deleteRequest(requestId: string) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "service_desk");
    const uuidCheck = z.string().uuid().safeParse(requestId);
    if (!uuidCheck.success) throw new ValidationError("Invalid requestId.");
    const existing = await serviceDeskRepository.getRequestById(uuidCheck.data, context.orgId);
    if (!existing) throw new ForbiddenError("Service request not found in your organization.");
    if (existing.requester_id !== context.userId && context.role !== "admin") {
      throw new ForbiddenError("You can only delete requests you submitted. Admins have master delete.");
    }
    await serviceDeskRepository.softDeleteRequest(existing.id, context.orgId);
    return { deleted: true };
  },

  async deleteQueue(queueId: string) {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "service_desk");
    const uuidCheck = z.string().uuid().safeParse(queueId);
    if (!uuidCheck.success) throw new ValidationError("Invalid queueId.");
    await serviceDeskRepository.softDeleteQueue(uuidCheck.data, context.orgId);
    return { deleted: true };
  },
};
