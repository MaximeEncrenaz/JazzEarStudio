#!/usr/bin/env node
// Lance la CLI Prisma en local avec les migrations rangées par fournisseur
// (prisma/migrations/sqlite/). Prisma 5 attend les migrations dans
// prisma/migrations/ à côté du schéma : on prépare un espace de travail
// temporaire (.prisma-work/) avec le schéma et les migrations SQLite, on y
// lance la commande, puis on recopie les nouvelles migrations (migrate dev).
//
// Dans l'image Docker, le Dockerfile range directement migrations/sqlite/ dans
// prisma/migrations/ : la CLI y est appelée sans ce script.
//
//   node scripts/prisma.cjs migrate deploy
//   node scripts/prisma.cjs migrate dev --create-only --name ajout_xxx
//   node scripts/prisma.cjs generate
require("dotenv").config();
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const prismaDir = path.join(root, "prisma");
const source = path.join(prismaDir, "migrations", "sqlite");
// Un dossier par processus : les fichiers de test migrent en parallèle.
const work = path.join(root, `.prisma-work-${process.pid}`);
const workMigrations = path.join(work, "migrations");

// Chemin SQLite relatif → absolu (relatif au dossier backend/).
const url = process.env.DATABASE_URL || "file:./data/dev.db";
if (url.startsWith("file:")) {
  const file = url.slice(5).split("?")[0];
  const abs = path.isAbsolute(file) ? file : path.resolve(root, file);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  process.env.DATABASE_URL = "file:" + abs + (url.includes("?") ? url.slice(url.indexOf("?")) : "");
}

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(workMigrations, { recursive: true });
const clientOut = path.join(root, "src", "generated", "client").replace(/\\/g, "/");
const schema = fs
  .readFileSync(path.join(prismaDir, "schema.prisma"), "utf8")
  .replace(/output\s*=\s*"[^"]*"/, `output = "${clientOut}"`);
fs.writeFileSync(path.join(work, "schema.prisma"), schema);
if (fs.existsSync(source)) fs.cpSync(source, workMigrations, { recursive: true });
const before = new Set(fs.readdirSync(workMigrations));

const cli = path.join(root, "node_modules", "prisma", "build", "index.js");
const args = [cli, ...process.argv.slice(2), "--schema", path.join(work, "schema.prisma")];
const r = spawnSync(process.execPath, args, { stdio: "inherit", env: process.env, cwd: root });

// Nouvelles migrations créées par `migrate dev` → migrations/sqlite/
fs.mkdirSync(source, { recursive: true });
for (const entry of fs.readdirSync(workMigrations)) {
  if (!before.has(entry) || entry === "migration_lock.toml") {
    fs.cpSync(path.join(workMigrations, entry), path.join(source, entry), { recursive: true });
    if (!before.has(entry)) console.log(`→ migration ajoutée : prisma/migrations/sqlite/${entry}`);
  }
}
fs.rmSync(work, { recursive: true, force: true });
process.exit(r.status ?? 1);
