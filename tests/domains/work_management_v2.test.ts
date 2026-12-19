import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  evaluateSafeFormula,
  validateFormulaSyntax,
  validateCustomFieldValue,
} from "@/domains/projects/entities/CustomField";
import { validateWorkflowTransition } from "@/domains/projects/entities/Workflow";
import {
  computeNextRunAt,
  parseCsvImport,
  parseJiraJsonImport,
  parseTrelloJsonImport,
} from "@/domains/projects/entities/ProjectMetadata";
import {
  validateSprintTransition,
  computeSprintCarryOver,
  computeBacklogRankBetween,
} from "@/domains/sprints/entities/Sprint";
import {
  validateIssueHierarchy,
  validateNoBlockingCycle,
  computeParentProgressRollup,
  computeTimeRollup,
} from "@/domains/tasks/entities/Task";
import { bulkEditTasksUseCase } from "@/domains/tasks/usecases/bulkEditTasks";
import { addTaskLinkUseCase } from "@/domains/tasks/usecases/manageTaskLinks";
import { ForbiddenError, NotFoundError, ValidationError } from "@/shared/errors/domainErrors";

let mockWorkManagementEnabled = true;

vi.mock("@/domains/featureFlags", () => ({
  assertOrgFeatureEnabledUseCase: vi.fn(async (_ctx: any, key: string) => {
    if (!mockWorkManagementEnabled) {
      throw new ForbiddenError(`Feature flag '${key}' is disabled for organization.`);
    }
  }),
  isOrgFeatureEnabledUseCase: vi.fn(async () => mockWorkManagementEnabled),
}));

vi.mock("@/domains/activity", () => ({
  recordActivityLogUseCase: vi.fn(async () => {}),
}));

vi.mock("@/infrastructure/redis/redisClient", async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    invalidateOrgDashboardCache: vi.fn(async () => {}),
    redisDel: vi.fn(async () => {}),
  };
});

describe("Phase 1 Work Management V2 — Domain & Security Suites", () => {
  beforeEach(() => {
    mockWorkManagementEnabled = true;
  });

  describe("Safe Formula Engine (Zero eval / Zero Injection)", () => {
    it("evaluates arithmetic expressions safely with precedence & parentheses", () => {
      const syntax = validateFormulaSyntax("(story_points * 8) - (time_spent_minutes / 60)");
      expect(syntax.valid).toBe(true);
      expect(syntax.referencedFields).toEqual(["story_points", "time_spent_minutes"]);

      const result = evaluateSafeFormula("(story_points * 8) - (time_spent_minutes / 60)", {
        story_points: 5,
        time_spent_minutes: 120,
      });
      expect(result).toBe(38);
    });

    it("returns null on division by zero without throwing", () => {
      expect(evaluateSafeFormula("cost / units", { cost: 100, units: 0 })).toBeNull();
    });

    it("rejects arbitrary JS injection, function calls, property lookups, and unknown tokens", () => {
      const payloads = [
        "process.exit(1)",
        "constructor.constructor('return process')()",
        "require('fs').readFileSync('/etc/passwd')",
        "Math.max(1, 2)",
        "a; b",
        "1 + [2]",
      ];
      for (const expr of payloads) {
        const res = validateFormulaSyntax(expr);
        expect(res.valid).toBe(false);
        expect(evaluateSafeFormula(expr, {})).toBeNull();
      }
    });

    it("validates custom field values including currency, dropdown, multi_select, url", () => {
      const def = {
        id: "cf-1",
        orgId: "org-1",
        projectId: "proj-1",
        name: "Budget",
        fieldKey: "budget",
        fieldType: "currency" as const,
        options: [],
        isRequired: true,
        position: 0,
      };
      expect(validateCustomFieldValue(def, 2500).valid).toBe(true);
      expect(validateCustomFieldValue(def, "not-a-number").valid).toBe(false);
      expect(validateCustomFieldValue(def, null).valid).toBe(false);
    });
  });

  describe("Issue Hierarchy, Progress & Time Rollups", () => {
    it("enforces Epic -> Story/Task/Bug -> Subtask hierarchy", () => {
      expect(validateIssueHierarchy("epic", null).valid).toBe(true);
      expect(validateIssueHierarchy("epic", "epic").valid).toBe(false);
      expect(validateIssueHierarchy("story", "epic").valid).toBe(true);
      expect(validateIssueHierarchy("task", "story").valid).toBe(false);
      expect(validateIssueHierarchy("subtask", "story").valid).toBe(true);
      expect(validateIssueHierarchy("subtask", null).valid).toBe(false);
      expect(validateIssueHierarchy("subtask", "subtask").valid).toBe(false);
    });

    it("computes parent completion & story point rollup accurately", () => {
      const rollup = computeParentProgressRollup([
        { status: "completed", storyPoints: 3 },
        { status: "in_progress", storyPoints: 5 },
        { status: "completed", storyPoints: 2 },
      ]);
      expect(rollup).toEqual({
        totalCount: 3,
        completedCount: 2,
        percentComplete: 67,
        totalStoryPoints: 10,
        completedStoryPoints: 5,
      });
    });

    it("computes parent + child time tracking rollups", () => {
      const time = computeTimeRollup(
        { timeSpentMinutes: 60, originalEstimateMinutes: 120, remainingEstimateMinutes: 60 },
        [
          { timeSpentMinutes: 45, originalEstimateMinutes: 60, remainingEstimateMinutes: 15 },
          { timeSpentMinutes: 30, originalEstimateMinutes: 60, remainingEstimateMinutes: 30 },
        ]
      );
      expect(time).toEqual({
        ownSpentMinutes: 60,
        childSpentMinutes: 75,
        totalSpentMinutes: 135,
        totalOriginalEstimateMinutes: 240,
        totalRemainingEstimateMinutes: 105,
      });
    });
  });

  describe("DFS Blocking Cycle Detection", () => {
    it("allows acyclic DAG edges and rejects self-loops and multi-hop cycles", () => {
      const edges = [
        { blockerId: "T1", blockedId: "T2" },
        { blockerId: "T2", blockedId: "T3" },
        { blockerId: "T3", blockedId: "T4" },
      ];
      expect(validateNoBlockingCycle("T1", "T4", edges).valid).toBe(true);
      expect(validateNoBlockingCycle("T1", "T1", edges).valid).toBe(false);

      const cycle = validateNoBlockingCycle("T4", "T1", edges);
      expect(cycle.valid).toBe(false);
      expect(cycle.cyclePath).toEqual(["T4", "T1", "T2", "T3", "T4"]);
    });

    it("rejects cyclic blocking edge inside addTaskLinkUseCase", async () => {
      const mockRepo: any = {
        getTaskById: vi.fn(async (id: string) => ({ id, orgId: "org-1", title: id })),
      };
      const mockWmRepo: any = {
        listOrgBlockingEdges: vi.fn(async () => [{ blockerId: "t2", blockedId: "t1" }]),
        createTaskLink: vi.fn(),
      };
      await expect(
        addTaskLinkUseCase(
          { userId: "u1", orgId: "org-1", role: "admin", email: "a@x.com" },
          "t1",
          "t2",
          "blocks",
          mockRepo,
          mockWmRepo
        )
      ).rejects.toThrow(ValidationError);
      expect(mockWmRepo.createTaskLink).not.toHaveBeenCalled();
    });
  });

  describe("Custom Workflows, Sprints & Backlog Ranking", () => {
    const transitions = [
      {
        id: "tr-1",
        orgId: "org-1",
        workflowId: "wf-1",
        fromStatusId: "s-todo",
        toStatusId: "s-prog",
        name: "Start Work",
        requiredFields: [],
        allowedRoles: ["admin", "manager", "employee"],
      },
      {
        id: "tr-2",
        orgId: "org-1",
        workflowId: "wf-1",
        fromStatusId: "s-prog",
        toStatusId: "s-done",
        name: "Approve & Close",
        requiredFields: ["storyPoints"],
        allowedRoles: ["admin", "manager"],
      },
    ];

    it("blocks unauthorized role and missing required fields during transition", () => {
      const byEmployee = validateWorkflowTransition({
        fromStatusId: "s-prog",
        toStatusId: "s-done",
        actorRole: "employee",
        transitions,
        taskFields: { storyPoints: 3 },
      });
      expect(byEmployee.allowed).toBe(false);

      const missingPoints = validateWorkflowTransition({
        fromStatusId: "s-prog",
        toStatusId: "s-done",
        actorRole: "manager",
        transitions,
        taskFields: { storyPoints: null },
      });
      expect(missingPoints.allowed).toBe(false);

      const validDone = validateWorkflowTransition({
        fromStatusId: "s-prog",
        toStatusId: "s-done",
        actorRole: "manager",
        transitions,
        taskFields: { storyPoints: 5 },
      });
      expect(validDone.allowed).toBe(true);
    });

    it("handles sprint transitions, carry-over calculation, and fractional backlog rank", () => {
      expect(validateSprintTransition("planned", "active").allowed).toBe(true);
      expect(validateSprintTransition("planned", "completed").allowed).toBe(false);
      expect(validateSprintTransition("active", "completed").allowed).toBe(true);

      const carry = computeSprintCarryOver([
        { id: "1", status: "completed", storyPoints: 5 },
        { id: "2", status: "in_progress", storyPoints: 3 },
        { id: "3", status: "pending", storyPoints: 2 },
      ]);
      expect(carry).toEqual({
        completedIds: ["1"],
        unfinishedIds: ["2", "3"],
        completedPoints: 5,
        unfinishedPoints: 5,
      });

      expect(computeBacklogRankBetween(100, 200)).toBe(150);
      expect(computeBacklogRankBetween(null, 100)).toBe(0);
      expect(computeBacklogRankBetween(500, null)).toBe(600);
    });
  });

  describe("Importers & Recurring Schedule", () => {
    it("parses CSV, Jira JSON, and Trello JSON dry-run previews", () => {
      const csv = parseCsvImport(
        'title,description,priority,status,issueType,storyPoints\n"Fix, Bug",Details,highest,Done,bug,5'
      );
      expect(csv.acceptedCount).toBe(1);
      expect(csv.items[0].priority).toBe("urgent");
      expect(csv.items[0].status).toBe("completed");
      expect(csv.items[0].issueType).toBe("bug");

      const jira = parseJiraJsonImport({
        issues: [
          {
            key: "OPS-9",
            fields: {
              summary: "Rotate DB secrets",
              priority: { name: "High" },
              status: { name: "In Progress" },
              issuetype: { name: "Story" },
            },
          },
        ],
      });
      expect(jira.acceptedCount).toBe(1);
      expect(jira.items[0].issueType).toBe("story");

      const trello = parseTrelloJsonImport({
        lists: [{ id: "l1", name: "In Review" }],
        cards: [{ name: "Audit OAuth flow", idList: "l1", desc: "Check state param" }],
      });
      expect(trello.acceptedCount).toBe(1);
      expect(trello.items[0].status).toBe("in_review");
    });

    it("computes next run dates and rejects invalid cron", () => {
      const now = new Date("2026-06-01T10:00:00.000Z");
      expect(computeNextRunAt("daily", now)).toBe("2026-06-02T10:00:00.000Z");
      expect(() => computeNextRunAt("cron", now, "bad cron")).toThrow();
    });
  });

  describe("Bulk Edit Security & Manager Team-Scope Anti-IDOR", () => {
    const taskIdA = "11111111-1111-4111-a111-111111111111";
    const taskIdOtherTeam = "22222222-2222-4222-b222-222222222222";

    it("blocks Employee and blocks Feature-Flag-OFF orgs fail-closed", async () => {
      const mockWm: any = {};
      await expect(
        bulkEditTasksUseCase(
          { userId: "emp-1", orgId: "org-1", role: "employee", email: "e@x.com" },
          { taskIds: [taskIdA], action: "delete" },
          mockWm
        )
      ).rejects.toThrow(ForbiddenError);

      mockWorkManagementEnabled = false;
      await expect(
        bulkEditTasksUseCase(
          { userId: "adm-1", orgId: "org-1", role: "admin", email: "a@x.com" },
          { taskIds: [taskIdA], action: "delete" },
          mockWm
        )
      ).rejects.toThrow(ForbiddenError);
    });

    it("rejects cross-tenant task IDs and blocks Manager mutating outside-team tasks", async () => {
      const mockWm: any = {
        getTaskManagerScopeInfo: vi.fn(async (ids: string[]) =>
          ids.includes(taskIdOtherTeam)
            ? [
                { id: taskIdA, teamId: "team-1", projectId: null, status: "pending" },
                { id: taskIdOtherTeam, teamId: "team-other", projectId: null, status: "pending" },
              ]
            : [{ id: taskIdA, teamId: "team-1", projectId: null, status: "pending" }]
        ),
        getTeamManagerMap: vi.fn(
          async () =>
            new Map<string, string | null>([
              ["team-1", "mgr-1"],
              ["team-other", "mgr-2"],
            ])
        ),
        getProjectLeadMap: vi.fn(async () => new Map()),
        bulkUpdateTasks: vi.fn(),
        bulkSoftDeleteTasks: vi.fn(),
      };

      // Cross-tenant missing ID (returns 0 rows for one ID)
      mockWm.getTaskManagerScopeInfo.mockResolvedValueOnce([]);
      await expect(
        bulkEditTasksUseCase(
          { userId: "adm-1", orgId: "org-1", role: "admin", email: "a@x.com" },
          { taskIds: [taskIdA], action: "delete" },
          mockWm
        )
      ).rejects.toThrow(NotFoundError);

      // Manager attempting bulk update across own team + other team => ForbiddenError
      await expect(
        bulkEditTasksUseCase(
          { userId: "mgr-1", orgId: "org-1", role: "manager", email: "m@x.com" },
          {
            taskIds: [taskIdA, taskIdOtherTeam],
            action: "update",
            updates: { priority: "urgent" },
          },
          mockWm
        )
      ).rejects.toThrow(ForbiddenError);
      expect(mockWm.bulkUpdateTasks).not.toHaveBeenCalled();

      // Manager editing only their own team's task => Allowed
      const ok = await bulkEditTasksUseCase(
        { userId: "mgr-1", orgId: "org-1", role: "manager", email: "m@x.com" },
        {
          taskIds: [taskIdA],
          action: "update",
          updates: { priority: "high" },
        },
        mockWm
      );
      expect(ok.affectedCount).toBe(1);
      expect(mockWm.bulkUpdateTasks).toHaveBeenCalledTimes(1);
    });
  });
});
