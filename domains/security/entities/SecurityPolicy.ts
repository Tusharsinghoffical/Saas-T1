/**
 * Pure Domain Entity: Enterprise Security Policies, TOTP MFA, Custom Roles & IPv4 CIDR Allowlist
 */
import crypto from "crypto";

export const PERMISSION_MATRIX = [
  "tasks.create",
  "tasks.edit",
  "tasks.delete",
  "projects.manage",
  "sprints.manage",
  "docs.manage",
  "reports.export",
  "chat.moderate",
  "automation.manage",
  "security.view_audit",
] as const;

export type GranularPermission = (typeof PERMISSION_MATRIX)[number];

export interface CustomRoleRecord {
  id: string;
  orgId: string;
  name: string;
  baseRole: "manager" | "employee";
  permissions: GranularPermission[];
  createdAt: string;
}

export interface OrgSecurityPolicyRecord {
  orgId: string;
  requireMfa: boolean;
  sessionTimeoutMinutes: number;
  ipAllowlistCidrs: string[];
  dataRetentionDays: number;
  guestMaxExpiryDays: number;
  ssoConfig: {
    googleEnabled?: boolean;
    microsoftEnabled?: boolean;
    samlEntityId?: string;
    scimEnabled?: boolean;
  };
  updatedAt: string;
}

export function validateCustomPermissions(perms: string[]): GranularPermission[] {
  const allowed = new Set<string>(PERMISSION_MATRIX);
  const unique = new Set<GranularPermission>();
  for (const p of perms) {
    if (!allowed.has(p)) {
      throw new Error(`Unsupported permission: ${p}`);
    }
    unique.add(p as GranularPermission);
  }
  return Array.from(unique);
}

// ---------------------------------------------------------------------------
// IPv4 / CIDR Allowlist Validation & Matching
// ---------------------------------------------------------------------------

function parseIpv4ToUint32(ip: string): number | null {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const oct = Number(p);
    if (oct < 0 || oct > 255) return null;
    num = (num << 8) | oct;
  }
  return num >>> 0;
}

export function isValidIpv4Cidr(cidr: string): boolean {
  const [ipPart, maskPart] = cidr.trim().split("/");
  if (!ipPart || parseIpv4ToUint32(ipPart) === null) return false;
  if (maskPart === undefined) return true;
  if (!/^\d{1,2}$/.test(maskPart)) return false;
  const prefix = Number(maskPart);
  return prefix >= 0 && prefix <= 32;
}

export function isIpAllowedByCidrs(clientIp: string, cidrs: string[]): boolean {
  if (cidrs.length === 0) return true;
  const clientInt = parseIpv4ToUint32(clientIp);
  if (clientInt === null) return false; // Fail closed on malformed/missing IP when allowlist is active

  for (const rawCidr of cidrs) {
    const [ipPart, maskPart] = rawCidr.trim().split("/");
    const netInt = parseIpv4ToUint32(ipPart);
    if (netInt === null) continue;
    const prefix = maskPart === undefined ? 32 : Number(maskPart);
    if (!Number.isFinite(prefix) || prefix < 0 || prefix > 32) continue;
    const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
    if ((clientInt & mask) === (netInt & mask)) {
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// RFC 6238 TOTP & Recovery Codes
// ---------------------------------------------------------------------------

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateTotpSecretBase32(byteLength: number = 20): string {
  const bytes = crypto.randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

function decodeBase32(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function computeTotpCode(secretBase32: string, timestampMs: number = Date.now(), stepSec: number = 30): string {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / stepSec);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

export function verifyTotpCode(
  secretBase32: string,
  code: string,
  timestampMs: number = Date.now(),
  windowSteps: number = 1
): boolean {
  const cleanCode = code.trim();
  if (!/^\d{6}$/.test(cleanCode)) return false;
  for (let w = -windowSteps; w <= windowSteps; w++) {
    const candidate = computeTotpCode(secretBase32, timestampMs + w * 30_000);
    if (
      candidate.length === cleanCode.length &&
      crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(cleanCode))
    ) {
      return true;
    }
  }
  return false;
}

export function generateRecoveryCodes(count: number = 8): string[] {
  return Array.from({ length: count }, () =>
    crypto.randomBytes(5).toString("hex").toUpperCase()
  );
}

export function hashRecoveryCode(code: string): string {
  return crypto.createHash("sha256").update(code.trim().toUpperCase(), "utf8").digest("hex");
}

export function formatAuditLogsCsv(
  rows: Array<{ id: string; actor_id: string; action: string; entity: string; entity_id: string | null; created_at: string }>
): string {
  const escapeCell = (val: string | null | undefined) => {
    const str = String(val ?? "");
    const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };
  const header = ["id", "actor_id", "action", "entity", "entity_id", "created_at"].join(",");
  const lines = rows.map((r) =>
    [r.id, r.actor_id, r.action, r.entity, r.entity_id, r.created_at].map(escapeCell).join(",")
  );
  return [header, ...lines].join("\n");
}
