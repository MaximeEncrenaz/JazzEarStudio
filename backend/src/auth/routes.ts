import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { config } from "../config";
import { prisma } from "../db/prisma";
import { audit } from "../audit";
import {
  BOOTSTRAP_USER_ID,
  SYSTEM_CONFIG_ID,
  isBootstrapRequired,
  issueSetupCodeIfRequired,
  verifySetupCode,
} from "./bootstrap";
import { checkPassword, closeSession, hashPassword, openSession, publicUser, requireUser } from "./session";

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email()).pipe(z.string().max(200));
export const nameSchema = z.string().trim().min(1).max(80);
export const passwordSchema = () => z.string().min(config.passwordMinLength).max(200);

// Hash d'un mot de passe quelconque : comparaison à temps constant même si l'e-mail est inconnu.
const DUMMY_HASH = "$2b$12$B6FNQBj103gyu4DcCLFGGepGaBqT19PtkRYmHwa4ftb30QvBA2UMC";

const authLimiter = rateLimit({
  windowMs: config.authRateLimitWindowMs,
  limit: config.authRateLimitMax,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "rate_limited", message: "Trop de tentatives, réessaie dans quelques minutes" },
});

const badRequest = (message: string) => ({ error: "invalid", message });

export const authRouter = Router();

authRouter.get("/status", async (req, res) => {
  const cfg = await prisma.systemConfig.findUnique({ where: { id: SYSTEM_CONFIG_ID } });
  res.json({
    authEnabled: config.authMode === "local" && Boolean(cfg?.authEnabled),
    registrationEnabled: Boolean(cfg?.registrationEnabled),
    bootstrapRequired: await isBootstrapRequired(prisma, config.authMode),
    passwordMinLength: config.passwordMinLength,
    user: req.user ? publicUser(req.user) : null,
  });
});

authRouter.get("/me", requireUser, (req, res) => {
  res.json({ user: publicUser(req.user!) });
});

authRouter.post("/register", authLimiter, async (req, res) => {
  if (config.authMode !== "local") return res.status(404).json({ error: "disabled", message: "Authentification désactivée" });
  const body = z
    .object({ email: emailSchema, name: nameSchema, password: passwordSchema(), setupCode: z.string().max(40).optional() })
    .safeParse(req.body);
  if (!body.success) {
    return res
      .status(400)
      .json(badRequest(`E-mail, nom et mot de passe (au moins ${config.passwordMinLength} caractères) requis`));
  }
  const { email, name, password, setupCode } = body.data;

  // Premier compte : code d'installation obligatoire.
  if (await isBootstrapRequired(prisma, config.authMode)) {
    const check = await verifySetupCode(prisma, setupCode, config.bootstrapCodeMaxAttempts);
    if (!check.ok) {
      switch (check.reason) {
        case "missing":
          return res.status(400).json({ error: "setup_code_required", message: "Code d'installation requis" });
        case "invalid":
          return res.status(401).json({ error: "setup_code_invalid", message: "Code d'installation invalide" });
        case "locked":
          await issueSetupCodeIfRequired(prisma, {
            authMode: config.authMode,
            ttlMs: config.bootstrapCodeTtlMs,
            reason: "bootstrap_register_reissue",
          });
          return res.status(429).json({
            error: "setup_code_locked",
            message: "Trop d'essais. Un nouveau code d'installation a été émis dans les logs du backend",
          });
        default: // unavailable | expired
          await issueSetupCodeIfRequired(prisma, {
            authMode: config.authMode,
            ttlMs: config.bootstrapCodeTtlMs,
            reason: "bootstrap_register_reissue",
          });
          return res.status(409).json({
            error: "setup_code_expired",
            message: "Code expiré ou indisponible. Un nouveau code a été émis dans les logs du backend",
          });
      }
    }
    const taken = await prisma.user.findFirst({ where: { email, id: { not: BOOTSTRAP_USER_ID } }, select: { id: true } });
    if (taken) return res.status(409).json({ error: "email_taken", message: "Inscription impossible avec cet e-mail" });
    const admin = await prisma.user.update({
      where: { id: BOOTSTRAP_USER_ID },
      data: {
        email,
        name,
        passwordHash: await hashPassword(password),
        role: "ADMIN",
        isActive: true,
        mustResetPassword: false,
        lastLoginAt: new Date(),
        sessionVersion: { increment: 1 },
      },
    });
    await audit("bootstrap_admin", admin.id, { email });
    openSession(req, res, admin);
    return res.status(201).json({ bootstrapped: true, user: publicUser({ ...admin }) });
  }

  // Inscription publique : seulement si l'admin l'a ouverte.
  const cfg = await prisma.systemConfig.findUnique({ where: { id: SYSTEM_CONFIG_ID } });
  if (!cfg?.registrationEnabled) {
    return res.status(403).json({ error: "registration_closed", message: "Les inscriptions sont fermées" });
  }
  const exists = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (exists) return res.status(409).json({ error: "email_taken", message: "Inscription impossible avec cet e-mail" });
  const user = await prisma.user.create({
    data: { email, name, passwordHash: await hashPassword(password), lastLoginAt: new Date() },
  });
  await audit("register", user.id, { email });
  openSession(req, res, user);
  res.status(201).json({ bootstrapped: false, user: publicUser(user) });
});

authRouter.post("/login", authLimiter, async (req, res) => {
  if (config.authMode !== "local") return res.status(404).json({ error: "disabled", message: "Authentification désactivée" });
  const body = z.object({ email: z.string().trim().toLowerCase().max(200), password: z.string().max(200) }).safeParse(req.body);
  if (!body.success) return res.status(400).json(badRequest("E-mail et mot de passe requis"));

  if (await isBootstrapRequired(prisma, config.authMode)) {
    return res.status(409).json({
      error: "bootstrap_required",
      message: "Le compte administrateur n'a pas encore été créé",
    });
  }
  const user = await prisma.user.findUnique({ where: { email: body.data.email } });
  const ok = await checkPassword(body.data.password, user?.passwordHash || DUMMY_HASH);
  if (!user || !ok || !user.isActive) {
    return res.status(401).json({ error: "invalid_credentials", message: "E-mail ou mot de passe incorrect" });
  }
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  openSession(req, res, user);
  res.json({ user: publicUser(user) });
});

authRouter.post("/logout", (req, res) => {
  closeSession(req, res);
  res.json({ ok: true });
});

authRouter.post("/password", authLimiter, requireUser, async (req, res) => {
  const body = z.object({ currentPassword: z.string().max(200), newPassword: passwordSchema() }).safeParse(req.body);
  if (!body.success) {
    return res.status(400).json(badRequest(`Nouveau mot de passe : au moins ${config.passwordMinLength} caractères`));
  }
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!(await checkPassword(body.data.currentPassword, user.passwordHash))) {
    return res.status(401).json({ error: "invalid_credentials", message: "Mot de passe actuel incorrect" });
  }
  if (body.data.currentPassword === body.data.newPassword) {
    return res.status(400).json(badRequest("Le nouveau mot de passe doit être différent"));
  }
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(body.data.newPassword), mustResetPassword: false, sessionVersion: { increment: 1 } },
  });
  await audit("password_change", user.id);
  openSession(req, res, updated); // les autres sessions sont révoquées, celle-ci est renouvelée
  res.json({ user: publicUser(updated) });
});
