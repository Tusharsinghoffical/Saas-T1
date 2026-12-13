import { RequestContext } from "@/shared/types/context";
import { Comment, CreateCommentDTO } from "../entities/Comment";
import {
  ICommentRepository,
  commentRepository,
} from "../repository/commentRepository";
import { ITaskRepository, taskRepository } from "../repository/taskRepository";
import { recordActivityLogUseCase } from "@/domains/activity";
import { notifyWorkspaceUsersUseCase } from "@/domains/notifications";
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

  const stakeHolders = new Set<string>(task.assigneeIds || []);
  if (task.createdBy) stakeHolders.add(task.createdBy);
  const snippet = data.content.trim().slice(0, 140);

  // Notify @mentioned teammates specifically + notify non-mentioned Admins & task assignees
  let mentionedUserIds: string[] = [];
  const hasMention = /@[a-zA-Z0-9._-]{2,}/.test(data.content);
  if (hasMention) {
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
    mentionedUserIds = res.notifiedUserIds;
  }

  await notifyWorkspaceUsersUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    recipientUserIds: Array.from(stakeHolders),
    excludeUserIds: mentionedUserIds,
    includeAdmins: true,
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
