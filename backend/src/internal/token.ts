// Sans dépendance à Prisma : importable avant la configuration de la base.
import crypto from "node:crypto";

export const MIN_INTERNAL_TOKEN_LENGTH = 32;

export function internalTokenMatches(expected: string | undefined, authorization: string | undefined) {
  const secret = (expected ?? "").trim();
  if (secret.length < MIN_INTERNAL_TOKEN_LENGTH) return false;
  const m = /^Bearer (.+)$/.exec(authorization ?? "");
  if (!m) return false;
  const sha = (s: string) => crypto.createHash("sha256").update(s).digest();
  return crypto.timingSafeEqual(sha(m[1].trim()), sha(secret));
}
