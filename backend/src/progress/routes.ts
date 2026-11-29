import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma";
import { requireReadyUser } from "../auth/session";
import { summarize } from "./extract";

export const MAX_STATE_BYTES = 768 * 1024;

export const progressRouter = Router();
progressRouter.use(requireReadyUser);

progressRouter.get("/", async (req, res) => {
  const p = await prisma.progress.findUnique({ where: { userId: req.user!.id } });
  res.json({ state: p ? JSON.parse(p.state) : null, updatedAt: p?.updatedAt ?? null });
});

/**
 * Remplace l'état de progression (le navigateur envoie l'objet complet).
 * Dernière écriture gagnante ; les compteurs et l'historique quotidien sont
 * recalculés à partir de l'état reçu.
 */
progressRouter.put("/", async (req, res) => {
  const body = z.object({ state: z.record(z.string(), z.unknown()) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "invalid", message: "État de progression invalide" });
  const json = JSON.stringify(body.data.state);
  if (Buffer.byteLength(json) > MAX_STATE_BYTES) {
    return res.status(413).json({ error: "too_large", message: "État de progression trop volumineux" });
  }
  const userId = req.user!.id;
  const sum = summarize(body.data.state);
  const counters = {
    xp: sum.xp,
    answers: sum.answers,
    correct: sum.correct,
    bestCombo: sum.bestCombo,
    sessions: sum.sessions,
    seconds: sum.seconds,
    lessons: sum.lessons,
    lastActive: sum.lastActive,
  };

  const saved = await prisma.$transaction(async (tx) => {
    const p = await tx.progress.upsert({
      where: { userId },
      update: { state: json, ...counters },
      create: { userId, state: json, ...counters },
    });
    // Historique : on ne réécrit que les jours nouveaux ou récents (les anciens ne bougent plus).
    const last = await tx.dailyActivity.findFirst({ where: { userId }, orderBy: { day: "desc" }, select: { day: true } });
    const from = last ? last.day - 2 : -Infinity;
    for (const d of sum.days) {
      if (d.day < from) continue;
      const data = { xp: d.xp, questions: d.questions, correct: d.correct, seconds: d.seconds };
      await tx.dailyActivity.upsert({
        where: { userId_day: { userId, day: d.day } },
        update: data,
        create: { userId, day: d.day, ...data },
      });
    }
    return p;
  });
  res.json({ updatedAt: saved.updatedAt });
});
