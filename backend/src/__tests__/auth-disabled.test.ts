import { afterAll, beforeAll, expect, it } from "vitest";

process.env.AUTH_MODE = "disabled";
// eslint-disable-next-line import/first
import { client, setupTestApp } from "./helpers";

let t: Awaited<ReturnType<typeof setupTestApp>>;
beforeAll(async () => {
  t = await setupTestApp();
});
afterAll(() => t.cleanup());

it("AUTH_MODE=disabled : aucun code émis, pas d'authentification", async () => {
  expect(await t.issueCode()).toBeUndefined();
  const s = await client(t.app).get("/api/auth/status");
  expect(s.body).toMatchObject({ authEnabled: false, bootstrapRequired: false });
  expect((await client(t.app).post("/api/auth/login", { email: "a@b.fr", password: "x" })).status).toBe(404);
});
