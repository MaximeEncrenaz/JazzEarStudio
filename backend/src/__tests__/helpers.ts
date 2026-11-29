// Base SQLite temporaire par fichier de test : migrations jouées avant, fichier
// supprimé après. Pas de Prisma simulé.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Express } from "express";
import request from "supertest";

const root = path.resolve(__dirname, "../..");

export async function setupTestApp() {
  const id = crypto.randomBytes(6).toString("hex");
  const dir = path.join(root, "data", "test");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `test-${id}.db`);
  process.env.DATABASE_URL = `file:${file}`;
  process.env.BACKUP_DIR = path.join(dir, `backups-${id}`);
  execFileSync(process.execPath, [path.join(root, "scripts", "prisma.cjs"), "migrate", "deploy"], {
    cwd: root,
    env: process.env,
    stdio: "pipe",
  });

  const { prisma } = await import("../db/prisma");
  const { config } = await import("../config");
  const { ensureBootstrapState, issueSetupCodeIfRequired } = await import("../auth/bootstrap");
  const { createApp } = await import("../app");
  await ensureBootstrapState(prisma, config.authMode);
  const app = createApp();

  const cleanup = async () => {
    await prisma.$disconnect();
    for (const f of [file, `${file}-wal`, `${file}-shm`, `${file}-journal`]) fs.rmSync(f, { force: true });
    fs.rmSync(process.env.BACKUP_DIR!, { recursive: true, force: true });
  };
  const issueCode = async () => {
    const r = await issueSetupCodeIfRequired(prisma, { authMode: config.authMode, ttlMs: config.bootstrapCodeTtlMs, reason: "startup" });
    return r.code!;
  };
  return { app, prisma, config, cleanup, issueCode };
}

/** Agent supertest qui garde les cookies et envoie l'en-tête anti-CSRF. */
export function client(app: Express) {
  const agent = request.agent(app);
  const h = (r: request.Test) => r.set("X-Requested-With", "JazzEar");
  return {
    get: (url: string) => agent.get(url),
    post: (url: string, body?: object) => h(agent.post(url)).send(body ?? {}),
    put: (url: string, body?: object) => h(agent.put(url)).send(body ?? {}),
    patch: (url: string, body?: object) => h(agent.patch(url)).send(body ?? {}),
    delete: (url: string) => h(agent.delete(url)),
  };
}

export const ADMIN = { email: "admin@exemple.fr", name: "Admin", password: "motdepasse-admin-123" };

export async function bootstrapAdmin(app: Express, issueCode: () => Promise<string>) {
  const c = client(app);
  const code = await issueCode();
  const r = await c.post("/api/auth/register", { ...ADMIN, setupCode: code });
  if (r.status !== 201) throw new Error(`bootstrap: ${r.status} ${JSON.stringify(r.body)}`);
  return c;
}
