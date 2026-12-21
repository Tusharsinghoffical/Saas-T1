/**
 * Pure Domain Entity: Labels, Components, Releases, Templates, Recurring Rules & Importers
 * ZERO framework, database, or I/O imports.
 */

import { IssueType, TaskPriority, TaskStatus } from "@/domains/tasks/entities/Task";
import { WORK_MANAGEMENT_LIMITS } from "./Project";

export interface Label {
  id: string;
  orgId: string;
  projectId?: string | null;
  name: string;
  color: string;
}

export interface ProjectComponent {
  id: string;
  orgId: string;
  projectId: string;
  name: string;
  description?: string | null;
  leadUserId?: string | null;
}

export interface ProjectRelease {
  id: string;
  orgId: string;
  projectId: string;
  name: string;
  description?: string | null;
  status: "unreleased" | "released" | "archived";
  releaseDate?: string | null;
  releasedAt?: string | null;
}

export interface TaskTemplate {
  id: string;
  orgId: string;
  projectId?: string | null;
  name: string;
  issueType: IssueType;
  titleTemplate: string;
  descriptionTemplate?: string | null;
  priority: TaskPriority;
  storyPoints?: number | null;
  defaultLabels: string[];
  defaultSubtasks: string[];
}

export type RecurrenceFrequency = "daily" | "weekly" | "monthly" | "cron";

export interface RecurringTaskRule {
  id: string;
  orgId: string;
  projectId?: string | null;
  templateId?: string | null;
  title: string;
  description?: string | null;
  issueType: IssueType;
  priority: TaskPriority;
  teamId?: string | null;
  assigneeIds: string[];
  frequency: RecurrenceFrequency;
  cronExpr?: string | null;
  nextRunAt: string;
  lastRunAt?: string | null;
  isActive: boolean;
  createdBy?: string | null;
}

/**
 * Computes the next scheduled ISO timestamp for a recurring task rule.
 * Supports daily, weekly, monthly, and simplified 5-field cron intervals.
 */
export function computeNextRunAt(
  frequency: RecurrenceFrequency,
  fromDate: Date = new Date(),
  cronExpr?: string | null
): string {
  const next = new Date(fromDate.getTime());

  if (frequency === "daily") {
    next.setUTCDate(next.getUTCDate() + 1);
    return next.toISOString();
  }

  if (frequency === "weekly") {
    next.setUTCDate(next.getUTCDate() + 7);
    return next.toISOString();
  }

  if (frequency === "monthly") {
    next.setUTCMonth(next.getUTCMonth() + 1);
    return next.toISOString();
  }

  // Cron-like: validate 5 space-separated fields and advance cleanly
  const parts = (cronExpr || "").trim().split(/\s+/);
  if (parts.length !== 5) {
    throw new Error("Cron expression must have 5 fields (min hour dom month dow).");
  }

  const [minPart, hourPart, domPart, , dowPart] = parts;
  if (minPart.startsWith("*/")) {
    const mins = parseInt(minPart.slice(2), 10);
    if (Number.isFinite(mins) && mins >= 1 && mins <= 59) {
      next.setUTCMinutes(next.getUTCMinutes() + mins);
      return next.toISOString();
    }
  }

  const targetHour = /^\d+$/.test(hourPart) ? Math.min(23, Math.max(0, parseInt(hourPart, 10))) : next.getUTCHours();
  const targetMin = /^\d+$/.test(minPart) ? Math.min(59, Math.max(0, parseInt(minPart, 10))) : 0;

  if (dowPart !== "*" && /^\d+$/.test(dowPart)) {
    const targetDow = parseInt(dowPart, 10) % 7;
    const diffDays = ((targetDow - next.getUTCDay() + 7) % 7) || 7;
    next.setUTCDate(next.getUTCDate() + diffDays);
  } else if (domPart !== "*" && /^\d+$/.test(domPart)) {
    next.setUTCMonth(next.getUTCMonth() + 1);
    next.setUTCDate(Math.min(28, Math.max(1, parseInt(domPart, 10))));
  } else {
    next.setUTCDate(next.getUTCDate() + 1);
  }

  next.setUTCHours(targetHour, targetMin, 0, 0);
  return next.toISOString();
}

export interface NormalizedImportTask {
  externalKey?: string | null;
  title: string;
  description?: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  issueType: IssueType;
  storyPoints?: number | null;
  dueDate?: string | null;
  labels: string[];
  warnings: string[];
}

export interface ImportDryRunResult {
  sourceFormat: "csv" | "jira_json" | "trello_json";
  totalRowsParsed: number;
  acceptedCount: number;
  rejectedCount: number;
  items: NormalizedImportTask[];
  errors: string[];
}

function mapStatusString(raw?: string | null): TaskStatus {
  const s = (raw || "").trim().toLowerCase();
  if (["done", "completed", "closed", "resolved"].includes(s)) return "completed";
  if (["in review", "in_review", "review", "qa", "testing"].includes(s)) return "in_review";
  if (["in progress", "in_progress", "doing", "active"].includes(s)) return "in_progress";
  return "pending";
}

function mapPriorityString(raw?: string | null): TaskPriority {
  const p = (raw || "").trim().toLowerCase();
  if (["highest", "critical", "urgent", "blocker", "p0"].includes(p)) return "urgent";
  if (["high", "major", "p1"].includes(p)) return "high";
  if (["low", "lowest", "minor", "trivial", "p3"].includes(p)) return "low";
  return "medium";
}

function mapIssueTypeString(raw?: string | null): IssueType {
  const t = (raw || "").trim().toLowerCase();
  if (t === "epic") return "epic";
  if (t === "story" || t === "user story") return "story";
  if (t === "bug" || t === "defect") return "bug";
  if (t === "subtask" || t === "sub-task") return "subtask";
  return "task";
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseCsvImport(csvText: string): ImportDryRunResult {
  const lines = (csvText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return {
      sourceFormat: "csv",
      totalRowsParsed: 0,
      acceptedCount: 0,
      rejectedCount: 0,
      items: [],
      errors: ["CSV must contain a header row and at least one data row."],
    };
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const titleIdx = headers.findIndex((h) =>
    ["title", "summary", "name", "task"].includes(h)
  );
  if (titleIdx === -1) {
    return {
      sourceFormat: "csv",
      totalRowsParsed: lines.length - 1,
      acceptedCount: 0,
      rejectedCount: lines.length - 1,
      items: [],
      errors: ["CSV header must include a 'title' or 'summary' column."],
    };
  }

  const descIdx = headers.findIndex((h) => ["description", "desc", "body"].includes(h));
  const statusIdx = headers.findIndex((h) => ["status", "state"].includes(h));
  const prioIdx = headers.findIndex((h) => ["priority"].includes(h));
  const typeIdx = headers.findIndex((h) => ["type", "issue type", "issue_type", "issuetype"].includes(h));
  const pointsIdx = headers.findIndex((h) => ["story points", "story_points", "storypoints", "points"].includes(h));
  const dueIdx = headers.findIndex((h) => ["due date", "due_date", "duedate", "due"].includes(h));
  const labelsIdx = headers.findIndex((h) => ["labels", "tags"].includes(h));
  const keyIdx = headers.findIndex((h) => ["key", "issue key", "issue_key", "issuekey"].includes(h));

  const dataLines = lines.slice(1, 1 + WORK_MANAGEMENT_LIMITS.MAX_IMPORT_ROWS_PER_BATCH);
  const errors: string[] = [];
  if (lines.length - 1 > WORK_MANAGEMENT_LIMITS.MAX_IMPORT_ROWS_PER_BATCH) {
    errors.push(`Import capped at ${WORK_MANAGEMENT_LIMITS.MAX_IMPORT_ROWS_PER_BATCH} rows per batch.`);
  }

  const items: NormalizedImportTask[] = [];
  let rejectedCount = 0;

  dataLines.forEach((line, idx) => {
    const cols = parseCsvLine(line);
    const title = (cols[titleIdx] || "").trim();
    if (!title) {
      rejectedCount++;
      errors.push(`Row ${idx + 2}: missing title.`);
      return;
    }

    const warnings: string[] = [];
    let dueDate: string | null = null;
    if (dueIdx >= 0 && cols[dueIdx]) {
      const parsed = Date.parse(cols[dueIdx]);
      if (!Number.isNaN(parsed)) {
        dueDate = new Date(parsed).toISOString();
      } else {
        warnings.push(`Invalid due date '${cols[dueIdx]}' ignored.`);
      }
    }

    const rawPts = pointsIdx >= 0 && cols[pointsIdx] ? Number(cols[pointsIdx]) : null;
    const storyPoints = rawPts !== null && Number.isFinite(rawPts) && rawPts >= 0 ? rawPts : null;

    items.push({
      externalKey: keyIdx >= 0 ? cols[keyIdx] || null : null,
      title: title.slice(0, 200),
      description: descIdx >= 0 ? cols[descIdx] || null : null,
      status: statusIdx >= 0 ? mapStatusString(cols[statusIdx]) : "pending",
      priority: prioIdx >= 0 ? mapPriorityString(cols[prioIdx]) : "medium",
      issueType: typeIdx >= 0 ? mapIssueTypeString(cols[typeIdx]) : "task",
      storyPoints,
      dueDate,
      labels:
        labelsIdx >= 0 && cols[labelsIdx]
          ? cols[labelsIdx]
              .split(/[;|]/)
              .map((l) => l.trim())
              .filter(Boolean)
          : [],
      warnings,
    });
  });

  return {
    sourceFormat: "csv",
    totalRowsParsed: dataLines.length,
    acceptedCount: items.length,
    rejectedCount,
    items,
    errors,
  };
}

export function parseJiraJsonImport(rawJson: unknown): ImportDryRunResult {
  const obj = rawJson as any;
  const issues: any[] = Array.isArray(obj)
    ? obj
    : Array.isArray(obj?.issues)
      ? obj.issues
      : [];

  if (issues.length === 0) {
    return {
      sourceFormat: "jira_json",
      totalRowsParsed: 0,
      acceptedCount: 0,
      rejectedCount: 0,
      items: [],
      errors: ["Jira JSON must be an array of issues or an object with an 'issues' array."],
    };
  }

  const sliced = issues.slice(0, WORK_MANAGEMENT_LIMITS.MAX_IMPORT_ROWS_PER_BATCH);
  const errors: string[] = [];
  if (issues.length > WORK_MANAGEMENT_LIMITS.MAX_IMPORT_ROWS_PER_BATCH) {
    errors.push(`Import capped at ${WORK_MANAGEMENT_LIMITS.MAX_IMPORT_ROWS_PER_BATCH} issues per batch.`);
  }

  const items: NormalizedImportTask[] = [];
  let rejectedCount = 0;

  sliced.forEach((issue, idx) => {
    const fields = issue?.fields || issue || {};
    const title = String(fields.summary || issue?.summary || fields.title || "").trim();
    if (!title) {
      rejectedCount++;
      errors.push(`Issue #${idx + 1}: missing summary/title.`);
      return;
    }

    const statusName = fields.status?.statusCategory?.name || fields.status?.name || fields.status;
    const priorityName = fields.priority?.name || fields.priority;
    const typeName = fields.issuetype?.name || fields.issueType;
    const rawPts = fields.storyPoints ?? fields.customfield_10016 ?? null;
    const storyPoints =
      typeof rawPts === "number" && Number.isFinite(rawPts) && rawPts >= 0 ? rawPts : null;

    items.push({
      externalKey: issue?.key ? String(issue.key) : null,
      title: title.slice(0, 200),
      description: typeof fields.description === "string" ? fields.description : null,
      status: mapStatusString(statusName),
      priority: mapPriorityString(priorityName),
      issueType: mapIssueTypeString(typeName),
      storyPoints,
      dueDate:
        fields.duedate && !Number.isNaN(Date.parse(fields.duedate))
          ? new Date(fields.duedate).toISOString()
          : null,
      labels: Array.isArray(fields.labels)
        ? fields.labels.map((l: unknown) => String(l).trim()).filter(Boolean)
        : [],
      warnings: [],
    });
  });

  return {
    sourceFormat: "jira_json",
    totalRowsParsed: sliced.length,
    acceptedCount: items.length,
    rejectedCount,
    items,
    errors,
  };
}

export function parseTrelloJsonImport(rawJson: unknown): ImportDryRunResult {
  const board = rawJson as any;
  const cards: any[] = Array.isArray(board?.cards) ? board.cards : [];
  const lists: any[] = Array.isArray(board?.lists) ? board.lists : [];

  if (cards.length === 0) {
    return {
      sourceFormat: "trello_json",
      totalRowsParsed: 0,
      acceptedCount: 0,
      rejectedCount: 0,
      items: [],
      errors: ["Trello board JSON must include a non-empty 'cards' array."],
    };
  }

  const listNameById = new Map<string, string>();
  for (const list of lists) {
    if (list?.id && list?.name) {
      listNameById.set(String(list.id), String(list.name));
    }
  }

  const activeCards = cards
    .filter((c) => !c?.closed)
    .slice(0, WORK_MANAGEMENT_LIMITS.MAX_IMPORT_ROWS_PER_BATCH);

  const errors: string[] = [];
  const items: NormalizedImportTask[] = [];
  let rejectedCount = 0;

  activeCards.forEach((card, idx) => {
    const title = String(card?.name || "").trim();
    if (!title) {
      rejectedCount++;
      errors.push(`Card #${idx + 1}: missing card name.`);
      return;
    }

    const listName = card?.idList ? listNameById.get(String(card.idList)) : undefined;
    const labels: string[] = Array.isArray(card?.labels)
      ? card.labels
          .map((l: any) => String(l?.name || l?.color || "").trim())
          .filter(Boolean)
      : [];

    items.push({
      externalKey: card?.idShort ? `TRELLO-${card.idShort}` : null,
      title: title.slice(0, 200),
      description: card?.desc ? String(card.desc) : null,
      status: card?.dueComplete ? "completed" : mapStatusString(listName),
      priority: "medium",
      issueType: "task",
      storyPoints: null,
      dueDate:
        card?.due && !Number.isNaN(Date.parse(card.due))
          ? new Date(card.due).toISOString()
          : null,
      labels,
      warnings: [],
    });
  });

  return {
    sourceFormat: "trello_json",
    totalRowsParsed: activeCards.length,
    acceptedCount: items.length,
    rejectedCount,
    items,
    errors,
  };
}
