import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  computeBurndownSeries,
  computeFlowMetrics,
  computeTeamVelocityDays,
  computeVelocitySeries,
  computeWorkloadUtilization,
  formatReportCsv,
  runCustomReportAggregation,
  ReportTaskRow,
} from "@/domains/reports/entities/AnalyticsMetrics";
import {
  getAgileReportsUseCase,
  saveCustomReportUseCase,
} from "@/domains/reports/usecases/reportUsecases";
import { ForbiddenError } from "@/shared/errors/domainErrors";

let mockReportsEnabled = true;

vi.mock("@/domains/featureFlags", () => ({
  assertOrgFeatureEnabledUseCase: vi.fn(async (_ctx: any, key: string) => {
    if (!mockReportsEnabled) {
      throw new ForbiddenError(`Feature flag '${key}' is disabled.`);
    }
  }),
  isOrgFeatureEnabledUseCase: vi.fn(async () => mockReportsEnabled),
}));

vi.mock("@/domains/activity", () => ({
  recordActivityLogUseCase: vi.fn(async () => {}),
}));

describe("Phase 3 Reporting & Analytics — Domain & Security Suites", () => {
  beforeEach(() => {
    mockReportsEnabled = true;
  });

  const now = new Date("2026-12-03T12:00:00.000Z");

  const sampleTasks: ReportTaskRow[] = [
    {
      id: "t1",
      title: "Build Burndown",
      status: "completed",
      priority: "high",
      issueType: "story",
      projectId: "p1",
      sprintId: "s1",
      teamId: "team-a",
      storyPoints: 5,
      timeSpentMinutes: 180,
      createdAt: "2026-12-01T12:00:00.000Z",
      updatedAt: "2026-12-03T12:00:00.000Z",
      completedAt: "2026-12-02T12:00:00.000Z",
      dueDate: "2026-12-04T12:00:00.000Z",
      assigneeIds: ["u1"],
    },
    {
      id: "t2",
      title: "Fix Formula CSV Injection",
      status: "in_progress",
      priority: "urgent",
      issueType: "bug",
      projectId: "p1",
      sprintId: "s1",
      teamId: "team-a",
      storyPoints: 3,
      timeSpentMinutes: 60,
      createdAt: "2026-11-20T12:00:00.000Z",
      updatedAt: "2026-11-22T12:00:00.000Z",
      completedAt: null,
      dueDate: null,
      assigneeIds: ["u1", "u2"],
    },
  ];

  it("computeTeamVelocityDays uses completedAt rather than later updatedAt edits", () => {
    // t1 created Dec 1, completed Dec 2 (1 day), edited Dec 3 (updatedAt) -> must be 1.0 day, not 2.0
    expect(computeTeamVelocityDays(sampleTasks)).toBe(1);
  });

  it("computes burndown, velocity, flow metrics, and workload utilization", () => {
    const sprint = {
      id: "s1",
      name: "Sprint 1",
      state: "active",
      startDate: "2026-12-01T00:00:00.000Z",
      endDate: "2026-12-03T00:00:00.000Z",
      capacityPoints: 10,
    };

    const burndown = computeBurndownSeries(sprint, sampleTasks);
    expect(burndown.length).toBeGreaterThanOrEqual(2);
    expect(burndown[burndown.length - 1].actualRemaining).toBe(3);

    const velocity = computeVelocitySeries([sprint], sampleTasks);
    expect(velocity[0]).toEqual({
      sprintName: "Sprint 1",
      committedPoints: 8,
      completedPoints: 5,
    });

    const flow = computeFlowMetrics(
      sampleTasks,
      [
        {
          taskId: "t1",
          fromStatus: "pending",
          toStatus: "in_progress",
          changedAt: "2026-12-01T18:00:00.000Z",
        },
        {
          taskId: "t1",
          fromStatus: "completed",
          toStatus: "in_review",
          changedAt: "2026-12-02T00:00:00.000Z",
        },
      ],
      now
    );
    expect(flow.avgLeadTimeHours).toBe(24);
    expect(flow.avgCycleTimeHours).toBe(18);
    expect(flow.reopenCount).toBe(1);
    expect(flow.wipCount).toBe(1);
    expect(flow.agingWipCount).toBe(1);

    const workload = computeWorkloadUtilization(
      sampleTasks,
      new Map([
        ["u1", "Alice"],
        ["u2", "Bob"],
      ])
    );
    expect(workload.find((w) => w.userId === "u1")).toEqual({
      userId: "u1",
      name: "Alice",
      activeCount: 1,
      completedCount: 1,
      activePoints: 3,
    });
  });

  it("aggregates custom reports and escapes CSV formula injection", () => {
    const rows = runCustomReportAggregation(
      [
        ...sampleTasks,
        {
          ...sampleTasks[0],
          id: "t3",
          status: "=cmd|' /C calc'!A0",
          storyPoints: 2,
        },
      ],
      { groupBy: "status", metric: "storyPoints" }
    );
    const csv = formatReportCsv(rows, "storyPoints");
    expect(csv).toContain("\"'=cmd|' /C calc'!A0\",2");
  });

  it("denies guests and blocks employees from sharing analytics reports", async () => {
    const mockRepo: any = {};
    await expect(
      getAgileReportsUseCase(
        { userId: "g1", orgId: "org-1", role: "guest", email: "g@x.com" },
        {},
        mockRepo
      )
    ).rejects.toThrow(ForbiddenError);

    await expect(
      saveCustomReportUseCase(
        { userId: "e1", orgId: "org-1", role: "employee", email: "e@x.com" },
        {
          name: "Shared attempt",
          config: { groupBy: "status", metric: "count" },
          isShared: true,
        },
        mockRepo
      )
    ).rejects.toThrow(ForbiddenError);
  });
});
