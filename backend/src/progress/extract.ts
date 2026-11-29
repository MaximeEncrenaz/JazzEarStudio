// Lecture de l'état de l'application (objet `S` de index.html, version 3) pour
// en tirer les compteurs affichés dans l'administration. L'état complet est
// conservé tel quel ; on ne lit ici que des champs connus, avec des valeurs
// par défaut si le format évolue.

export type DayStat = { day: number; xp: number; questions: number; correct: number; seconds: number };
export type Summary = {
  xp: number;
  answers: number;
  correct: number;
  bestCombo: number;
  sessions: number;
  seconds: number;
  lessons: number;
  lastActive: number | null;
  days: DayStat[];
};

const n = (v: unknown): number => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) && x >= 0 ? Math.min(Math.round(x), 2_000_000_000) : 0;
};
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export function summarize(state: unknown): Summary {
  const s = obj(state);
  const c = obj(s.c);
  const lessons = obj(s.lessons);
  const days: DayStat[] = [];
  for (const [k, v] of Object.entries(obj(s.log))) {
    const day = Number(k);
    // jours depuis 1970 : entre 2020 et 2100
    if (!Number.isInteger(day) || day < 18262 || day > 47482) continue;
    const d = obj(v);
    days.push({ day, xp: n(d.xp), questions: n(d.q), correct: n(d.ok), seconds: n(d.sec) });
  }
  days.sort((a, b) => a.day - b.day);
  return {
    xp: n(s.xp),
    answers: n(c.answers),
    correct: n(c.correct),
    bestCombo: n(c.bestCombo),
    sessions: n(c.sessions),
    seconds: n(c.seconds),
    lessons: Object.values(lessons).filter((l) => n(obj(l).stars) > 0).length, // leçons réussies (≥ 1 étoile)
    lastActive: days.length ? days[days.length - 1].day : null,
    days,
  };
}
