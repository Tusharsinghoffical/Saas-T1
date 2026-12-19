import { describe, expect, it } from "vitest";
import {
  decryptRedirectTarget,
  encryptRedirectTarget,
  sanitizeInternalPath,
} from "@/lib/security/urlCrypto";

describe("URL Encryption & Open-Redirect Protection", () => {
  it("encrypts and decrypts a valid internal path with AES-256-GCM", async () => {
    const token = await encryptRedirectTarget("/employee/chat?room=general");
    expect(token).not.toContain("employee");
    expect(token).not.toContain("/");
    const decrypted = await decryptRedirectTarget(token);
    expect(decrypted).toBe("/employee/chat?room=general");
  });

  it("fails closed when the encrypted token is tampered with", async () => {
    const token = await encryptRedirectTarget("/admin/dashboard");
    const tampered =
      token.slice(0, -4) + (token.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect(await decryptRedirectTarget(tampered)).toBeNull();
  });

  it("fails closed when the token is expired", async () => {
    const expired = await encryptRedirectTarget("/admin/dashboard", -10);
    expect(await decryptRedirectTarget(expired)).toBeNull();
  });

  it("blocks open-redirect and path-injection payloads", () => {
    const attacks = [
      "//evil.com",
      "https://evil.com/phish",
      "http://127.0.0.1:8080",
      "/\\evil.com",
      "javascript:alert(1)",
      "/admin/../../etc/passwd",
      "/%2f%2fevil.com",
      "/user@evil.com",
      "/path\r\nSet-Cookie: a=b",
    ];
    for (const payload of attacks) {
      expect(sanitizeInternalPath(payload, "/login")).toBe("/login");
    }
    expect(sanitizeInternalPath("/manager/projects/123", "/login")).toBe(
      "/manager/projects/123"
    );
  });
});
