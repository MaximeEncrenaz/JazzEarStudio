import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { bootstrapAdmin, setupTestApp } from "./helpers";
import { internalTokenMatches } from "../internal/accounts";

const TOKEN = "t".repeat(40);
let t: Awaited<ReturnType<typeof setupTestApp>>;
beforeAll(async () => {
  process.env.INTERNAL_ACCOUNTS_TOKEN = TOKEN;
  t = await setupTestApp();
  await bootstrapAdmin(t.app, t.issueCode);
});
afterAll(async () => {
  delete process.env.INTERNAL_ACCOUNTS_TOKEN;
  await t.cleanup();
});

describe("endpoint interne /internal/accounts", () => {
  it("liste les comptes sans secrets avec le jeton", async () => {
    const r = await request(t.app).get("/internal/accounts").set("Authorization", `Bearer ${TOKEN}`);
    expect(r.status).toBe(200);
    expect(r.body.accounts).toHaveLength(1);
    expect(r.body.accounts[0]).toMatchObject({ email: "admin@exemple.fr", role: "ADMIN", active: true });
    expect(JSON.stringify(r.body)).not.toMatch(/passwordHash|sessionVersion/);
  });

  it("404 sans jeton, avec un mauvais jeton ou via un proxy", async () => {
    expect((await request(t.app).get("/internal/accounts")).status).toBe(404);
    expect((await request(t.app).get("/internal/accounts").set("Authorization", "Bearer x")).status).toBe(404);
    const proxied = await request(t.app)
      .get("/internal/accounts")
      .set("Authorization", `Bearer ${TOKEN}`)
      .set("X-Forwarded-For", "1.2.3.4");
    expect(proxied.status).toBe(404);
  });

  it("désactivé si le jeton configuré est absent ou trop court", () => {
    expect(internalTokenMatches(undefined, `Bearer ${TOKEN}`)).toBe(false);
    expect(internalTokenMatches("court", "Bearer court")).toBe(false);
  });
});
