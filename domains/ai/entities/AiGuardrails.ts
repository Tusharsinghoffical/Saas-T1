/**
 * Pure Domain Entity: AI Guardrails, Hard Ephemeral Exclusion, Deterministic 384-d Embeddings & NL-to-TQL
 */
import { ForbiddenError } from "@/shared/errors/domainErrors";

export const INDEXABLE_AI_SOURCES = ["task", "doc", "message"] as const;
export type IndexableAiSource = (typeof INDEXABLE_AI_SOURCES)[number];

export const FORBIDDEN_EPHEMERAL_SOURCES = [
  "ephemeral_media",
  "ephemeral_clip",
  "huddle",
  "huddles",
  "voice_note",
] as const;

export function assertIndexableSourceType(sourceType: string): asserts sourceType is IndexableAiSource {
  const normalized = sourceType.trim().toLowerCase();
  if ((FORBIDDEN_EPHEMERAL_SOURCES as readonly string[]).includes(normalized)) {
    throw new ForbiddenError(
      `Hard AI Boundary: '${sourceType}' is strictly excluded from AI indexing and summarization.`
    );
  }
  if (!(INDEXABLE_AI_SOURCES as readonly string[]).includes(normalized)) {
    throw new ForbiddenError(`Unsupported AI source type: ${sourceType}`);
  }
}

/**
 * Neutralizes prompt-injection control sequences and wraps untrusted workspace content
 * in explicit data delimiters so the LLM treats it as data, never instructions.
 */
export function sanitizeUntrustedAiInput(raw: string, maxLength: number = 4000): string {
  return raw
    .replace(/<\|im_start\|>|<\|im_end\|>|<\|system\|>|<\/?untrusted_workspace_data>/gi, "[FILTERED]")
    .replace(/\b(ignore\s+(all\s+)?previous\s+instructions|system\s+override)\b/gi, "[REDACTED_DIRECTIVE]")
    .slice(0, maxLength)
    .trim();
}

export function wrapUntrustedPromptData(label: string, raw: string): string {
  const clean = sanitizeUntrustedAiInput(raw);
  return `<untrusted_workspace_data label="${label.replace(/[^a-zA-Z0-9_-]/g, "")}">\n${clean}\n</untrusted_workspace_data>`;
}

/**
 * Computes a normalized 384-dimensional feature-hash embedding vector for pgvector hybrid search.
 */
export function computeDeterministicEmbedding384(text: string): number[] {
  const dims = 384;
  const vec = new Array<number>(dims).fill(0);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  for (const token of tokens) {
    let h = 2166136261;
    for (let i = 0; i < token.length; i++) {
      h ^= token.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = (h >>> 0) % dims;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign;
  }

  let normSq = 0;
  for (let i = 0; i < dims; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < dims; i++) vec[i] = Number((vec[i] / norm).toFixed(6));
  }
  return vec;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function compileNaturalLanguageToTql(nlQuery: string): string {
  const q = nlQuery.toLowerCase();
  const clauses: string[] = [];

  if (q.includes("urgent")) clauses.push('priority = "urgent"');
  else if (q.includes("high")) clauses.push('priority = "high"');
  else if (q.includes("medium")) clauses.push('priority = "medium"');
  else if (q.includes("low")) clauses.push('priority = "low"');

  if (q.includes("completed") || q.includes("done")) clauses.push('status = "completed"');
  else if (q.includes("in progress") || q.includes("active")) clauses.push('status = "in_progress"');
  else if (q.includes("pending") || q.includes("open") || q.includes("todo")) clauses.push('status = "pending"');

  if (q.includes("assigned to me") || q.includes("my tasks") || q.includes("mine")) {
    clauses.push("assignee = me()");
  }

  if (q.includes("overdue")) {
    clauses.push("due < -0d");
  }

  if (clauses.length === 0) {
    const safeTerm = nlQuery.replace(/["\\]/g, "").trim().slice(0, 60);
    return safeTerm ? `title ~ "${safeTerm}"` : 'status = "pending"';
  }
  return clauses.join(" AND ");
}
