/**
 * Pure Domain Entity: TASQ Query Language (TQL) Lexer, Parser & Safe Evaluator
 * ZERO framework, database, or I/O imports.
 * Security: Strict field & operator allowlists, bounded AST depth (10) & clauses (25),
 * zero raw SQL interpolation.
 */

export const TQL_ALLOWED_FIELDS = [
  "status",
  "priority",
  "type",
  "project",
  "assignee",
  "sprint",
  "label",
  "points",
  "due",
  "created",
  "text",
  "key",
] as const;

export type TqlField = (typeof TQL_ALLOWED_FIELDS)[number];
export type TqlOperator = "=" | "!=" | "~" | "in" | "not_in" | "<" | "<=" | ">" | ">=";

export type TqlNode =
  | { type: "and"; left: TqlNode; right: TqlNode }
  | { type: "or"; left: TqlNode; right: TqlNode }
  | { type: "not"; child: TqlNode }
  | {
      type: "predicate";
      field: TqlField;
      operator: TqlOperator;
      values: string[];
    };

export const TQL_LIMITS = {
  MAX_QUERY_LENGTH: 1000,
  MAX_AST_DEPTH: 10,
  MAX_CLAUSES: 25,
} as const;

type Token =
  | { type: "ident"; value: string }
  | { type: "string"; value: string }
  | { type: "op"; value: string }
  | { type: "lparen" }
  | { type: "rparen" }
  | { type: "comma" };

const FIELD_SET = new Set<string>(TQL_ALLOWED_FIELDS);

function tokenizeTql(input: string): Token[] {
  if (!input || !input.trim()) {
    throw new Error("TQL query cannot be empty.");
  }
  if (input.length > TQL_LIMITS.MAX_QUERY_LENGTH) {
    throw new Error(`TQL query exceeds maximum length of ${TQL_LIMITS.MAX_QUERY_LENGTH} characters.`);
  }

  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i++;
      continue;
    }

    // Two-character operators
    const two = input.slice(i, i + 2);
    if (two === "!=" || two === "<=" || two === ">=") {
      tokens.push({ type: "op", value: two });
      i += 2;
      continue;
    }
    if (ch === "=" || ch === "~" || ch === "<" || ch === ">") {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }

    // Quoted string literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let str = "";
      let closed = false;
      while (i < input.length) {
        if (input[i] === "\\" && i + 1 < input.length) {
          str += input[i + 1];
          i += 2;
          continue;
        }
        if (input[i] === quote) {
          closed = true;
          i++;
          break;
        }
        str += input[i];
        i++;
      }
      if (!closed) {
        throw new Error("Unterminated quoted string in TQL query.");
      }
      tokens.push({ type: "string", value: str });
      continue;
    }

    // Identifier, keyword, number, relative date (-7d, +14d), or me()
    if (/[a-zA-Z0-9_+-]/.test(ch)) {
      let word = "";
      while (i < input.length && /[a-zA-Z0-9_.+-]/.test(input[i])) {
        word += input[i];
        i++;
      }
      // Handle me()
      if (input.slice(i, i + 2) === "()") {
        word += "()";
        i += 2;
      }
      tokens.push({ type: "ident", value: word });
      continue;
    }

    throw new Error(`Unexpected character '${ch}' in TQL query.`);
  }

  return tokens;
}

export function parseTql(query: string): TqlNode {
  const tokens = tokenizeTql(query);
  let pos = 0;
  let clauseCount = 0;

  function peek(): Token | undefined {
    return tokens[pos];
  }

  function consume(): Token {
    return tokens[pos++];
  }

  function isKeyword(tok: Token | undefined, kw: string): boolean {
    return tok?.type === "ident" && tok.value.toUpperCase() === kw;
  }

  function parseOr(depth: number): TqlNode {
    if (depth > TQL_LIMITS.MAX_AST_DEPTH) {
      throw new Error(`TQL query exceeds maximum nesting depth of ${TQL_LIMITS.MAX_AST_DEPTH}.`);
    }
    let left = parseAnd(depth + 1);
    while (isKeyword(peek(), "OR")) {
      consume();
      const right = parseAnd(depth + 1);
      left = { type: "or", left, right };
    }
    return left;
  }

  function parseAnd(depth: number): TqlNode {
    if (depth > TQL_LIMITS.MAX_AST_DEPTH) {
      throw new Error(`TQL query exceeds maximum nesting depth of ${TQL_LIMITS.MAX_AST_DEPTH}.`);
    }
    let left = parseNot(depth + 1);
    while (isKeyword(peek(), "AND")) {
      consume();
      const right = parseNot(depth + 1);
      left = { type: "and", left, right };
    }
    return left;
  }

  function parseNot(depth: number): TqlNode {
    if (depth > TQL_LIMITS.MAX_AST_DEPTH) {
      throw new Error(`TQL query exceeds maximum nesting depth of ${TQL_LIMITS.MAX_AST_DEPTH}.`);
    }
    if (isKeyword(peek(), "NOT")) {
      consume();
      return { type: "not", child: parseNot(depth + 1) };
    }
    return parsePrimary(depth + 1);
  }

  function readValueToken(): string {
    const tok = peek();
    if (!tok || (tok.type !== "ident" && tok.type !== "string")) {
      throw new Error("Expected value literal in TQL predicate.");
    }
    consume();
    return tok.value;
  }

  function parsePrimary(depth: number): TqlNode {
    const tok = peek();
    if (!tok) {
      throw new Error("Unexpected end of TQL query.");
    }
    if (tok.type === "lparen") {
      consume();
      const inner = parseOr(depth + 1);
      const close = peek();
      if (!close || close.type !== "rparen") {
        throw new Error("Unbalanced parentheses in TQL query.");
      }
      consume();
      return inner;
    }

    if (tok.type !== "ident") {
      throw new Error("Expected field name in TQL predicate.");
    }
    consume();
    const fieldName = tok.value.toLowerCase();
    if (!FIELD_SET.has(fieldName)) {
      throw new Error(`Unsupported TQL field '${tok.value}'. Allowed: ${TQL_ALLOWED_FIELDS.join(", ")}.`);
    }

    clauseCount++;
    if (clauseCount > TQL_LIMITS.MAX_CLAUSES) {
      throw new Error(`TQL query exceeds maximum of ${TQL_LIMITS.MAX_CLAUSES} predicates.`);
    }

    const opTok = peek();
    let operator: TqlOperator;
    if (opTok?.type === "op") {
      consume();
      operator = opTok.value as TqlOperator;
    } else if (isKeyword(opTok, "IN")) {
      consume();
      operator = "in";
    } else if (isKeyword(opTok, "NOT")) {
      consume();
      if (!isKeyword(peek(), "IN")) {
        throw new Error("Expected 'IN' after 'NOT' in TQL predicate.");
      }
      consume();
      operator = "not_in";
    } else {
      throw new Error(`Expected operator after field '${fieldName}'.`);
    }

    const values: string[] = [];
    if (operator === "in" || operator === "not_in") {
      if (peek()?.type !== "lparen") {
        throw new Error("Expected '(' after IN / NOT IN operator.");
      }
      consume();
      values.push(readValueToken());
      while (peek()?.type === "comma") {
        consume();
        values.push(readValueToken());
      }
      if (peek()?.type !== "rparen") {
        throw new Error("Expected ')' closing IN list.");
      }
      consume();
    } else {
      values.push(readValueToken());
    }

    return {
      type: "predicate",
      field: fieldName as TqlField,
      operator,
      values,
    };
  }

  const ast = parseOr(0);
  if (pos < tokens.length) {
    throw new Error("Unexpected trailing tokens in TQL query.");
  }
  return ast;
}

export function resolveRelativeDate(raw: string, now: Date = new Date()): number | null {
  const lower = raw.trim().toLowerCase();
  if (lower === "now" || lower === "today") {
    return now.getTime();
  }
  const relMatch = /^([+-]?\d+)d$/.exec(lower);
  if (relMatch) {
    const days = parseInt(relMatch[1], 10);
    return now.getTime() + days * 24 * 60 * 60 * 1000;
  }
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? null : parsed;
}

export interface TqlMatchableTask {
  id: string;
  title: string;
  description?: string | null;
  status: string;
  priority: string;
  issueType?: string;
  issueKey?: string | null;
  projectKey?: string | null;
  projectId?: string | null;
  sprintId?: string | null;
  teamId?: string | null;
  createdBy?: string | null;
  assigneeIds?: string[];
  labelNames?: string[];
  storyPoints?: number | null;
  dueDate?: string | null;
  createdAt?: string;
}

export function evaluateTqlMatch(
  ast: TqlNode,
  task: TqlMatchableTask,
  currentUserId: string,
  now: Date = new Date()
): boolean {
  switch (ast.type) {
    case "and":
      return (
        evaluateTqlMatch(ast.left, task, currentUserId, now) &&
        evaluateTqlMatch(ast.right, task, currentUserId, now)
      );
    case "or":
      return (
        evaluateTqlMatch(ast.left, task, currentUserId, now) ||
        evaluateTqlMatch(ast.right, task, currentUserId, now)
      );
    case "not":
      return !evaluateTqlMatch(ast.child, task, currentUserId, now);
    case "predicate":
      return evaluatePredicate(ast.field, ast.operator, ast.values, task, currentUserId, now);
  }
}

function evaluatePredicate(
  field: TqlField,
  op: TqlOperator,
  rawValues: string[],
  task: TqlMatchableTask,
  currentUserId: string,
  now: Date
): boolean {
  const values = rawValues.map((v) =>
    v.toLowerCase() === "me()" ? currentUserId : v
  );
  const first = values[0] ?? "";

  if (field === "points") {
    const actual = task.storyPoints;
    if (actual === null || actual === undefined) return false;
    const target = Number(first);
    if (!Number.isFinite(target)) return false;
    if (op === "=") return actual === target;
    if (op === "!=") return actual !== target;
    if (op === "<") return actual < target;
    if (op === "<=") return actual <= target;
    if (op === ">") return actual > target;
    if (op === ">=") return actual >= target;
    if (op === "in") return values.map(Number).includes(actual);
    if (op === "not_in") return !values.map(Number).includes(actual);
    return false;
  }

  if (field === "due" || field === "created") {
    const rawActual = field === "due" ? task.dueDate : task.createdAt;
    if (!rawActual) return false;
    const actualMs = Date.parse(rawActual);
    const targetMs = resolveRelativeDate(first, now);
    if (Number.isNaN(actualMs) || targetMs === null) return false;
    if (op === "<") return actualMs < targetMs;
    if (op === "<=") return actualMs <= targetMs;
    if (op === ">") return actualMs > targetMs;
    if (op === ">=") return actualMs >= targetMs;
    if (op === "=") return rawActual.slice(0, 10) === new Date(targetMs).toISOString().slice(0, 10);
    if (op === "!=") return rawActual.slice(0, 10) !== new Date(targetMs).toISOString().slice(0, 10);
    return false;
  }

  if (field === "assignee") {
    const assignees = (task.assigneeIds || []).map((a) => a.toLowerCase());
    const lowered = values.map((v) => v.toLowerCase());
    if (op === "=") return assignees.includes(lowered[0]);
    if (op === "!=") return !assignees.includes(lowered[0]);
    if (op === "in") return lowered.some((v) => assignees.includes(v));
    if (op === "not_in") return !lowered.some((v) => assignees.includes(v));
    return false;
  }

  if (field === "label") {
    const labels = (task.labelNames || []).map((l) => l.toLowerCase());
    const lowered = values.map((v) => v.toLowerCase());
    if (op === "=") return labels.includes(lowered[0]);
    if (op === "!=") return !labels.includes(lowered[0]);
    if (op === "in") return lowered.some((v) => labels.includes(v));
    if (op === "not_in") return !lowered.some((v) => labels.includes(v));
    return false;
  }

  let candidate = "";
  if (field === "status") candidate = task.status || "";
  else if (field === "priority") candidate = task.priority || "";
  else if (field === "type") candidate = task.issueType || "task";
  else if (field === "project") candidate = task.projectKey || task.projectId || "";
  else if (field === "sprint") candidate = task.sprintId || "";
  else if (field === "key") candidate = task.issueKey || "";
  else if (field === "text") candidate = `${task.issueKey || ""} ${task.title} ${task.description || ""}`;

  const candLower = candidate.toLowerCase();
  const loweredVals = values.map((v) => v.toLowerCase());

  if (op === "=") return candLower === loweredVals[0];
  if (op === "!=") return candLower !== loweredVals[0];
  if (op === "~") return candLower.includes(loweredVals[0]);
  if (op === "in") return loweredVals.includes(candLower);
  if (op === "not_in") return !loweredVals.includes(candLower);
  return false;
}
