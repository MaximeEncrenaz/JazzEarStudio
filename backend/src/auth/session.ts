import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import { config } from "../config";
import { prisma } from "../db/prisma";

export const SESSION_COOKIE = "jazzear_session";
const BCRYPT_ROUNDS = 12;

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: string;
  mustResetPassword: boolean;
};

declare module "express-serve-static-core" {
  interface Request {
    user?: SessionUser;
  }
}

export const hashPassword = (pw: string) => bcrypt.hash(pw, BCRYPT_ROUNDS);
export const checkPassword = (pw: string, hash: string) => (hash ? bcrypt.compare(pw, hash) : Promise.resolve(false));

const cookieOptions = (req: Request) => ({
  httpOnly: true,
  secure: req.secure, // vrai derrière Traefik grâce à trust proxy + X-Forwarded-Proto
  sameSite: "lax" as const,
  path: "/",
});

export function openSession(req: Request, res: Response, user: { id: string; sessionVersion: number }) {
  const token = jwt.sign({ sub: user.id, sv: user.sessionVersion }, config.jwtSecret, {
    algorithm: "HS256",
    expiresIn: `${config.sessionTtlDays}d`,
  });
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(req), maxAge: config.sessionTtlDays * 864e5 });
}

export const closeSession = (req: Request, res: Response) => res.clearCookie(SESSION_COOKIE, cookieOptions(req));

const readCookie = (req: Request, name: string): string | null => {
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
};

/** Charge l'utilisateur de la session (s'il est actif et que la session n'est pas révoquée). */
export async function loadSession(req: Request, _res: Response, next: NextFunction) {
  const token = readCookie(req, SESSION_COOKIE);
  if (token) {
    try {
      const p = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] }) as { sub?: string; sv?: number };
      if (p.sub) {
        const u = await prisma.user.findUnique({
          where: { id: p.sub },
          select: { id: true, email: true, name: true, role: true, isActive: true, mustResetPassword: true, sessionVersion: true },
        });
        if (u && u.isActive && u.sessionVersion === p.sv) {
          req.user = { id: u.id, email: u.email, name: u.name, role: u.role, mustResetPassword: u.mustResetPassword };
        }
      }
    } catch {
      /* jeton invalide ou expiré : visiteur anonyme */
    }
  }
  next();
}

/**
 * Protection CSRF : le cookie est SameSite=Lax et toute requête qui modifie
 * quelque chose doit porter l'en-tête X-Requested-With (impossible à poser
 * depuis un formulaire d'un autre site sans pré-vol CORS, que l'on n'autorise pas).
 */
export function requireCsrfHeader(req: Request, res: Response, next: NextFunction) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  if (req.get("x-requested-with") !== "JazzEar") {
    return res.status(403).json({ error: "csrf", message: "En-tête X-Requested-With manquant" });
  }
  next();
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "unauthenticated", message: "Connexion requise" });
  next();
}

/** Utilisateur connecté qui n'a pas de mot de passe provisoire à changer. */
export function requireReadyUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "unauthenticated", message: "Connexion requise" });
  if (req.user.mustResetPassword) {
    return res.status(403).json({ error: "password_reset_required", message: "Change ton mot de passe provisoire" });
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "unauthenticated", message: "Connexion requise" });
  if (req.user.role !== "ADMIN" || req.user.mustResetPassword) {
    return res.status(403).json({ error: "forbidden", message: "Réservé aux administrateurs" });
  }
  next();
}

export const publicUser = (u: SessionUser) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  mustResetPassword: u.mustResetPassword,
});
