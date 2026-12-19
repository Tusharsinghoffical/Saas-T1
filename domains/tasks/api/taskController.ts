import { z } from "zod";
import { assertAllowedRole, requireAuth, requireRole } from "@/shared/middleware/rbacGuard";
import {
  bulkEditTasksSchema,
  createTaskSchema,
  employeeStatusUpdateSchema,
  reassignTaskSchema,
  taskFilterSchema,
  taskLinkSchema,
  updateTaskSchema,
  workLogSchema,
} from "@/lib/validators/task";
import { checkRateLimit } from "@/infrastructure/redis/redisClient";
import { RateLimitError, ValidationError } from "@/shared/errors/domainErrors";
import { listTasksUseCase } from "../usecases/listTasks";
import { createTaskUseCase } from "../usecases/createTask";
import { getTaskByIdUseCase } from "../usecases/getTaskById";
import { updateTaskUseCase } from "../usecases/updateTask";
import { deleteTaskUseCase } from "../usecases/deleteTask";
import { reassignTaskUseCase } from "../usecases/reassignTask";
import { getReassignmentHistoryUseCase } from "../usecases/getReassignmentHistory";
import {
  addTaskLinkUseCase,
  listTaskLinksUseCase,
  removeTaskLinkUseCase,
} from "../usecases/manageTaskLinks";
import {
  deleteWorkLogUseCase,
  listWorkLogsUseCase,
  logWorkTimeUseCase,
} from "../usecases/manageWorkLogs";
import {
  listWatchersUseCase,
  toggleWatchTaskUseCase,
} from "../usecases/manageWatchers";
import { bulkEditTasksUseCase } from "../usecases/bulkEditTasks";

const toggleWatchSchema = z
  .object({
    watch: z.boolean().default(true),
    userId: z.string().uuid().optional(),
  })
  .strict();

export class TaskController {
  async listTasks(searchParams: URLSearchParams) {
    const auth = await requireAuth();
    assertAllowedRole(auth, ["admin", "manager", "employee"]);

    const filterResult = taskFilterSchema.safeParse({
      status: searchParams.get("status") || undefined,
      priority: searchParams.get("priority") || undefined,
      assigneeId: searchParams.get("assigneeId") || undefined,
      teamId: searchParams.get("teamId") || undefined,
      projectId: searchParams.get("projectId") || undefined,
      sprintId: searchParams.get("sprintId") || undefined,
      issueType: searchParams.get("issueType") || undefined,
      parentTaskId: searchParams.get("parentTaskId") || undefined,
      search: searchParams.get("search") || undefined,
      limit: searchParams.get("limit") || undefined,
      offset: searchParams.get("offset") || undefined,
    });

    if (!filterResult.success) {
      throw new ValidationError(
        filterResult.error.issues[0]?.message ||
          "Invalid task filter parameters"
      );
    }

    return await listTasksUseCase(auth, filterResult.data);
  }

  async getTask(taskId: string) {
    const auth = await requireAuth();
    assertAllowedRole(auth, ["admin", "manager", "employee"]);
    return await getTaskByIdUseCase(auth, taskId);
  }

  async createTask(body: any) {
    const auth = await requireRole(["admin", "manager"]);

    const validation = createTaskSchema.safeParse(body);
    if (!validation.success) {
      throw new ValidationError(
        validation.error.issues[0]?.message || "Invalid task creation data"
      );
    }

    return await createTaskUseCase(auth, validation.data);
  }

  async updateTask(taskId: string, body: any) {
    const auth = await requireAuth();
    assertAllowedRole(auth, ["admin", "manager", "employee"]);

    const isManagerOrAdmin = auth.role === "admin" || auth.role === "manager";
    let validatedData: any;

    if (!isManagerOrAdmin) {
      const employeeValidation = employeeStatusUpdateSchema.safeParse(body);
      if (!employeeValidation.success) {
        throw new ValidationError(
          "Employees are only permitted to update task status (pending, in_progress, in_review, completed)."
        );
      }
      validatedData = employeeValidation.data;
    } else {
      const validation = updateTaskSchema.safeParse(body);
      if (!validation.success) {
        throw new ValidationError(
          validation.error.issues[0]?.message || "Invalid task update data"
        );
      }
      validatedData = validation.data;
    }

    return await updateTaskUseCase(auth, taskId, validatedData);
  }

  async reassignTask(taskId: string, body: unknown) {
    const auth = await requireRole(["admin", "manager"]);
    const parsed = reassignTaskSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid reassignment parameters."
      );
    }
    return await reassignTaskUseCase(auth, taskId, parsed.data);
  }

  async getReassignments(taskId: string) {
    const auth = await requireAuth();
    assertAllowedRole(auth, ["admin", "manager", "employee"]);
    return await getReassignmentHistoryUseCase(auth, taskId);
  }

  async deleteTask(taskId: string) {
    const auth = await requireRole(["admin", "manager"]);
    return await deleteTaskUseCase(auth, taskId);
  }

  async bulkEditTasks(body: unknown) {
    const auth = await requireRole(["admin", "manager"]);
    const rl = await checkRateLimit(`tasks:bulk:${auth.orgId}:${auth.userId}`, 20, 60);
    if (!rl.success) {
      throw new RateLimitError("Too many bulk operations. Please slow down.", rl.resetInSeconds);
    }
    const parsed = bulkEditTasksSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid bulk edit payload"
      );
    }
    return await bulkEditTasksUseCase(auth, parsed.data);
  }

  async listTaskLinks(taskId: string) {
    const auth = await requireRole(["admin", "manager", "employee"]);
    return await listTaskLinksUseCase(auth, taskId);
  }

  async addTaskLink(taskId: string, body: unknown) {
    const auth = await requireRole(["admin", "manager"]);
    const rl = await checkRateLimit(`tasks:links:${auth.orgId}:${auth.userId}`, 40, 60);
    if (!rl.success) {
      throw new RateLimitError("Too many link updates.", rl.resetInSeconds);
    }
    const parsed = taskLinkSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid task link payload"
      );
    }
    return await addTaskLinkUseCase(
      auth,
      taskId,
      parsed.data.targetTaskId,
      parsed.data.linkType
    );
  }

  async removeTaskLink(taskId: string, linkId: string) {
    const auth = await requireRole(["admin", "manager"]);
    await removeTaskLinkUseCase(auth, taskId, linkId);
    return { deleted: true };
  }

  async listWorkLogs(taskId: string) {
    const auth = await requireRole(["admin", "manager", "employee"]);
    return await listWorkLogsUseCase(auth, taskId);
  }

  async logWorkTime(taskId: string, body: unknown) {
    const auth = await requireRole(["admin", "manager", "employee"]);
    const rl = await checkRateLimit(`tasks:worklog:${auth.orgId}:${auth.userId}`, 40, 60);
    if (!rl.success) {
      throw new RateLimitError("Too many work log updates.", rl.resetInSeconds);
    }
    const parsed = workLogSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid work log payload"
      );
    }
    return await logWorkTimeUseCase(auth, taskId, parsed.data);
  }

  async deleteWorkLog(taskId: string, logId: string) {
    const auth = await requireRole(["admin", "manager"]);
    return await deleteWorkLogUseCase(auth, taskId, logId);
  }

  async listWatchers(taskId: string) {
    const auth = await requireRole(["admin", "manager", "employee"]);
    return await listWatchersUseCase(auth, taskId);
  }

  async toggleWatchTask(taskId: string, body: unknown) {
    const auth = await requireRole(["admin", "manager", "employee"]);
    const rl = await checkRateLimit(`tasks:watch:${auth.orgId}:${auth.userId}`, 40, 60);
    if (!rl.success) {
      throw new RateLimitError("Too many watcher updates.", rl.resetInSeconds);
    }
    const parsed = toggleWatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid watcher payload"
      );
    }
    await toggleWatchTaskUseCase(
      auth,
      taskId,
      parsed.data.watch,
      parsed.data.userId
    );
    return { watched: parsed.data.watch };
  }
}

export const taskController = new TaskController();
