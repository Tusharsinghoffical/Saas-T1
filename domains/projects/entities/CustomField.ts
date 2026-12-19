/**
 * Pure Domain Entity: Custom Fields & Safe Arithmetic Formula Evaluator
 * ZERO framework, database, or I/O imports.
 * Security: Recursive-descent parser strictly restricted to numeric arithmetic
 * (+, -, *, /, parentheses, numeric literals, and numeric field identifiers).
 * Zero eval(), Function(), or dynamic code execution.
 */

export type CustomFieldType =
  | "text"
  | "long_text"
  | "number"
  | "currency"
  | "date"
  | "dropdown"
  | "multi_select"
  | "checkbox"
  | "user"
  | "url"
  | "formula";

export interface CustomFieldDefinition {
  id: string;
  orgId: string;
  projectId: string;
  name: string;
  fieldKey: string;
  fieldType: CustomFieldType;
  options: string[];
  formulaExpr?: string | null;
  isRequired: boolean;
  position: number;
  createdAt?: string;
  deletedAt?: string | null;
}

export interface CustomFieldValue {
  id?: string;
  orgId: string;
  taskId: string;
  fieldId: string;
  value: unknown;
  updatedBy?: string | null;
  updatedAt?: string;
}

const FIELD_KEY_REGEX = /^[a-z][a-z0-9_]{0,49}$/;
const MAX_FORMULA_LEN = 256;
const MAX_AST_DEPTH = 20;

export function isValidCustomFieldKey(key: string): boolean {
  return FIELD_KEY_REGEX.test(key);
}

type Token =
  | { type: "number"; value: number }
  | { type: "ident"; value: string }
  | { type: "op"; value: "+" | "-" | "*" | "/" }
  | { type: "lparen" }
  | { type: "rparen" };

function tokenizeFormula(expr: string): Token[] {
  if (!expr || typeof expr !== "string") {
    throw new Error("Formula expression cannot be empty.");
  }
  if (expr.length > MAX_FORMULA_LEN) {
    throw new Error(`Formula expression exceeds ${MAX_FORMULA_LEN} characters.`);
  }

  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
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
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/") {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }

    // Numeric literal (digits with optional single decimal point)
    if (/[0-9.]/.test(ch)) {
      let numStr = "";
      let dotCount = 0;
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        if (expr[i] === ".") dotCount++;
        if (dotCount > 1) throw new Error("Invalid numeric literal in formula.");
        numStr += expr[i];
        i++;
      }
      const num = Number(numStr);
      if (!Number.isFinite(num)) {
        throw new Error(`Invalid number '${numStr}' in formula.`);
      }
      tokens.push({ type: "number", value: num });
      continue;
    }

    // Field key identifier ([a-z_][a-z0-9_]*)
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = "";
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) {
        ident += expr[i];
        i++;
      }
      if (!/^[a-z][a-z0-9_]*$/.test(ident)) {
        throw new Error(
          `Invalid identifier '${ident}'. Only lowercase snake_case field keys are allowed.`
        );
      }
      tokens.push({ type: "ident", value: ident });
      continue;
    }

    throw new Error(`Unsupported character '${ch}' in formula expression.`);
  }

  if (tokens.length === 0) {
    throw new Error("Formula expression cannot be empty.");
  }

  return tokens;
}

export function validateFormulaSyntax(expr: string): {
  valid: boolean;
  referencedFields: string[];
  error?: string;
} {
  try {
    const tokens = tokenizeFormula(expr);
    const referencedFields = new Set<string>();
    for (const t of tokens) {
      if (t.type === "ident") referencedFields.add(t.value);
    }
    // Parse with dummy numeric 1 values to verify grammar and balanced parentheses
    const dummyCtx: Record<string, number> = {};
    referencedFields.forEach((f) => {
      dummyCtx[f] = 1;
    });
    evaluateTokens(tokens, dummyCtx);
    return { valid: true, referencedFields: Array.from(referencedFields) };
  } catch (err: any) {
    return {
      valid: false,
      referencedFields: [],
      error: err?.message || "Invalid formula syntax.",
    };
  }
}

function evaluateTokens(
  tokens: Token[],
  context: Record<string, number | null | undefined>
): number | null {
  let pos = 0;

  function parseExpression(depth: number): number | null {
    if (depth > MAX_AST_DEPTH) {
      throw new Error("Formula nesting depth exceeded.");
    }
    let left = parseTerm(depth + 1);
    while (pos < tokens.length) {
      const tok = tokens[pos];
      if (tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
        pos++;
        const right = parseTerm(depth + 1);
        if (left === null || right === null) {
          left = null;
        } else {
          left = tok.value === "+" ? left + right : left - right;
        }
      } else {
        break;
      }
    }
    return left;
  }

  function parseTerm(depth: number): number | null {
    if (depth > MAX_AST_DEPTH) {
      throw new Error("Formula nesting depth exceeded.");
    }
    let left = parseFactor(depth + 1);
    while (pos < tokens.length) {
      const tok = tokens[pos];
      if (tok.type === "op" && (tok.value === "*" || tok.value === "/")) {
        pos++;
        const right = parseFactor(depth + 1);
        if (left === null || right === null) {
          left = null;
        } else if (tok.value === "*") {
          left = left * right;
        } else {
          left = right === 0 ? null : left / right;
        }
      } else {
        break;
      }
    }
    return left;
  }

  function parseFactor(depth: number): number | null {
    if (depth > MAX_AST_DEPTH) {
      throw new Error("Formula nesting depth exceeded.");
    }
    if (pos >= tokens.length) {
      throw new Error("Unexpected end of formula expression.");
    }

    const tok = tokens[pos];
    if (tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
      pos++;
      const operand = parseFactor(depth + 1);
      if (operand === null) return null;
      return tok.value === "-" ? -operand : operand;
    }

    if (tok.type === "number") {
      pos++;
      return tok.value;
    }

    if (tok.type === "ident") {
      pos++;
      const raw = context[tok.value];
      if (raw === null || raw === undefined || typeof raw !== "number" || !Number.isFinite(raw)) {
        return null;
      }
      return raw;
    }

    if (tok.type === "lparen") {
      pos++;
      const val = parseExpression(depth + 1);
      const close = tokens[pos];
      if (!close || close.type !== "rparen") {
        throw new Error("Unbalanced parentheses in formula.");
      }
      pos++;
      return val;
    }

    throw new Error("Unexpected token in formula.");
  }

  const result = parseExpression(0);
  if (pos !== tokens.length) {
    throw new Error("Unexpected trailing tokens in formula.");
  }

  if (result === null || !Number.isFinite(result)) {
    return null;
  }
  return Math.round(result * 10000) / 10000;
}

/**
 * Safely evaluates an arithmetic formula against a map of numeric field values.
 * Returns null if any referenced operand is missing or division by zero occurs.
 */
export function evaluateSafeFormula(
  expr: string,
  numericContext: Record<string, number | null | undefined>
): number | null {
  try {
    const tokens = tokenizeFormula(expr);
    return evaluateTokens(tokens, numericContext);
  } catch {
    return null;
  }
}

export function validateCustomFieldValue(
  def: Pick<CustomFieldDefinition, "fieldType" | "options" | "name"> & {
    isRequired?: boolean;
  },
  value: unknown
): { valid: boolean; normalized: unknown; error?: string } {
  if (value === null || value === undefined || value === "") {
    if (def.isRequired) {
      return {
        valid: false,
        normalized: null,
        error: `'${def.name}' is required.`,
      };
    }
    return { valid: true, normalized: null };
  }

  switch (def.fieldType) {
    case "formula":
      return {
        valid: false,
        normalized: null,
        error: `Formula field '${def.name}' is computed automatically and cannot be edited directly.`,
      };
    case "text":
      if (typeof value !== "string" || value.length > 500) {
        return { valid: false, normalized: null, error: `'${def.name}' must be text up to 500 chars.` };
      }
      return { valid: true, normalized: value.trim() };
    case "long_text":
      if (typeof value !== "string" || value.length > 10000) {
        return { valid: false, normalized: null, error: `'${def.name}' must be text up to 10,000 chars.` };
      }
      return { valid: true, normalized: value };
    case "number":
    case "currency": {
      const n = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(n)) {
        return { valid: false, normalized: null, error: `'${def.name}' must be a valid number.` };
      }
      return { valid: true, normalized: n };
    }
    case "checkbox":
      if (typeof value !== "boolean") {
        return { valid: false, normalized: null, error: `'${def.name}' must be a boolean.` };
      }
      return { valid: true, normalized: value };
    case "date": {
      if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
        return { valid: false, normalized: null, error: `'${def.name}' must be a valid ISO date.` };
      }
      return { valid: true, normalized: new Date(value).toISOString() };
    }
    case "dropdown":
      if (typeof value !== "string" || (def.options.length > 0 && !def.options.includes(value))) {
        return { valid: false, normalized: null, error: `'${def.name}' has an invalid option.` };
      }
      return { valid: true, normalized: value };
    case "multi_select":
      if (
        !Array.isArray(value) ||
        value.some(
          (v) => typeof v !== "string" || (def.options.length > 0 && !def.options.includes(v))
        )
      ) {
        return { valid: false, normalized: null, error: `'${def.name}' contains invalid selections.` };
      }
      return { valid: true, normalized: Array.from(new Set(value)) };
    case "user":
      if (
        typeof value !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
      ) {
        return { valid: false, normalized: null, error: `'${def.name}' must be a valid user UUID.` };
      }
      return { valid: true, normalized: value };
    case "url": {
      if (typeof value !== "string") {
        return { valid: false, normalized: null, error: `'${def.name}' must be a URL.` };
      }
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          return { valid: false, normalized: null, error: `'${def.name}' URL must use http or https.` };
        }
        return { valid: true, normalized: parsed.toString() };
      } catch {
        return { valid: false, normalized: null, error: `'${def.name}' is not a valid URL.` };
      }
    }
    default:
      return { valid: false, normalized: null, error: "Unsupported custom field type." };
  }
}
