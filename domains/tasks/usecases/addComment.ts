import { RequestContext } from "@/shared/types/context";
import { Comment, CreateCommentDTO } from "../entities/Comment";
import {
  ICommentRepository,
  commentRepository,
} from "../repository/commentRepository";
import { ITaskRepository, taskRepository } from "../repository/taskRepository";
import { recordActivityLogUseCase } from "@/domains/activity";
import { hasExplicitMention, notifyWorkspaceUsersUseCase } from "@/domains/notifications";
import { NotFoundError } from "@/shared/errors/domainErrors";

export async function addCommentUseCase(
  context: RequestContext,
  taskId: string,
  data: CreateCommentDTO,
  repo: ICommentRepository = commentRepository,
  taskRepo: ITaskRepository = taskRepository
): Promise<Comment> {
  const task = await taskRepo.getTaskById(taskId, context.orgId);
  if (!task) {
    throw new NotFoundError("Task not found in your organization.");
  }

  const comment = await repo.addComment(taskId, context.userId, data);

  // Record Activity Log (non-blocking)
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "comment.created",
    entity: "task_comments",
    entityId: comment.id,
    diff: { task_id: taskId, body: data.content },
  }).catch(() => {});

  const snippet = data.content.trim().slice(0, 140);

  // If the comment tags specific user(s) via @mention, ONLY notify those tagged user(s)
  if (hasExplicitMention(data.content)) {
    const res = await notifyWorkspaceUsersUseCase({
      orgId: context.orgId,
      actorId: context.userId,
      mentionText: data.content,
      type: "task.mentioned",
      title: task.title,
      message: `Mentioned you in a comment on "${task.title}"`,
      reason: snippet,
      priority: task.priority || "medium",
      taskId,
      linkPath: `/dashboard?taskId=${taskId}`,
    });
    if (res.notifiedUserIds.length > 0) {
      return comment;
    }
  }

  // General comment (no specific @tag): broadcast task comment update to workspace members
  await notifyWorkspaceUsersUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    includeAllOrgMembers: true,
    type: "task.commented",
    title: task.title,
    message: `Commented on "${task.title}"`,
    reason: snippet,
    priority: task.priority || "medium",
    taskId,
    linkPath: `/dashboard?taskId=${taskId}`,
  });

  return comment;
}
