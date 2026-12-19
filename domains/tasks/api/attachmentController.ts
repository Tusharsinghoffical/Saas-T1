import { assertAllowedRole, requireAuth } from "@/shared/middleware/rbacGuard";
import {
  presignedUrlRequestSchema,
  createAttachmentSchema,
} from "@/lib/validators/attachment";
import { listAttachmentsUseCase } from "../usecases/listAttachments";
import { getPresignedUploadUrlUseCase } from "../usecases/getPresignedUploadUrl";
import { saveAttachmentUseCase } from "../usecases/saveAttachment";
import { attachmentRepository } from "../repository/attachmentRepository";
import { taskRepository } from "../repository/taskRepository";
import {
  ForbiddenError,
  ValidationError,
  NotFoundError,
} from "@/shared/errors/domainErrors";

export class AttachmentController {
  async listAttachments(taskId: string) {
    const auth = await requireAuth();
    assertAllowedRole(auth, ["admin", "manager", "employee"]);
    return await listAttachmentsUseCase(auth, taskId);
  }

  async handleAttachmentAction(taskId: string, body: any) {
    const auth = await requireAuth();
    assertAllowedRole(auth, ["admin", "manager", "employee"]);
    const action =
      body?.action || (body?.fileUrl ? "save_attachment" : "get_presigned_url");

    if (action === "get_presigned_url") {
      const { action: _action, ...payload } = body || {};
      const validation = presignedUrlRequestSchema.safeParse(payload);
      if (!validation.success) {
        throw new ValidationError(
          "Validation failed",
          validation.error.flatten().fieldErrors
        );
      }
      return await getPresignedUploadUrlUseCase(auth, taskId, validation.data);
    }

    if (
      action === "save_attachment" ||
      action === "add_link" ||
      action === "save_link"
    ) {
      const { action: _action, ...payload } = body || {};
      const validation = createAttachmentSchema.safeParse(payload);
      if (!validation.success) {
        throw new ValidationError(
          "Validation failed",
          validation.error.flatten().fieldErrors
        );
      }
      return await saveAttachmentUseCase(auth, taskId, validation.data);
    }

    if (action === "delete_attachment" && body?.attachmentId) {
      const task = await taskRepository.getTaskById(taskId, auth.orgId);
      if (!task) {
        throw new NotFoundError("Task not found in your organization.");
      }
      const existing = await attachmentRepository.listAttachments(taskId);
      const target = existing.find((a) => a.id === body.attachmentId);
      if (!target) {
        throw new NotFoundError("Attachment not found on this task.");
      }
      if (
        auth.role !== "admin" &&
        auth.role !== "manager" &&
        target.uploadedBy !== auth.userId
      ) {
        throw new ForbiddenError(
          "Only admins, managers, or the attachment uploader can delete this attachment."
        );
      }
      const success = await attachmentRepository.deleteAttachment?.(
        body.attachmentId,
        taskId
      );
      return { success };
    }

    throw new ValidationError("Invalid attachment action specified.");
  }
}

export const attachmentController = new AttachmentController();
