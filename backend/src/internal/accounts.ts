import crypto from "node:crypto";
import { Router } from "express";
import { prisma } from "../db/prisma";
import { BOOTSTRAP_USER_ID, SYSTEM_CONFIG_ID } from "../auth/bootstrap";

/**
 * Liste des comptes pour le tableau de bord server-control, appelé directement
 * dans le cluster (Service jazzear-backend). Hors de /api : le nginx du
 * frontend ne la transmet jamais. En plus :
 * - désactivée (404) si INTERNAL_ACCOUNTS_TOKEN est absent ou trop court ;
 * - jeton Bearer comparé en temps constant ;
 * - requête passée par un proxy (X-Forwarded-For / X-Real-IP) refusée.
 * Aucun secret (hash, sessionVersion) n'est renvoyé.
 */
export const MIN_INTERNAL_TOKEN_LENGTH = 32;

export function internalTokenMatches(expected: string | undefined, authorization: string | undefined) {
  const secret = (expected ?? "").trim();
  if (secret.length < MIN_INTERNAL_TOKEN_LENGTH) return false;
  const m = /^Bearer (.+)$/.exec(authorization ?? "");
  if (!m) return false;
  const sha = (s: string) => crypto.createHash("sha256").update(s).digest();
  return crypto.timingSafeEqual(sha(m[1].trim()), sha(secret));
}

export const internalRouter = Router();

internalRouter.get("/accounts", async (req, res) => {
  const proxied = Boolean(req.headers["x-forwarded-for"] || req.headers["x-real-ip"]);
  if (proxied || !internalTokenMatches(process.env.INTERNAL_ACCOUNTS_TOKEN, req.headers.authorization)) {
    return res.status(404).json({ error: "not_found" });
  }
  const [cfg, users] = await Promise.all([
    prisma.systemConfig.findUnique({ where: { id: SYSTEM_CONFIG_ID }, select: { authEnabled: true } }),
    prisma.user.findMany({
      // Le compte réservé n'apparaît pas tant qu'il n'a pas été réclamé (comme /api/admin/users).
      where: { NOT: { id: BOOTSTRAP_USER_ID, isActive: false, passwordHash: "" } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true, email: true, name: true, role: true, isActive: true, lastLoginAt: true, createdAt: true,
        progress: { select: { xp: true, sessions: true, seconds: true, updatedAt: true } },
      },
    }),
  ]);
  res.set("Cache-Control", "no-store").json({
    authEnabled: cfg?.authEnabled ?? null,
    accounts: users.map((u) => ({
      id: u.id,
      name: u.name,
      username: null,
      email: u.email,
      role: u.role,
      active: u.isActive,
      createdAt: u.createdAt,
      lastSeenAt: [u.lastLoginAt, u.progress?.updatedAt].filter(Boolean).sort((a, b) => +b! - +a!)[0] ?? null,
      providers: [],
      stats: u.progress ? { xp: u.progress.xp, sessions: u.progress.sessions, minutes: Math.round(u.progress.seconds / 60) } : {},
    })),
  });
});
