// Convention « admin-premiere-connexion » : pas de compte par défaut, le premier
// admin recopie un code à usage unique écrit dans les logs du backend.
import crypto from "node:crypto";
import type { PrismaClient } from "../generated/client";
import { authEnabledByMode, type AuthMode } from "../config";

export const BOOTSTRAP_USER_ID = "bootstrap-admin";
export const SYSTEM_CONFIG_ID = "default";
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export type IssueReason = "startup" | "bootstrap_register_reissue";

export const normalizeSetupCode = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
const hash = (normalized: string) => crypto.createHash("sha256").update(normalized, "utf8").digest("hex");

const generate = () => {
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[crypto.randomInt(0, ALPHABET.length)];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
};

/** Crée (si besoin) la ligne SystemConfig et le compte réservé inactif. */
export async function ensureBootstrapState(prisma: PrismaClient, authMode: AuthMode): Promise<void> {
  await prisma.systemConfig.upsert({
    where: { id: SYSTEM_CONFIG_ID },
    update: { authEnabled: authEnabledByMode(authMode) },
    create: { id: SYSTEM_CONFIG_ID, authEnabled: authEnabledByMode(authMode) },
  });
  const existing = await prisma.user.findUnique({ where: { id: BOOTSTRAP_USER_ID }, select: { id: true } });
  if (!existing) {
    await prisma.user.create({
      data: {
        id: BOOTSTRAP_USER_ID,
        email: "bootstrap@jazzear.local",
        name: "Administrateur",
        role: "ADMIN",
        isActive: false,
        passwordHash: "",
      },
    });
  }
}

/** Vrai si l'auth est active, que le compte réservé est inactif et qu'aucun utilisateur n'est actif. */
export async function isBootstrapRequired(prisma: PrismaClient, authMode: AuthMode): Promise<boolean> {
  if (!authEnabledByMode(authMode)) return false;
  const [cfg, reserved, active] = await Promise.all([
    prisma.systemConfig.findUnique({ where: { id: SYSTEM_CONFIG_ID }, select: { authEnabled: true } }),
    prisma.user.findUnique({ where: { id: BOOTSTRAP_USER_ID }, select: { isActive: true } }),
    prisma.user.count({ where: { isActive: true } }),
  ]);
  return Boolean(cfg?.authEnabled) && reserved?.isActive === false && active === 0;
}

export async function issueSetupCodeIfRequired(
  prisma: PrismaClient,
  opts: { authMode: AuthMode; ttlMs: number; reason: IssueReason },
): Promise<{ issued: boolean; code?: string; expiresAt?: Date }> {
  if (!(await isBootstrapRequired(prisma, opts.authMode))) return { issued: false };
  const code = generate();
  const expiresAt = new Date(Date.now() + opts.ttlMs);
  await prisma.systemConfig.update({
    where: { id: SYSTEM_CONFIG_ID },
    data: {
      bootstrapSetupCodeHash: hash(normalizeSetupCode(code)),
      bootstrapSetupCodeIssuedAt: new Date(),
      bootstrapSetupCodeExpiresAt: expiresAt,
      bootstrapSetupCodeFailedAttempts: 0,
    },
  });
  console.log(
    `[BOOTSTRAP SETUP] One-time admin setup code (${opts.reason}): ${code} (expires ${expiresAt.toISOString()})`,
  );
  return { issued: true, code, expiresAt };
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: "missing" | "unavailable" | "expired" | "invalid" | "locked" };

export async function verifySetupCode(
  prisma: PrismaClient,
  provided: string | undefined,
  maxAttempts: number,
): Promise<VerifyResult> {
  const cfg = await prisma.systemConfig.findUnique({
    where: { id: SYSTEM_CONFIG_ID },
    select: {
      bootstrapSetupCodeHash: true,
      bootstrapSetupCodeExpiresAt: true,
      bootstrapSetupCodeFailedAttempts: true,
    },
  });
  if (!cfg?.bootstrapSetupCodeHash || !cfg.bootstrapSetupCodeExpiresAt) return { ok: false, reason: "unavailable" };
  if (new Date() > cfg.bootstrapSetupCodeExpiresAt) return { ok: false, reason: "expired" };
  if (cfg.bootstrapSetupCodeFailedAttempts >= maxAttempts) return { ok: false, reason: "locked" };
  if (!provided || !provided.trim()) return { ok: false, reason: "missing" };

  const expected = Buffer.from(cfg.bootstrapSetupCodeHash, "hex");
  const actual = Buffer.from(hash(normalizeSetupCode(provided)), "hex");
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    await prisma.systemConfig.update({
      where: { id: SYSTEM_CONFIG_ID },
      data: { bootstrapSetupCodeFailedAttempts: { increment: 1 } },
    });
    return { ok: false, reason: "invalid" };
  }
  await clearSetupCode(prisma);
  return { ok: true };
}

export const clearSetupCode = (prisma: PrismaClient) =>
  prisma.systemConfig.update({
    where: { id: SYSTEM_CONFIG_ID },
    data: {
      bootstrapSetupCodeHash: null,
      bootstrapSetupCodeIssuedAt: null,
      bootstrapSetupCodeExpiresAt: null,
      bootstrapSetupCodeFailedAttempts: 0,
    },
  });
