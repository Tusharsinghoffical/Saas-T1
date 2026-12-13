import { describe, expect, it } from "vitest";
import {
  getRoleNavigation,
  resolveWorkspaceProfile,
} from "@/shared/rbac/roleFeatureConfig";

const JARGON_LABELS = [
  "Search & TQL",
  "AI Copilot",
  "Huddles & Clips",
  "Enterprise Security",
  "Docs & Wiki",
  "Reports & KPIs",
  "Service Desk",
];

function flattenItems(role: string, position?: string | null) {
  return getRoleNavigation(role, position).flatMap((group) => group.items);
}

describe("Role & Position Feature Config", () => {
  it("resolves workspace profiles for admin, manager, hr, senior, junior, and guest", () => {
    expect(resolveWorkspaceProfile("admin", "Administrator").tier).toBe("admin");
    expect(resolveWorkspaceProfile("manager", "Engineering Manager").tier).toBe("manager");
    expect(resolveWorkspaceProfile("manager", "HR Manager").tier).toBe("hr");
    expect(resolveWorkspaceProfile("employee", "HR Specialist").tier).toBe("hr");
    expect(resolveWorkspaceProfile("employee", "Senior Developer").tier).toBe("senior_employee");
    expect(resolveWorkspaceProfile("employee", "Team Lead").tier).toBe("senior_employee");
    expect(resolveWorkspaceProfile("employee", "Junior Developer").tier).toBe("junior_employee");
    expect(resolveWorkspaceProfile("employee", null).tier).toBe("junior_employee");
    expect(resolveWorkspaceProfile("guest").tier).toBe("guest");
  });

  it("uses simple, plain-English labels without technical jargon across all roles", () => {
    const cases: Array<[string, string | null | undefined]> = [
      ["admin", "Administrator"],
      ["manager", "Manager"],
      ["manager", "HR"],
      ["employee", "HR"],
      ["employee", "Senior"],
      ["employee", "Junior"],
      ["guest", null],
    ];

    for (const [role, position] of cases) {
      const names = flattenItems(role, position).map((item) => item.name);
      for (const jargon of JARGON_LABELS) {
        expect(names).not.toContain(jargon);
      }
    }
  });

  it("gives admin full company, activity, and settings features without Security & Access", () => {
    const items = flattenItems("admin", "Administrator");
    const names = items.map((item) => item.name);

    expect(items.every((item) => item.href.startsWith("/admin/"))).toBe(true);
    expect(names).toContain("Home");
    expect(names).not.toContain("Security & Access");
    expect(names).toContain("Activity History");
    expect(names).toContain("Settings");
    expect(names).toContain("People & Access");
  });

  it("gives manager team and project features without admin-only security or settings", () => {
    const items = flattenItems("manager", "Engineering Manager");
    const names = items.map((item) => item.name);

    expect(items.every((item) => item.href.startsWith("/manager/"))).toBe(true);
    expect(names).toContain("Team Board");
    expect(names).toContain("People & Team");
    expect(names).toContain("Team Reports");
    expect(names).toContain("Rules & Apps");
    expect(names).not.toContain("Security & Access");
    expect(names).not.toContain("Settings");
  });

  it("tailors HR navigation for both HR managers and HR staff", () => {
    const hrManagerItems = flattenItems("manager", "HR");
    const hrStaffItems = flattenItems("employee", "Human Resources");

    expect(hrManagerItems.every((item) => item.href.startsWith("/manager/"))).toBe(true);
    expect(hrManagerItems.map((i) => i.name)).toContain("HR Home");
    expect(hrManagerItems.map((i) => i.name)).toContain("People & Team");
    expect(hrManagerItems.map((i) => i.name)).toContain("People Reports");

    expect(hrStaffItems.every((item) => item.href.startsWith("/employee/"))).toBe(true);
    expect(hrStaffItems.map((i) => i.name)).toContain("My Tasks");
    expect(hrStaffItems.map((i) => i.name)).toContain("Company Docs");
    expect(hrStaffItems.map((i) => i.name)).toContain("People Reports");
    expect(hrStaffItems.map((i) => i.name)).not.toContain("People & Team");
  });

  it("gives senior employees AI Helper and Progress Reports while keeping junior setup focused", () => {
    const seniorNames = flattenItems("employee", "Senior Engineer").map((i) => i.name);
    const juniorNames = flattenItems("employee", "Junior Engineer").map((i) => i.name);

    expect(seniorNames).toContain("AI Helper");
    expect(seniorNames).toContain("Progress Reports");

    expect(juniorNames).toContain("My Tasks");
    expect(juniorNames).toContain("Team Chat");
    expect(juniorNames).toContain("Help Desk");
    expect(juniorNames).not.toContain("AI Helper");
    expect(juniorNames).not.toContain("Progress Reports");
  });

  it("confines guest users to Guest Home", () => {
    const items = flattenItems("guest");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: "Guest Home",
      href: "/guest/dashboard",
    });
  });
});
