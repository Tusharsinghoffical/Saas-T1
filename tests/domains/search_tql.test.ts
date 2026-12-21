import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  parseTql,
  evaluateTqlMatch,
  resolveRelativeDate,
  TqlMatchableTask,
} from "@/domains/search/entities/TqlParser";
import {
  executeGlobalSearchUseCase,
  saveFilterUseCase,
  createFilterSubscriptionUseCase,
} from "@/domains/search/usecases/searchUsecases";
import { ForbiddenError, ValidationError } from "@/shared/errors/domainErrors";

let mockSearchEnabled = true;

vi.mock("@/domains/featureFlags", () => ({
  assertOrgFeatureEnabledUseCase: vi.fn(async (_ctx: any, key: string) => {
    if (!mockSearchEnabled) {
      throw new ForbiddenError(`Feature flag '${key}' is disabled.`);
    }
  }),
  isOrgFeatureEnabledUseCase: vi.fn(async () => mockSearchEnabled),
}));

vi.mock("@/domains/activity", () => ({
  recordActivityLogUseCase: vi.fn(async () => {}),
}));

describe("Phase 2 Search & TQL — Domain & Security Suites", () => {
  beforeEach(() => {
    mockSearchEnabled = true;
  });

  const sampleTasks: TqlMatchableTask[] = [
    {
      id: "t1",
      title: "Fix OAuth callback state mismatch",
      description: "Verify CSRF state token",
      status: "in_progress",
      priority: "urgent",
      issueType: "bug",
      issueKey: "SEC-12",
      projectKey: "SEC",
      assigneeIds: ["user-1"],
      labelNames: ["security", "auth"],
      storyPoints: 5,
      dueDate: "2026-12-05T00:00:00.000Z",
      createdAt: "2026-12-01T00:00:00.000Z",
    },
    {
      id: "t2",
      title: "Update onboarding checklist",
      description: "Docs update",
      status: "completed",
      priority: "low",
      issueType: "task",
      issueKey: "OPS-3",
      projectKey: "OPS",
      assigneeIds: ["user-2"],
      labelNames: ["docs"],
      storyPoints: 1,
      dueDate: "2026-12-20T00:00:00.000Z",
      createdAt: "2026-12-01T00:00:00.000Z",
    },
  ];

  describe("TQL Parser & Evaluator", () => {
    it("parses and evaluates boolean AND / OR / NOT / IN / me() / relative date queries", () => {
      const now = new Date("2026-12-03T12:00:00.000Z");
      const ast = parseTql(
        '(priority in (high, urgent) AND assignee = me()) AND NOT status = completed AND due <= +7d AND text ~ "oauth"'
      );

      expect(evaluateTqlMatch(ast, sampleTasks[0], "user-1", now)).toBe(true);
      expect(evaluateTqlMatch(ast, sampleTasks[0], "user-2", now)).toBe(false);
      expect(evaluateTqlMatch(ast, sampleTasks[1], "user-1", now)).toBe(false);
    });

    it("supports numeric story point comparisons and relative date resolution", () => {
      const ast = parseTql("points >= 3 AND project = SEC");
      expect(evaluateTqlMatch(ast, sampleTasks[0], "user-1")).toBe(true);
      expect(evaluateTqlMatch(ast, sampleTasks[1], "user-1")).toBe(false);

      const now = new Date("2026-12-03T00:00:00.000Z");
      expect(resolveRelativeDate("+7d", now)).toBe(
        new Date("2026-12-10T00:00:00.000Z").getTime()
      );
    });

    it("rejects SQL injection attempts, unknown fields, unterminated strings, and excessive depth", () => {
      const invalidQueries = [
        "1=1; DROP TABLE tasks;--",
        "unknown_field = foo",
        'text ~ "unterminated',
        "status = pending extra",
        "((((((((((((status = pending))))))))))))",
      ];
      for (const q of invalidQueries) {
        expect(() => parseTql(q)).toThrow();
      }
    });
  });

  describe("Search Usecases RBAC & Anti-IDOR", () => {
    it("denies guests from global search and blocks employees from sharing org-wide filters", async () => {
      const mockRepo: any = {
        listSavedFilters: vi.fn(async () => []),
        saveFilter: vi.fn(),
      };

      await expect(
        executeGlobalSearchUseCase(
          { userId: "g1", orgId: "org-1", role: "guest", email: "g@x.com" },
          { q: "oauth" },
          mockRepo
        )
      ).rejects.toThrow(ForbiddenError);

      await expect(
        saveFilterUseCase(
          { userId: "e1", orgId: "org-1", role: "employee", email: "e@x.com" },
          {
            name: "Shared filter attempt",
            tqlQuery: "status = pending",
            isShared: true,
            isQuickFilter: true,
          },
          mockRepo
        )
      ).rejects.toThrow(ForbiddenError);
    });

    it("validates TQL syntax before saving filter and caps user subscriptions", async () => {
      const mockRepo: any = {
        saveFilter: vi.fn(),
        getSavedFilterById: vi.fn(async () => ({
          id: "f1",
          orgId: "org-1",
          userId: "u1",
          isShared: false,
        })),
        countUserSubscriptions: vi.fn(async () => 5),
      };

      await expect(
        saveFilterUseCase(
          { userId: "u1", orgId: "org-1", role: "admin", email: "a@x.com" },
          {
            name: "Bad TQL",
            tqlQuery: "bogus_field = 123",
            isShared: false,
            isQuickFilter: false,
          },
          mockRepo
        )
      ).rejects.toThrow(ValidationError);

      await expect(
        createFilterSubscriptionUseCase(
          { userId: "u1", orgId: "org-1", role: "admin", email: "a@x.com" },
          { filterId: "f1", frequency: "daily" },
          mockRepo
        )
      ).rejects.toThrow(ValidationError);
    });
  });
});
