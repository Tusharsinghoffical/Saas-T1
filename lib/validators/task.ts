import { z } from "zod";

export const taskPriorityEnum = z.enum(["low", "medium", "high", "urgent"]);
export const taskStatusEnum = z.enum([
  "pending",
  "in_progress",
  "in_review",
  "completed",
]);
export const issueTypeEnum = z.enum(["epic", "story", "task", "bug", "subtask"]);
export const taskLinkTypeEnum = z.enum(["blocks", "relates_to", "duplicates"]);

export const createTaskSchema = z
  .object({
    title: z.string().min(1, "Title is required").max(200),
    description: z.string().optional().nullable(),
    priority: taskPriorityEnum.optional().default("medium"),
    status: taskStatusEnum.optional().default("pending"),
    dueDate: z.string().optional().nullable(),
    startDate: z.string().optional().nullable(),
    teamId: z.string().optional().nullable(),
    assigneeIds: z.array(z.string()).optional().default([]),
    dependencyTaskIds: z.array(z.string()).optional().default([]),
    projectId: z.string().uuid().optional().nullable(),
    sprintId: z.string().uuid().optional().nullable(),
    parentTaskId: z.string().uuid().optional().nullable(),
    issueType: issueTypeEnum.optional(),
    workflowStatusId: z.string().uuid().optional().nullable(),
    storyPoints: z.number().min(0).max(1000).optional().nullable(),
    originalEstimateMinutes: z.number().int().min(0).max(1000000).optional().nullable(),
    remainingEstimateMinutes: z.number().int().min(0).max(1000000).optional().nullable(),
    componentId: z.string().uuid().optional().nullable(),
    releaseId: z.string().uuid().optional().nullable(),
    templateId: z.string().uuid().optional().nullable(),
    labelIds: z.array(z.string().uuid()).max(25).optional(),
  })
  .strict();

export const updateTaskSchema = z
  .object({
    title: z.string().min(1).max(200).optional(),
    description: z.string().optional().nullable(),
    priority: taskPriorityEnum.optional(),
    status: taskStatusEnum.optional(),
    dueDate: z.string().optional().nullable(),
    startDate: z.string().optional().nullable(),
    teamId: z.string().optional().nullable(),
    assigneeIds: z.array(z.string()).optional(),
    dependencyTaskIds: z.array(z.string()).optional(),
    projectId: z.string().uuid().optional().nullable(),
    sprintId: z.string().uuid().optional().nullable(),
    parentTaskId: z.string().uuid().optional().nullable(),
    issueType: issueTypeEnum.optional(),
    workflowStatusId: z.string().uuid().optional().nullable(),
    storyPoints: z.number().min(0).max(1000).optional().nullable(),
    originalEstimateMinutes: z.number().int().min(0).max(1000000).optional().nullable(),
    remainingEstimateMinutes: z.number().int().min(0).max(1000000).optional().nullable(),
    backlogRank: z.number().optional(),
    componentId: z.string().uuid().optional().nullable(),
    releaseId: z.string().uuid().optional().nullable(),
    labelIds: z.array(z.string().uuid()).max(25).optional(),
  })
  .strict();

export const employeeStatusUpdateSchema = z
  .object({
    status: taskStatusEnum,
    workflowStatusId: z.string().uuid().optional().nullable(),
  })
  .strict();

export const taskFilterSchema = z
  .object({
    status: taskStatusEnum.optional(),
    priority: taskPriorityEnum.optional(),
    assigneeId: z
      .string()
      .optional()
      .transform((val) => (val === "all" || !val ? undefined : val)),
    teamId: z
      .string()
      .optional()
      .transform((val) => (val === "all" || !val ? undefined : val)),
    projectId: z
      .string()
      .optional()
      .transform((val) => (val === "all" || !val ? undefined : val)),
    sprintId: z
      .string()
      .optional()
      .transform((val) => (val === "all" || !val ? undefined : val)),
    issueType: issueTypeEnum.optional(),
    parentTaskId: z.string().uuid().optional(),
    search: z.string().optional(),
    limit: z.coerce.number().min(1).max(1000).default(50),
    offset: z.coerce.number().min(0).default(0),
  })
  .strict();

export const reassignTaskSchema = z
  .object({
    assigneeId: z.string().nullable().optional(),
    teamId: z.string().nullable().optional(),
    reason: z
      .string()
      .max(500, "Reason must not exceed 500 characters")
      .optional()
      .nullable(),
  })
  .strict();

export const bulkEditTasksSchema = z
  .object({
    taskIds: z.array(z.string().uuid()).min(1).max(100),
    action: z.enum(["update", "delete"]),
    updates: z
      .object({
        status: taskStatusEnum.optional(),
        priority: taskPriorityEnum.optional(),
        sprintId: z.string().uuid().nullable().optional(),
        assigneeIds: z.array(z.string().uuid()).optional(),
        labelIds: z.array(z.string().uuid()).max(25).optional(),
        componentId: z.string().uuid().nullable().optional(),
        releaseId: z.string().uuid().nullable().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const taskLinkSchema = z
  .object({
    targetTaskId: z.string().uuid(),
    linkType: taskLinkTypeEnum,
  })
  .strict();

export const workLogSchema = z
  .object({
    minutesSpent: z.number().int().min(1).max(1440 * 30),
    note: z.string().max(1000).nullable().optional(),
    loggedAt: z.string().optional(),
  })
  .strict();

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type ReassignTaskInput = z.infer<typeof reassignTaskSchema>;
export type EmployeeStatusUpdateInput = z.infer<
  typeof employeeStatusUpdateSchema
>;
export type TaskFilterInput = z.infer<typeof taskFilterSchema>;
export type BulkEditTasksInput = z.infer<typeof bulkEditTasksSchema>;
export type TaskLinkInput = z.infer<typeof taskLinkSchema>;
export type WorkLogInput = z.infer<typeof workLogSchema>;
