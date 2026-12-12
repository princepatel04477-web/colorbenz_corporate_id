import crypto from "node:crypto";

export function generateOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString("base64url");
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/** Constant-time comparison. An empty expected secret never matches. */
export function secretsMatch(given: string, expected: string): boolean {
  if (!expected) return false;
  return crypto.timingSafeEqual(
    crypto.createHash("sha256").update(given, "utf8").digest(),
    crypto.createHash("sha256").update(expected, "utf8").digest()
  );
}
