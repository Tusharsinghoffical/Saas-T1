/**
 * Pure Domain Entity: Docs HTML Sanitization, Markdown Export & Line Diff
 */
import sanitizeHtml from "sanitize-html";

export interface DocSpace {
  id: string;
  orgId: string;
  key: string;
  name: string;
  description?: string | null;
  isPrivate: boolean;
  createdAt: string;
}

export interface DocPage {
  id: string;
  orgId: string;
  spaceId: string;
  parentPageId?: string | null;
  title: string;
  slug: string;
  contentHtml: string;
  contentMarkdown: string;
  position: number;
  isTemplate: boolean;
  linkedTaskIds: string[];
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocPageVersion {
  id: string;
  pageId: string;
  versionNumber: number;
  title: string;
  contentHtml: string;
  contentMarkdown: string;
  editedBy?: string | null;
  createdAt: string;
}

const ALLOWED_DOC_TAGS = [
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "br",
  "hr",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "code",
  "strong",
  "b",
  "em",
  "i",
  "del",
  "s",
  "a",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "img",
];

export function sanitizeDocHtml(rawHtml: string): string {
  return sanitizeHtml(rawHtml || "", {
    allowedTags: ALLOWED_DOC_TAGS,
    allowedAttributes: {
      a: ["href", "title", "target", "rel"],
      img: ["src", "alt", "title"],
      code: ["class"],
    },
    allowedSchemes: ["https", "http", "mailto"],
    allowedSchemesByTag: {
      img: ["https"],
    },
    transformTags: {
      a: sanitizeHtml.simpleTransform("a", {
        rel: "noopener noreferrer nofollow",
        target: "_blank",
      }),
    },
  });
}

export function slugifyDocTitle(title: string): string {
  const normalized = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  let start = 0;
  while (start < normalized.length && normalized[start] === "-") start++;
  let end = normalized.length;
  while (end > start && normalized[end - 1] === "-") end--;
  const base = normalized.slice(start, end).slice(0, 80);
  return base || `doc-${Date.now()}`;
}

export function exportDocAsMarkdown(title: string, markdown: string): string {
  return `# ${title.trim()}\n\n${(markdown || "").trim()}\n`;
}

export function computeSimpleLineDiff(
  oldText: string,
  newText: string
): Array<{ type: "same" | "added" | "removed"; line: string }> {
  const oldLines = (oldText || "").split("\n");
  const newLines = (newText || "").split("\n");
  const oldSet = new Set(oldLines);
  const newSet = new Set(newLines);
  const diff: Array<{ type: "same" | "added" | "removed"; line: string }> = [];

  for (const l of oldLines) {
    if (!newSet.has(l)) diff.push({ type: "removed", line: l });
  }
  for (const l of newLines) {
    diff.push({ type: oldSet.has(l) ? "same" : "added", line: l });
  }
  return diff;
}
