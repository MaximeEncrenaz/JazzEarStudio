import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ADMIN, client, setupTestApp } from "./helpers";

let t: Awaited<ReturnType<typeof setupTestApp>>;
beforeAll(async () => {
  t = await setupTestApp();
});
afterAll(() => t.cleanup());

describe("premier compte administrateur (code d'installation)", () => {
  it("base vide : bootstrapRequired et code écrit dans les logs", async () => {
    const c = client(t.app);
    const s = await c.get("/api/auth/status");
    expect(s.body).toMatchObject({ authEnabled: true, bootstrapRequired: true, registrationEnabled: false, user: null });

    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const code = await t.issueCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(log.mock.calls.flat().join("\n")).toContain(`[BOOTSTRAP SETUP] One-time admin setup code (startup): ${code}`);
    log.mockRestore();

    // le code n'est stocké que haché
    const cfg = await t.prisma.systemConfig.findUniqueOrThrow({ where: { id: "default" } });
    expect(cfg.bootstrapSetupCodeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(cfg.bootstrapSetupCodeHash).not.toContain(code.replace("-", ""));
  });

  it("connexion refusée tant que l'admin n'existe pas", async () => {
    const r = await client(t.app).post("/api/auth/login", { email: ADMIN.email, password: ADMIN.password });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("bootstrap_required");
  });

  it("inscription sans code → 400, code faux → 401 et compteur +1", async () => {
    const c = client(t.app);
    vi.spyOn(console, "log").mockImplementation(() => {});
    await t.issueCode();
    expect((await c.post("/api/auth/register", ADMIN)).status).toBe(400);
    const r = await c.post("/api/auth/register", { ...ADMIN, setupCode: "AAAA-AAAA" });
    expect(r.status).toBe(401);
    const cfg = await t.prisma.systemConfig.findUniqueOrThrow({ where: { id: "default" } });
    expect(cfg.bootstrapSetupCodeFailedAttempts).toBe(1);
  });

  it("10 échecs → bloqué (429) et nouveau code émis", async () => {
    const c = client(t.app);
    await t.issueCode();
    for (let i = 0; i < 10; i++) await c.post("/api/auth/register", { ...ADMIN, setupCode: "AAAA-AAAA" });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const r = await c.post("/api/auth/register", { ...ADMIN, setupCode: "BBBB-BBBB" });
    expect(r.status).toBe(429);
    expect(log.mock.calls.flat().join("\n")).toContain("bootstrap_register_reissue");
  });

  it("code expiré → 409 et nouveau code émis", async () => {
    const c = client(t.app);
    const code = await t.issueCode();
    await t.prisma.systemConfig.update({ where: { id: "default" }, data: { bootstrapSetupCodeExpiresAt: new Date(Date.now() - 1000) } });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const r = await c.post("/api/auth/register", { ...ADMIN, setupCode: code });
    expect(r.status).toBe(409);
    expect(log.mock.calls.flat().join("\n")).toContain("[BOOTSTRAP SETUP]");
  });

  it("mot de passe trop court → 400", async () => {
    const code = await t.issueCode();
    const r = await client(t.app).post("/api/auth/register", { ...ADMIN, password: "court", setupCode: code });
    expect(r.status).toBe(400);
  });

  it("bon code (minuscules et espaces) → admin actif, connecté, code effacé", async () => {
    const c = client(t.app);
    const code = await t.issueCode();
    const r = await c.post("/api/auth/register", { ...ADMIN, setupCode: ` ${code.toLowerCase().replace("-", " ")} ` });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ bootstrapped: true, user: { email: ADMIN.email, role: "ADMIN" } });

    const me = await c.get("/api/auth/me");
    expect(me.body.user.role).toBe("ADMIN");
    const cfg = await t.prisma.systemConfig.findUniqueOrThrow({ where: { id: "default" } });
    expect(cfg.bootstrapSetupCodeHash).toBeNull();
    const reserved = await t.prisma.user.findUniqueOrThrow({ where: { id: "bootstrap-admin" } });
    expect(reserved).toMatchObject({ isActive: true, role: "ADMIN", email: ADMIN.email });
    expect((await c.get("/api/auth/status")).body.bootstrapRequired).toBe(false);
    expect(await t.prisma.auditLog.count({ where: { action: "bootstrap_admin" } })).toBe(1);
  });

  it("plus aucun code émis ensuite, seconde inscription refusée", async () => {
    expect(await t.issueCode()).toBeUndefined();
    const r = await client(t.app).post("/api/auth/register", { email: "x@exemple.fr", name: "X", password: "un-mot-de-passe-long" });
    expect(r.status).toBe(403);
    expect(r.body.error).toBe("registration_closed");
  });

  it("requête sans en-tête anti-CSRF refusée", async () => {
    const request = (await import("supertest")).default;
    const r = await request(t.app).post("/api/auth/login").send({ email: ADMIN.email, password: ADMIN.password });
    expect(r.status).toBe(403);
  });
});
