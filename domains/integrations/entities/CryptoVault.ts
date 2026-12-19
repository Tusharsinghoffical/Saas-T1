import * as crypto from "crypto";

function deriveVaultKey(): Buffer {
  const secret =
    process.env.INTEGRATIONS_ENCRYPTION_KEY ||
    process.env.CRON_SECRET ||
    "tasq-one-dev-only-ephemeral-key";
  return crypto.createHash("sha256").update(secret).digest();
}

export function encryptSecret(plaintext: string): string {
  const key = deriveVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecret(ciphertext: string): string {
  const parts = ciphertext.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted secret format.");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = deriveVaultKey();
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivB64, "base64")
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function hashToken(token: string): string {
  return crypto
    .scryptSync(token, "tasq-one-token-salt-v1", 32, { N: 16384, r: 8, p: 1 })
    .toString("hex");
}

export function generateScopedApiKey(): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const random = crypto.randomBytes(24).toString("hex");
  const rawKey = `tq_live_${random}`;
  return {
    rawKey,
    keyPrefix: rawKey.slice(0, 14),
    keyHash: hashToken(rawKey),
  };
}

export function signWebhookPayload(secret: string, bodyJson: string): string {
  const hmac = crypto.createHmac("sha256", secret).update(bodyJson).digest("hex");
  return `sha256=${hmac}`;
}

export function verifyWebhookSignature(
  secret: string,
  bodyJson: string,
  providedHeader: string
): boolean {
  const expected = signWebhookPayload(secret, bodyJson);
  if (expected.length !== providedHeader.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(expected),
    Buffer.from(providedHeader)
  );
}
