import { describe, it, expect } from "vitest";
import {
  canSeeInternalComment,
  computeSlaDueAt,
  isSlaBreached,
  isWithinQuietHours,
} from "@/domains/serviceDesk/entities/SlaPolicy";
import {
  addServiceRequestCommentUseCase,
  createServiceQueueUseCase,
} from "@/domains/serviceDesk/usecases/serviceDeskUsecases";
import type { IServiceDeskRepository } from "@/domains/serviceDesk/repository/serviceDeskRepository";
import { t } from "@/shared/i18n/translations";
import { ForbiddenError } from "@/shared/errors/domainErrors";

describe("Phase 10 Service Desk, Quiet Hours & i18n Tests", () => {
  it("computes SLA due timestamps by priority and detects breaches accurately", () => {
    const base = Date.UTC(2026, 11, 3, 12, 0, 0);
    const urgentDue = computeSlaDueAt("urgent", { urgentMinutes: 60 }, base);
    expect(urgentDue).toBe(new Date(base + 60 * 60_000).toISOString());

    expect(isSlaBreached(urgentDue, "open", base + 61 * 60_000)).toBe(true);
    expect(isSlaBreached(urgentDue, "resolved", base + 61 * 60_000)).toBe(false);
  });

  it("evaluates quiet hours across overnight wrap (e.g. 22:00 to 07:00)", () => {
    expect(isWithinQuietHours(23 * 60, "22:00", "07:00")).toBe(true);
    expect(isWithinQuietHours(2 * 60, "22:00", "07:00")).toBe(true);
    expect(isWithinQuietHours(14 * 60, "22:00", "07:00")).toBe(false);
    expect(isWithinQuietHours(13 * 60, "12:00", "14:00")).toBe(true);
  });

  it("translates English and Hindi UI strings cleanly", () => {
    expect(t("en", "serviceDesk.title")).toBe("Service Desk & SLA Portal");
    expect(t("hi", "serviceDesk.title")).toBe("सेवा डेस्क और SLA पोर्टल");
  });

  it("enforces RBAC: rejects employee queue creation and blocks requester posting internal notes", async () => {
    expect(canSeeInternalComment("admin")).toBe(true);
    expect(canSeeInternalComment("manager")).toBe(true);
    expect(canSeeInternalComment("employee")).toBe(false);
    expect(canSeeInternalComment("guest")).toBe(false);

    const mockRepo: Partial<IServiceDeskRepository> = {
      getRequestById: async () => ({
        id: "req-1",
        org_id: "org-1",
        requester_id: "emp-1",
      }),
    };

    await expect(
      createServiceQueueUseCase(
        { orgId: "org-1", userId: "emp-1", role: "employee", email: "e@test.com" },
        { name: "Unauthorized Queue" },
        mockRepo as IServiceDeskRepository
      )
    ).rejects.toThrow(ForbiddenError);

    await expect(
      addServiceRequestCommentUseCase(
        { orgId: "org-1", userId: "emp-1", role: "employee", email: "e@test.com" },
        { requestId: "req-1", body: "Secret agent note", isInternal: true },
        mockRepo as IServiceDeskRepository
      )
    ).rejects.toThrow(ForbiddenError);
  });
});
