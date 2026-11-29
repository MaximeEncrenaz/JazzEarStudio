// Sauvegarde planifiée par l'application elle-même (VACUUM INTO : copie
// cohérente même pendant une écriture). Une sauvegarde contient les hash de
// mots de passe : ne jamais la publier.
import fs from "node:fs";
import path from "node:path";
import { Cron } from "croner";
import { config } from "../config";
import { prisma, incrementalVacuum } from "../db/prisma";

const PREFIX = "jazzear-";

export async function runBackup(dir = config.backupDir): Promise<string> {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(dir, `${PREFIX}${stamp}.db`);
  if (file.includes("'")) throw new Error("Chemin de sauvegarde invalide (apostrophe)");
  await prisma.$executeRawUnsafe(`VACUUM INTO '${file.replace(/\\/g, "/")}'`);
  fs.chmodSync(file, 0o600);
  purge(dir);
  return file;
}

function purge(dir: string) {
  const limit = Date.now() - config.backupRetentionDays * 864e5;
  for (const f of fs.readdirSync(dir)) {
    if (!f.startsWith(PREFIX) || !f.endsWith(".db")) continue;
    const p = path.join(dir, f);
    if (fs.statSync(p).mtimeMs < limit) fs.rmSync(p, { force: true });
  }
}

export function startBackupScheduler(): Cron | null {
  if (!config.databaseUrl.startsWith("file:") || !config.backupSchedule) return null;
  const job = new Cron(config.backupSchedule, { protect: true }, async () => {
    try {
      const file = await runBackup();
      console.log(`[backup] sauvegarde écrite : ${file}`);
      await incrementalVacuum();
    } catch (err) {
      console.error("[backup] échec :", err);
    }
  });
  console.log(`[backup] planifiée (${config.backupSchedule}) dans ${config.backupDir}, rétention ${config.backupRetentionDays} j`);
  return job;
}
