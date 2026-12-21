/**
 * AES-256-GCM authenticated URL & redirect-target encryption (Edge + Node compatible).
 * Prevents open-redirect, path injection, and parameter tampering on ?next_token=...
 */

const SAFE_PATH_REGEX = /^\/[a-zA-Z0-9\-._~/?=&%#]*$/;

export function sanitizeInternalPath(
  rawPath: string | null | undefined,
  fallback: string = "/employee/dashboard"
): string {
  if (!rawPath || typeof rawPath !== "string") return fallback;
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > 512) return fallback;

  // Reject control chars, backslashes, protocol-relative, schemes, or @
  if (
    /[\x00-\x1f\x7f\\@]/.test(trimmed) ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("://") ||
    trimmed.includes("..")
  ) {
    return fallback;
  }

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return fallback;
  }

  if (
    /[\x00-\x1f\x7f\\@]/.test(decoded) ||
    !decoded.startsWith("/") ||
    decoded.startsWith("//") ||
    decoded.includes("://") ||
    decoded.includes("..")
  ) {
    return fallback;
  }

  if (!SAFE_PATH_REGEX.test(trimmed)) return fallback;
  return trimmed;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): Uint8Array {
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  const binary = atob(b64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getAesGcmKey(): Promise<CryptoKey> {
  const secret =
    process.env.URL_ENCRYPTION_SECRET ||
    process.env.INTEGRATIONS_ENCRYPTION_KEY ||
    process.env.CRON_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "tasq-one-url-crypto-fallback-key";

  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret)
  );
  return crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

export async function encryptRedirectTarget(
  rawPath: string,
  ttlSeconds: number = 1800
): Promise<string> {
  const safePath = sanitizeInternalPath(rawPath, "/employee/dashboard");
  const key = await getAesGcmKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = JSON.stringify({
    p: safePath,
    e: Date.now() + ttlSeconds * 1000,
  });
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      new TextEncoder().encode(payload)
    )
  );
  const combined = new Uint8Array(iv.length + ciphertext.length);
  combined.set(iv, 0);
  combined.set(ciphertext, iv.length);
  return toBase64Url(combined);
}

export async function decryptRedirectTarget(
  token: string | null | undefined
): Promise<string | null> {
  if (!token || typeof token !== "string" || token.length > 1024) {
    return null;
  }
  try {
    const combined = fromBase64Url(token);
    if (combined.length <= 28) return null; // 12-byte IV + 16-byte GCM tag minimum
    const iv = combined.slice(0, 12);
    const ciphertext = combined.slice(12);
    const key = await getAesGcmKey();
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      ciphertext
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as {
      p?: unknown;
      e?: unknown;
    };
    if (typeof parsed.e !== "number" || parsed.e < Date.now()) {
      return null;
    }
    if (typeof parsed.p !== "string") return null;
    const safe = sanitizeInternalPath(parsed.p, "");
    return safe || null;
  } catch {
    return null;
  }
}

export async function encryptStringToken(
  value: string,
  ttlSeconds: number = 1800
): Promise<string> {
  const key = await getAesGcmKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = JSON.stringify({
    v: value,
    e: Date.now() + ttlSeconds * 1000,
  });
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      new TextEncoder().encode(payload)
    )
  );
  const combined = new Uint8Array(iv.length + ciphertext.length);
  combined.set(iv, 0);
  combined.set(ciphertext, iv.length);
  return toBase64Url(combined);
}

export async function decryptStringToken(
  token: string | null | undefined
): Promise<string | null> {
  if (!token || typeof token !== "string" || token.length > 1024) {
    return null;
  }
  try {
    const combined = fromBase64Url(token);
    if (combined.length <= 28) return null;
    const iv = combined.slice(0, 12);
    const ciphertext = combined.slice(12);
    const key = await getAesGcmKey();
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      ciphertext
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as {
      v?: unknown;
      e?: unknown;
    };
    if (typeof parsed.e !== "number" || parsed.e < Date.now()) {
      return null;
    }
    return typeof parsed.v === "string" ? parsed.v : null;
  } catch {
    return null;
  }
}
