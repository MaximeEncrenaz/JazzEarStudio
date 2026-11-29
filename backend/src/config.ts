import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import "dotenv/config";

export type AuthMode = "local" | "disabled";

const int = (name: string, fallback: number): number => {
  const v = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

// Chemin SQLite relatif → absolu (relatif au dossier backend/), comme scripts/prisma.cjs.
export const resolveDatabaseUrl = (raw = process.env.DATABASE_URL || "file:./data/dev.db"): string => {
  if (!raw.startsWith("file:")) return raw;
  const q = raw.indexOf("?");
  const file = raw.slice(5, q === -1 ? undefined : q);
  const abs = path.isAbsolute(file) ? file : path.resolve(__dirname, "..", file);
  return "file:" + abs + (q === -1 ? "" : raw.slice(q));
};

const authMode = (): AuthMode => {
  const v = (process.env.AUTH_MODE || "local").trim();
  if (v !== "local" && v !== "disabled") {
    throw new Error(`AUTH_MODE doit valoir 'local' ou 'disabled' (reçu '${v}')`);
  }
  return v;
};

const jwtSecret = (): string => {
  const s = process.env.JWT_SECRET?.trim();
  if (s) return s;
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET manquant (l'entrypoint Docker le génère et le persiste)");
  }
  // Développement : secret persistant à côté de la base locale.
  const file = path.resolve(__dirname, "..", "data", ".jwt_secret");
  if (fs.existsSync(file)) return fs.readFileSync(file, "utf8").trim();
  const generated = crypto.randomBytes(32).toString("hex");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, generated, { mode: 0o600 });
  return generated;
};

process.env.DATABASE_URL = resolveDatabaseUrl();

export const config = {
  port: int("PORT", 8000),
  nodeEnv: process.env.NODE_ENV || "development",
  databaseUrl: process.env.DATABASE_URL,
  authMode: authMode(),
  jwtSecret: jwtSecret(),
  sessionTtlDays: int("SESSION_TTL_DAYS", 30),
  passwordMinLength: int("PASSWORD_MIN_LENGTH", 12),
  bootstrapCodeTtlMs: int("BOOTSTRAP_SETUP_CODE_TTL_MS", 15 * 60 * 1000),
  bootstrapCodeMaxAttempts: int("BOOTSTRAP_SETUP_CODE_MAX_ATTEMPTS", 10),
  authRateLimitMax: int("AUTH_RATE_LIMIT_MAX", 20),
  authRateLimitWindowMs: int("AUTH_RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
  backupSchedule: (process.env.BACKUP_SCHEDULE ?? "").trim(),
  backupDir: process.env.BACKUP_DIR || path.resolve(__dirname, "..", "data", "backups"),
  backupRetentionDays: int("BACKUP_RETENTION_DAYS", 14),
  // Traefik puis nginx, tous deux sur des adresses privées du cluster.
  trustProxy: process.env.TRUST_PROXY || "loopback, linklocal, uniquelocal",
};

export const authEnabledByMode = (mode: AuthMode) => mode === "local";
