import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma";
import { audit } from "../audit";
import { BOOTSTRAP_USER_ID, SYSTEM_CONFIG_ID } from "../auth/bootstrap";
import { emailSchema, nameSchema } from "../auth/routes";
import { hashPassword, requireAdmin } from "../auth/session";

export const adminRouter = Router();
adminRouter.use(requireAdmin);

const roleSchema = z.enum(["USER", "ADMIN"]);
const ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Mot de passe provisoire lisible : 4 groupes de 4 (ex. « k7Qm-x4Pn-… »). */
const tempPassword = () =>
  Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("")).join("-");

const userSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  isActive: true,
  mustResetPassword: true,
  lastLoginAt: true,
  createdAt: true,
  progress: {
    select: { xp: true, answers: true, correct: true, bestCombo: true, sessions: true, seconds: true, lessons: true, lastActive: true, updatedAt: true },
  },
} as const;

const notFound = { error: "not_found", message: "Utilisateur introuvable" };
const lastAdmin = { error: "last_admin", message: "Il doit rester au moins un administrateur actif" };

const otherActiveAdmins = (excludeId: string) =>
  prisma.user.count({ where: { role: "ADMIN", isActive: true, id: { not: excludeId } } });

// --- Réglages -------------------------------------------------------------

adminRouter.get("/settings", async (_req, res) => {
  const cfg = await prisma.systemConfig.findUniqueOrThrow({ where: { id: SYSTEM_CONFIG_ID } });
  res.json({ registrationEnabled: cfg.registrationEnabled });
});

adminRouter.patch("/settings", async (req, res) => {
  const body = z.object({ registrationEnabled: z.boolean() }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "invalid", message: "Réglage invalide" });
  const cfg = await prisma.systemConfig.update({
    where: { id: SYSTEM_CONFIG_ID },
    data: { registrationEnabled: body.data.registrationEnabled },
  });
  await audit("settings_update", req.user!.id, body.data);
  res.json({ registrationEnabled: cfg.registrationEnabled });
});

// --- Utilisateurs ----------------------------------------------------------

adminRouter.get("/users", async (_req, res) => {
  const users = await prisma.user.findMany({
    // Le compte réservé n'apparaît pas tant qu'il n'a pas été réclamé.
    where: { NOT: { id: BOOTSTRAP_USER_ID, isActive: false, passwordHash: "" } },
    select: userSelect,
    orderBy: { createdAt: "asc" },
  });
  res.json({ users });
});

adminRouter.post("/users", async (req, res) => {
  const body = z.object({ email: emailSchema, name: nameSchema, role: roleSchema.default("USER") }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "invalid", message: "E-mail et nom requis" });
  const exists = await prisma.user.findUnique({ where: { email: body.data.email }, select: { id: true } });
  if (exists) return res.status(409).json({ error: "email_taken", message: "Un compte existe déjà avec cet e-mail" });
  const password = tempPassword();
  const user = await prisma.user.create({
    data: { ...body.data, passwordHash: await hashPassword(password), mustResetPassword: true },
    select: userSelect,
  });
  await audit("admin_user_create", req.user!.id, { target: user.id, email: user.email, role: user.role });
  res.status(201).json({ user, temporaryPassword: password });
});

adminRouter.patch("/users/:id", async (req, res) => {
  const body = z
    .object({ name: nameSchema.optional(), role: roleSchema.optional(), isActive: z.boolean().optional() })
    .safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "invalid", message: "Modification invalide" });
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) return res.status(404).json(notFound);
  const { name, role, isActive } = body.data;

  if (target.id === BOOTSTRAP_USER_ID && role && role !== "ADMIN") {
    return res.status(400).json({ error: "bootstrap_admin", message: "Le compte administrateur initial reste administrateur" });
  }
  const losesAdmin = target.role === "ADMIN" && target.isActive && (role === "USER" || isActive === false);
  if (losesAdmin && (await otherActiveAdmins(target.id)) === 0) return res.status(400).json(lastAdmin);

  const user = await prisma.user.update({
    where: { id: target.id },
    data: {
      name,
      role,
      isActive,
      // désactivation : révoque les sessions ouvertes
      ...(isActive === false && target.isActive ? { sessionVersion: { increment: 1 } } : {}),
    },
    select: userSelect,
  });
  await audit("admin_user_update", req.user!.id, { target: target.id, ...body.data });
  res.json({ user });
});

adminRouter.post("/users/:id/reset-password", async (req, res) => {
  const target = await prisma.user.findUnique({ where: { id: req.params.id }, select: { id: true } });
  if (!target) return res.status(404).json(notFound);
  if (target.id === req.user!.id) {
    return res.status(400).json({ error: "self", message: "Change ton propre mot de passe depuis ton compte" });
  }
  const password = tempPassword();
  await prisma.user.update({
    where: { id: target.id },
    data: { passwordHash: await hashPassword(password), mustResetPassword: true, sessionVersion: { increment: 1 } },
  });
  await audit("admin_password_reset", req.user!.id, { target: target.id });
  res.json({ temporaryPassword: password });
});

adminRouter.delete("/users/:id", async (req, res) => {
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) return res.status(404).json(notFound);
  if (target.id === req.user!.id) return res.status(400).json({ error: "self", message: "Impossible de supprimer ton propre compte" });
  if (target.id === BOOTSTRAP_USER_ID) {
    return res.status(400).json({ error: "bootstrap_admin", message: "Le compte administrateur initial ne peut pas être supprimé" });
  }
  if (target.role === "ADMIN" && target.isActive && (await otherActiveAdmins(target.id)) === 0) {
    return res.status(400).json(lastAdmin);
  }
  await prisma.user.delete({ where: { id: target.id } }); // progression et historique en cascade
  await audit("admin_user_delete", req.user!.id, { target: target.id, email: target.email });
  res.json({ ok: true });
});

// --- Progression -----------------------------------------------------------

adminRouter.get("/users/:id/activity", async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 90, 1), 730);
  const user = await prisma.user.findUnique({ where: { id: req.params.id }, select: userSelect });
  if (!user) return res.status(404).json(notFound);
  const last = await prisma.dailyActivity.findFirst({ where: { userId: user.id }, orderBy: { day: "desc" }, select: { day: true } });
  const today = Math.floor(Date.now() / 864e5);
  const until = Math.max(today, last?.day ?? today);
  const activity = await prisma.dailyActivity.findMany({
    where: { userId: user.id, day: { gt: until - days } },
    select: { day: true, xp: true, questions: true, correct: true, seconds: true },
    orderBy: { day: "asc" },
  });
  res.json({ user, activity, until, days });
});

adminRouter.delete("/users/:id/progress", async (req, res) => {
  const target = await prisma.user.findUnique({ where: { id: req.params.id }, select: { id: true } });
  if (!target) return res.status(404).json(notFound);
  await prisma.$transaction([
    prisma.progress.deleteMany({ where: { userId: target.id } }),
    prisma.dailyActivity.deleteMany({ where: { userId: target.id } }),
    // déconnecte l'utilisateur : sinon son navigateur renverrait l'ancien état
    prisma.user.update({ where: { id: target.id }, data: { sessionVersion: { increment: 1 } } }),
  ]);
  await audit("admin_progress_reset", req.user!.id, { target: target.id });
  res.json({ ok: true });
});
