import { config } from "./config";
import { prisma, configureSqlite } from "./db/prisma";
import { ensureBootstrapState, issueSetupCodeIfRequired } from "./auth/bootstrap";
import { startBackupScheduler } from "./backups/scheduler";
import { createApp } from "./app";

async function main() {
  await configureSqlite();
  await ensureBootstrapState(prisma, config.authMode);
  await issueSetupCodeIfRequired(prisma, { authMode: config.authMode, ttlMs: config.bootstrapCodeTtlMs, reason: "startup" });
  startBackupScheduler();

  const server = createApp().listen(config.port, () => {
    console.log(`[jazzear] backend à l'écoute sur :${config.port} (auth ${config.authMode})`);
  });
  const stop = () => {
    server.close(() => void prisma.$disconnect().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

main().catch((err) => {
  console.error("[jazzear] démarrage impossible :", err);
  process.exit(1);
});
