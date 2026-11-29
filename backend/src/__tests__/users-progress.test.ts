import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, bootstrapAdmin, client, setupTestApp } from "./helpers";

let t: Awaited<ReturnType<typeof setupTestApp>>;
let admin: ReturnType<typeof client>;
beforeAll(async () => {
  t = await setupTestApp();
  admin = await bootstrapAdmin(t.app, t.issueCode);
});
afterAll(() => t.cleanup());

const today = Math.floor(Date.now() / 864e5);
const sampleState = (xp: number) => ({
  v: 3,
  xp,
  log: { [today - 1]: { xp: 40, q: 10, ok: 8, sec: 120 }, [today]: { xp: xp - 40, q: 20, ok: 15, sec: 300 } },
  lessons: { l1: { stars: 2, best: 0.9, plays: 3 }, l2: { stars: 0 } },
  c: { correct: 23, answers: 30, bestCombo: 7, sessions: 4, daily: 1, seconds: 420 },
  set: { sound: "piano" },
});

describe("gestion des utilisateurs par l'admin", () => {
  let userId = "";
  let tempPassword = "";
  let user: ReturnType<typeof client>;

  it("routes admin interdites aux anonymes", async () => {
    expect((await client(t.app).get("/api/admin/users")).status).toBe(401);
  });

  it("l'admin crée un utilisateur avec un mot de passe provisoire", async () => {
    const r = await admin.post("/api/admin/users", { email: "Eleve@Exemple.fr", name: "Élève" });
    expect(r.status).toBe(201);
    expect(r.body.user).toMatchObject({ email: "eleve@exemple.fr", role: "USER", mustResetPassword: true });
    expect(r.body.temporaryPassword).toMatch(/^[\w]{4}(-[\w]{4}){3}$/);
    userId = r.body.user.id;
    tempPassword = r.body.temporaryPassword;
    expect((await admin.post("/api/admin/users", { email: "eleve@exemple.fr", name: "Doublon" })).status).toBe(409);
  });

  it("l'utilisateur doit changer son mot de passe provisoire avant tout", async () => {
    const u = (user = client(t.app));
    expect((await u.post("/api/auth/login", { email: "eleve@exemple.fr", password: "mauvais" })).status).toBe(401);
    const login = await u.post("/api/auth/login", { email: "eleve@exemple.fr", password: tempPassword });
    expect(login.status).toBe(200);
    expect(login.body.user.mustResetPassword).toBe(true);
    expect((await u.get("/api/progress")).status).toBe(403);
    expect((await u.get("/api/admin/users")).status).toBe(403);

    const ch = await u.post("/api/auth/password", { currentPassword: tempPassword, newPassword: "mon-nouveau-mot-de-passe" });
    expect(ch.status).toBe(200);
    expect(ch.body.user.mustResetPassword).toBe(false);
    expect((await u.get("/api/progress")).body).toEqual({ state: null, updatedAt: null });
  });

  it("la progression est enregistrée et résumée", async () => {
    const put = await user.put("/api/progress", { state: sampleState(250) });
    expect(put.status).toBe(200);
    const get = await user.get("/api/progress");
    expect(get.body.state.xp).toBe(250);

    const list = await admin.get("/api/admin/users");
    const row = list.body.users.find((u: { id: string }) => u.id === userId);
    expect(row.progress).toMatchObject({ xp: 250, answers: 30, correct: 23, bestCombo: 7, sessions: 4, lessons: 1, lastActive: today });

    // mise à jour : le jour courant est réécrit
    await user.put("/api/progress", { state: sampleState(300) });
    const act = await admin.get(`/api/admin/users/${userId}/activity`);
    expect(act.status).toBe(200);
    expect(act.body.activity).toEqual([
      { day: today - 1, xp: 40, questions: 10, correct: 8, seconds: 120 },
      { day: today, xp: 260, questions: 20, correct: 15, seconds: 300 },
    ]);
  });

  it("état invalide ou trop volumineux refusé", async () => {
    expect((await user.put("/api/progress", { state: "texte" })).status).toBe(400);
    expect((await user.put("/api/progress", { state: { big: "x".repeat(800 * 1024) } })).status).toBe(413);
  });

  it("réinitialisation de la progression : données effacées et session révoquée", async () => {
    expect((await admin.delete(`/api/admin/users/${userId}/progress`)).status).toBe(200);
    expect((await user.get("/api/progress")).status).toBe(401);
    await user.post("/api/auth/login", { email: "eleve@exemple.fr", password: "mon-nouveau-mot-de-passe" });
    expect((await user.get("/api/progress")).body.state).toBeNull();
    expect(await t.prisma.dailyActivity.count({ where: { userId } })).toBe(0);
  });

  it("désactivation : session révoquée et connexion refusée", async () => {
    expect((await admin.patch(`/api/admin/users/${userId}`, { isActive: false })).status).toBe(200);
    expect((await user.get("/api/auth/me")).status).toBe(401);
    expect((await user.post("/api/auth/login", { email: "eleve@exemple.fr", password: "mon-nouveau-mot-de-passe" })).status).toBe(401);
    await admin.patch(`/api/admin/users/${userId}`, { isActive: true });
  });

  it("réinitialisation du mot de passe par l'admin", async () => {
    const r = await admin.post(`/api/admin/users/${userId}/reset-password`);
    expect(r.status).toBe(200);
    const login = await user.post("/api/auth/login", { email: "eleve@exemple.fr", password: r.body.temporaryPassword });
    expect(login.body.user.mustResetPassword).toBe(true);
  });

  it("garde-fous : dernier admin, compte initial, soi-même", async () => {
    const me = (await admin.get("/api/auth/me")).body.user;
    expect((await admin.patch(`/api/admin/users/${me.id}`, { role: "USER" })).body.error).toBe("bootstrap_admin");
    expect((await admin.patch(`/api/admin/users/${me.id}`, { isActive: false })).body.error).toBe("last_admin");
    expect((await admin.delete(`/api/admin/users/${me.id}`)).body.error).toBe("self");

    // un second admin peut être rétrogradé tant qu'il en reste un autre
    const second = await admin.post("/api/admin/users", { email: "admin2@exemple.fr", name: "Admin 2", role: "ADMIN" });
    expect((await admin.patch(`/api/admin/users/${second.body.user.id}`, { role: "USER" })).status).toBe(200);
  });

  it("ouverture de l'inscription publique", async () => {
    const anon = client(t.app);
    expect((await anon.post("/api/auth/register", { email: "libre@exemple.fr", name: "Libre", password: "un-mot-de-passe-long" })).status).toBe(403);
    expect((await admin.patch("/api/admin/settings", { registrationEnabled: true })).body.registrationEnabled).toBe(true);
    const r = await anon.post("/api/auth/register", { email: "libre@exemple.fr", name: "Libre", password: "un-mot-de-passe-long" });
    expect(r.status).toBe(201);
    expect(r.body.user.role).toBe("USER");
    expect((await anon.get("/api/auth/status")).body.registrationEnabled).toBe(true);
  });

  it("suppression d'un utilisateur et de sa progression", async () => {
    await user.put("/api/progress", { state: sampleState(100) }).catch(() => {});
    expect((await admin.delete(`/api/admin/users/${userId}`)).status).toBe(200);
    expect(await t.prisma.progress.count({ where: { userId } })).toBe(0);
    const emails = (await admin.get("/api/admin/users")).body.users.map((u: { email: string }) => u.email);
    expect(emails).toContain(ADMIN.email);
    expect(emails).not.toContain("eleve@exemple.fr");
  });
});

describe("sauvegarde", () => {
  it("VACUUM INTO écrit une copie de la base", async () => {
    const fs = await import("node:fs");
    const { runBackup } = await import("../backups/scheduler");
    const file = await runBackup();
    expect(fs.statSync(file).size).toBeGreaterThan(0);
  });
});
