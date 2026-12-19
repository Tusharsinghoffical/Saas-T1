import * as dns from "dns/promises";
import * as net from "net";
import { ValidationError } from "@/shared/errors/domainErrors";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.goog",
  "169.254.169.254",
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    num = (num << 8) | n;
  }
  return num >>> 0;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase();
  if (!cleaned) return true;

  // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1)
  if (cleaned.startsWith("::ffff:")) {
    return isPrivateOrReservedIp(cleaned.slice(7));
  }

  if (net.isIPv4(cleaned)) {
    const n = ipv4ToInt(cleaned);
    if (n === null) return true;
    const first = (n >>> 24) & 0xff;
    const second = (n >>> 16) & 0xff;
    if (first === 0) return true; // 0.0.0.0/8
    if (first === 10) return true; // 10.0.0.0/8
    if (first === 100 && second >= 64 && second <= 127) return true; // 100.64.0.0/10 CGNAT
    if (first === 127) return true; // 127.0.0.0/8 loopback
    if (first === 169 && second === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (first === 172 && second >= 16 && second <= 31) return true; // 172.16.0.0/12
    if (first === 192 && second === 168) return true; // 192.168.0.0/16
    if (first >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(cleaned)) {
    if (cleaned === "::" || cleaned === "::1") return true;
    if (cleaned.startsWith("fc") || cleaned.startsWith("fd")) return true; // fc00::/7 ULA
    if (
      cleaned.startsWith("fe8") ||
      cleaned.startsWith("fe9") ||
      cleaned.startsWith("fea") ||
      cleaned.startsWith("feb")
    ) {
      return true; // fe80::/10 link-local
    }
    return false;
  }

  return true;
}

export function validateWebhookUrlStructure(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ValidationError("Invalid webhook URL format.");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ValidationError("Webhook URL must use HTTPS or HTTP.");
  }
  if (process.env.NODE_ENV === "production" && parsed.protocol !== "https:") {
    throw new ValidationError("Production webhook URLs must use HTTPS.");
  }
  if (parsed.username || parsed.password) {
    throw new ValidationError("Webhook URLs cannot embed credentials.");
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || BLOCKED_HOSTNAMES.has(host) || host.endsWith(".internal") || host.endsWith(".local")) {
    throw new ValidationError("Webhook hostname is blocked by SSRF policy.");
  }

  if (net.isIP(host) && isPrivateOrReservedIp(host)) {
    throw new ValidationError("Private, loopback, or metadata IP addresses are blocked by SSRF policy.");
  }

  return parsed;
}

async function resolveViaCloudflareDoh(host: string): Promise<Array<{ address: string }>> {
  const results: Array<{ address: string }> = [];
  for (const type of ["A", "AAAA"]) {
    const res = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
      { headers: { Accept: "application/dns-json" } }
    );
    if (!res.ok) continue;
    const json = (await res.json()) as { Answer?: Array<{ data?: string; type?: number }> };
    for (const ans of json.Answer ?? []) {
      if (ans.data && net.isIP(ans.data)) {
        results.push({ address: ans.data });
      }
    }
  }
  return results;
}

export async function assertSafeOutboundWebhookUrl(rawUrl: string): Promise<URL> {
  const parsed = validateWebhookUrlStructure(rawUrl);
  const host = parsed.hostname;
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new ValidationError("Target IP is blocked by SSRF policy.");
    }
    return parsed;
  }

  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch (err: any) {
    // Cloudflare Workers nodejs_compat may not implement dns.lookup in all isolate modes;
    // fall back to DNS-over-HTTPS while still failing closed on resolution errors.
    try {
      records = await resolveViaCloudflareDoh(host);
    } catch {
      throw new ValidationError(
        `Could not resolve webhook hostname '${host}' (${err?.code || "DNS_ERROR"}).`
      );
    }
  }

  if (!records || records.length === 0) {
    throw new ValidationError("Webhook hostname resolved to zero addresses.");
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new ValidationError(
        `DNS resolution for '${host}' returned a blocked private/internal IP.`
      );
    }
  }
  return parsed;
}
