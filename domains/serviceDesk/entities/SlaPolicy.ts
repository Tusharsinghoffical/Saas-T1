/**
 * Pure Domain Entity: Service Desk SLA Policy & Notification Quiet Hours
 */

export type ServicePriority = "low" | "medium" | "high" | "urgent";

export interface SlaPolicyConfig {
  urgentMinutes: number;
  highMinutes: number;
  mediumMinutes: number;
  lowMinutes: number;
}

export const DEFAULT_SLA_POLICY: SlaPolicyConfig = {
  urgentMinutes: 60,
  highMinutes: 240,
  mediumMinutes: 480,
  lowMinutes: 1440,
};

export function computeSlaDueAt(
  priority: ServicePriority,
  policy: Partial<SlaPolicyConfig> = DEFAULT_SLA_POLICY,
  createdAtMs: number = Date.now()
): string {
  const merged = { ...DEFAULT_SLA_POLICY, ...policy };
  const minutes =
    priority === "urgent"
      ? merged.urgentMinutes
      : priority === "high"
      ? merged.highMinutes
      : priority === "low"
      ? merged.lowMinutes
      : merged.mediumMinutes;
  return new Date(createdAtMs + Math.max(15, minutes) * 60_000).toISOString();
}

export function isSlaBreached(
  slaDueAtIso: string,
  status: string,
  nowMs: number = Date.now()
): boolean {
  if (status === "resolved" || status === "closed") return false;
  return new Date(slaDueAtIso).getTime() < nowMs;
}

export function canSeeInternalComment(role: string): boolean {
  return role === "admin" || role === "manager";
}

/**
 * Checks if current HH:MM time falls within quiet hours (supports overnight wrap e.g. 22:00 -> 07:00).
 */
export function isWithinQuietHours(
  currentMinutesOfDay: number,
  startHHMM: string | null | undefined,
  endHHMM: string | null | undefined
): boolean {
  if (!startHHMM || !endHHMM) return false;
  const parseHHMM = (s: string): number | null => {
    const m = /^(\d{2}):(\d{2})$/.exec(s.trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  };
  const start = parseHHMM(startHHMM);
  const end = parseHHMM(endHHMM);
  if (start === null || end === null || start === end) return false;
  if (start < end) {
    return currentMinutesOfDay >= start && currentMinutesOfDay < end;
  }
  return currentMinutesOfDay >= start || currentMinutesOfDay < end;
}
