import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import { config } from "./config";
import { prisma } from "./db/prisma";
import { loadSession, requireCsrfHeader } from "./auth/session";
import { authRouter } from "./auth/routes";
import { progressRouter, MAX_STATE_BYTES } from "./progress/routes";
import { adminRouter } from "./admin/routes";
import { internalRouter } from "./internal/accounts";

export function createApp() {
  const app = express();
  app.set("trust proxy", config.trustProxy);
  app.disable("x-powered-by");
  app.use(helmet({ contentSecurityPolicy: false })); // API JSON uniquement

  app.get("/health", async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: "ok" });
    } catch {
      res.status(503).json({ status: "db_unavailable" });
    }
  });

  // Routes internes au cluster (server-control), hors /api : jamais exposées par nginx.
  app.use("/internal", internalRouter);

  const api = express.Router();
  api.use(express.json({ limit: MAX_STATE_BYTES + 64 * 1024 }));
  api.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  api.use(requireCsrfHeader);
  api.use(loadSession);
  api.use("/auth", authRouter);
  api.use("/progress", progressRouter);
  api.use("/admin", adminRouter);
  api.use((_req, res) => res.status(404).json({ error: "not_found", message: "Route inconnue" }));
  app.use("/api", api);

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err?.type === "entity.too.large") return res.status(413).json({ error: "too_large", message: "Requête trop volumineuse" });
    if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "invalid_json", message: "JSON invalide" });
    console.error("[api] erreur :", err);
    res.status(500).json({ error: "internal", message: "Erreur interne" });
  };
  app.use(onError);
  return app;
}
