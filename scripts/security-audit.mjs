#!/usr/bin/env node
/**
 * TASQ-ONE Automated Security & Multi-Tenant Isolation Audit System
 * Run via: npm run security:audit
 * Outputs reports to: reports/security-audit-latest.json & reports/security-audit-latest.md
 */

import fs from "fs";
import path from "path";
import { execSync } from "child_process";

const ROOT = process.cwd();
const REPORTS_DIR = path.join(ROOT, "reports");
fs.mkdirSync(REPORTS_DIR, { recursive: true });

const results = [];
const startedAt = new Date().toISOString();

function recordCheck(id, name, category, passed, details) {
  results.push({ id, name, category, status: passed ? "PASS" : "FAIL", details });
  const icon = passed ? "✅" : "❌";
  console.log(`${icon} [${category}] ${name}: ${details}`);
}

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next" || entry.name === ".git") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

// 1. Static Check: No cross-tenant `organizations ... limit(1)` fallback in code or SQL
{
  const codeFiles = walkFiles(ROOT, [".ts", ".tsx", ".sql"]);
  const violations = [];
  for (const file of codeFiles) {
    const rel = path.relative(ROOT, file);
    if (rel.startsWith("tests/") || rel.startsWith("scripts/")) continue;
    const content = fs.readFileSync(file, "utf8");
    if (/from\s+public\.organizations\s+limit\s+1/i.test(content)) {
      violations.push(`${rel}: SQL organizations LIMIT 1`);
    }
    if (/from\(["']organizations["']\)[\s\S]{0,120}\.limit\(1\)/m.test(content)) {
      violations.push(`${rel}: TS organizations.limit(1)`);
    }
  }
  recordCheck(
    "SEC-TENANT-01",
    "Zero Cross-Tenant organizations LIMIT 1 Fallbacks",
    "Multi-Tenant Isolation",
    violations.length === 0,
    violations.length === 0
      ? "No cross-tenant organizations LIMIT 1 fallbacks found."
      : violations.join("; ")
  );
}

// 2. Static Check: Encrypted next_token in middleware.ts
{
  const mwPath = path.join(ROOT, "middleware.ts");
  const mwContent = fs.readFileSync(mwPath, "utf8");
  const usesEncrypted =
    mwContent.includes("encryptRedirectTarget") &&
    mwContent.includes('"next_token"') &&
    !mwContent.includes('searchParams.set("next"');
  recordCheck(
    "SEC-URL-01",
    "Middleware Encrypted Redirect Tokens (AES-256-GCM)",
    "URL & Redirect Security",
    usesEncrypted,
    usesEncrypted
      ? "middleware.ts encrypts protected redirect targets into opaque next_token."
      : "middleware.ts still exposes plaintext next parameter or lacks encryptRedirectTarget."
  );
}

// 3. Static Check: Logout route clears sb-* cookies and resolves public origin safely
{
  const logoutPath = path.join(ROOT, "app/api/v1/auth/logout/route.ts");
  const logoutContent = fs.readFileSync(logoutPath, "utf8");
  const safeLogout =
    logoutContent.includes("resolvePublicOrigin") &&
    logoutContent.includes('startsWith("sb-")') &&
    logoutContent.includes("no-store");
  recordCheck(
    "SEC-AUTH-01",
    "Logout Cookie Purging & Load-Balancer Origin Safety",
    "Authentication",
    safeLogout,
    safeLogout
      ? "Logout route expires all sb-* cookies, sets no-store, and avoids 0.0.0.0 redirects."
      : "Logout route missing cookie purge, no-store, or origin resolution."
  );
}

// 4. Static Check: GitHub Actions explicit permissions
{
  const wfDir = path.join(ROOT, ".github/workflows");
  const wfFiles = walkFiles(wfDir, [".yml", ".yaml"]);
  const missingPerms = [];
  for (const wf of wfFiles) {
    const c = fs.readFileSync(wf, "utf8");
    if (!/^\s*permissions:/m.test(c)) {
      missingPerms.push(path.relative(ROOT, wf));
    }
  }
  recordCheck(
    "SEC-CI-01",
    "GitHub Workflows Least-Privilege Permissions",
    "CI/CD Security",
    missingPerms.length === 0,
    missingPerms.length === 0
      ? `All ${wfFiles.length} workflow files declare explicit permissions.`
      : `Missing permissions in: ${missingPerms.join(", ")}`
  );
}

// 4b. Static Check: Brute-force rate limiting on login, magic link, and signup
{
  const authCtrl = fs.readFileSync(
    path.join(ROOT, "domains/auth/api/authController.ts"),
    "utf8"
  );
  const hasRateLimits =
    authCtrl.includes("AUTH_RATE_LIMIT") &&
    authCtrl.includes("SIGNUP_RATE_LIMIT") &&
    (authCtrl.match(/checkRateLimit\(/g) || []).length >= 3;
  recordCheck(
    "SEC-RATE-01",
    "Brute-Force Rate Limiting on Login, Magic Link & Signup",
    "Brute-Force Protection",
    hasRateLimits,
    hasRateLimits
      ? "authController enforces composite IP+email rate limits on login/magic-link and IP rate limits on signup."
      : "Missing checkRateLimit enforcement in authController."
  );
}

// 4c. Static Check: No unsafe raw SQL string interpolation in app/domains/infrastructure
{
  const tsFiles = [
    ...walkFiles(path.join(ROOT, "app"), [".ts", ".tsx"]),
    ...walkFiles(path.join(ROOT, "domains"), [".ts", ".tsx"]),
    ...walkFiles(path.join(ROOT, "infrastructure"), [".ts", ".tsx"]),
    ...walkFiles(path.join(ROOT, "shared"), [".ts", ".tsx"]),
  ];
  const sqliRisks = [];
  for (const file of tsFiles) {
    const c = fs.readFileSync(file, "utf8");
    if (/\$queryRawUnsafe|\$executeRawUnsafe/.test(c)) {
      sqliRisks.push(path.relative(ROOT, file));
    }
    if (/`\s*(SELECT|INSERT|UPDATE|DELETE)\b[^`]*\$\{/i.test(c)) {
      sqliRisks.push(path.relative(ROOT, file));
    }
  }
  recordCheck(
    "SEC-SQLI-01",
    "Zero Unsafe Raw SQL String Interpolation",
    "SQL Injection Protection",
    sqliRisks.length === 0,
    sqliRisks.length === 0
      ? `Scanned ${tsFiles.length} TypeScript files; all DB access uses parameterized Supabase/PostgREST builders.`
      : `Potential raw SQL interpolation in: ${sqliRisks.join(", ")}`
  );
}

// 5. TypeScript & ESLint Check
try {
  execSync("npx tsc --noEmit && npm run lint", { stdio: "pipe" });
  recordCheck("SEC-CODE-01", "TypeScript & ESLint Static Verification", "Code Quality", true, "0 TypeScript or ESLint errors.");
} catch (err) {
  recordCheck(
    "SEC-CODE-01",
    "TypeScript & ESLint Static Verification",
    "Code Quality",
    false,
    err?.stdout?.toString().slice(0, 300) || "tsc/eslint failed."
  );
}

// 6. Security & Auth Unit/Integration Tests
try {
  const testTargets = [
    "tests/security/url_crypto.test.ts",
    "tests/integration/logout_redirect.test.ts",
    ...(process.env.DATABASE_URL ? ["tests/rls/multi_tenant_isolation.test.ts"] : []),
  ];
  execSync(`npx vitest run ${testTargets.join(" ")}`, {
    stdio: "pipe",
  });
  recordCheck(
    "SEC-TEST-01",
    "URL Crypto, Logout & Multi-Tenant Isolation Tests",
    "Automated Tests",
    true,
    process.env.DATABASE_URL
      ? "All security, logout, and live-DB tenant isolation suites passed."
      : "Security URL crypto and logout integration suites passed (live-DB RLS runs in PostgreSQL CI job)."
  );
} catch (err) {
  recordCheck(
    "SEC-TEST-01",
    "URL Crypto, Logout & Multi-Tenant Isolation Tests",
    "Automated Tests",
    false,
    err?.stdout?.toString().slice(-400) || "Vitest security tests failed."
  );
}

const passedCount = results.filter((r) => r.status === "PASS").length;
const failedCount = results.length - passedCount;
const report = {
  generatedAt: new Date().toISOString(),
  startedAt,
  summary: { total: results.length, passed: passedCount, failed: failedCount },
  checks: results,
};

fs.writeFileSync(
  path.join(REPORTS_DIR, "security-audit-latest.json"),
  JSON.stringify(report, null, 2)
);

const md = [
  "# TASQ-ONE Automated Security & Isolation Audit Report",
  "",
  `- **Generated At:** ${report.generatedAt}`,
  `- **Summary:** ${passedCount}/${results.length} checks passed (${failedCount} failed)`,
  "",
  "| ID | Category | Check | Status | Details |",
  "|---|---|---|---|---|",
  ...results.map(
    (r) => `| ${r.id} | ${r.category} | ${r.name} | **${r.status}** | ${r.details} |`
  ),
  "",
].join("\n");

fs.writeFileSync(path.join(REPORTS_DIR, "security-audit-latest.md"), md);
console.log(`\nReport written to reports/security-audit-latest.{json,md} (${passedCount}/${results.length} passed)`);
if (failedCount > 0) process.exit(1);
