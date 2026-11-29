import { PrismaClient } from "../generated/client";
import { config } from "../config";

declare global {
  // eslint-disable-next-line no-var
  var __jazzearPrisma: PrismaClient | undefined;
}

/**
 * Paramètres de connexion pour une URL SQLite `file:` (sans écraser ceux fournis) :
 * - connection_limit=1 : un seul écrivain, les écritures attendent dans Prisma ;
 * - socket_timeout=10 : secondes d'attente d'un verrou avant SQLITE_BUSY ;
 * - pool_timeout=30 : attente dans la file pendant une longue transaction.
 */
export function withSqliteConnectionDefaults(databaseUrl: string): string {
  if (!databaseUrl.startsWith("file:")) return databaseUrl;
  const q = databaseUrl.indexOf("?");
  const existing = q === -1 ? "" : databaseUrl.slice(q + 1);
  const present = new Set(existing.split("&").map((p) => p.split("=", 1)[0]).filter(Boolean));
  const additions = (
    [
      ["connection_limit", "1"],
      ["socket_timeout", "10"],
      ["pool_timeout", "30"],
    ] as const
  )
    .filter(([k]) => !present.has(k))
    .map(([k, v]) => `${k}=${v}`);
  if (additions.length === 0) return databaseUrl;
  const sep = q === -1 ? "?" : existing === "" ? "" : "&";
  return `${databaseUrl}${sep}${additions.join("&")}`;
}

const create = () =>
  new PrismaClient({ datasources: { db: { url: withSqliteConnectionDefaults(config.databaseUrl) } } });

export const prisma: PrismaClient = globalThis.__jazzearPrisma ?? create();
globalThis.__jazzearPrisma = prisma;

/** WAL + attente de verrou + vacuum incrémental (SQLite uniquement). */
export async function configureSqlite(): Promise<void> {
  if (!config.databaseUrl.startsWith("file:")) return;
  try {
    await prisma.$queryRaw`PRAGMA busy_timeout = 10000;`;
    await prisma.$queryRaw`PRAGMA journal_mode = WAL;`;
    await prisma.$queryRaw`PRAGMA synchronous = NORMAL;`;
    const rows = await prisma.$queryRaw<{ auto_vacuum: bigint | number }[]>`PRAGMA auto_vacuum;`;
    const mode = Number(rows[0]?.auto_vacuum ?? 0);
    if (mode !== 2) {
      // Passer en INCREMENTAL demande un VACUUM complet : seulement tant que la base est petite.
      const [{ page_count }] = await prisma.$queryRaw<{ page_count: bigint | number }[]>`PRAGMA page_count;`;
      if (Number(page_count) < 25_000) {
        await prisma.$executeRawUnsafe("PRAGMA auto_vacuum = INCREMENTAL;");
        await prisma.$executeRawUnsafe("VACUUM;");
      }
    }
  } catch (err) {
    console.warn("[prisma] Configuration SQLite impossible :", err);
  }
}

/** Rend au système les pages libérées (à appeler périodiquement). */
export async function incrementalVacuum(): Promise<void> {
  if (!config.databaseUrl.startsWith("file:")) return;
  try {
    await prisma.$queryRawUnsafe("PRAGMA incremental_vacuum;");
  } catch (err) {
    console.warn("[prisma] incremental_vacuum :", err);
  }
}
