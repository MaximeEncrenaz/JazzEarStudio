// Vérifications sans dépendance : syntaxe du JavaScript embarqué dans index.html
// et présence des dossiers de samples référencés.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { Script } from "node:vm";

const html = readFileSync("index.html", "utf8");
let failed = false;
const fail = (msg) => { console.error("✗ " + msg); failed = true; };

const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
if (scripts.length === 0) fail("aucun <script> trouvé dans index.html");
scripts.forEach((code, i) => {
  try { new Script(code, { filename: `index.html#script${i}` }); }
  catch (e) { fail(`erreur de syntaxe dans le script ${i} : ${e.message}`); }
});

const dirs = new Set([...html.matchAll(/['"`](samples\/[a-z0-9_-]+)\/['"`]/gi)].map((m) => m[1]));
if (dirs.size === 0) fail("aucun dossier samples/ référencé");
for (const d of dirs) {
  if (!existsSync(d)) fail(`${d}/ référencé mais absent`);
  else if (!readdirSync(d).some((f) => f.endsWith(".mp3"))) fail(`${d}/ ne contient aucun .mp3`);
}

if (failed) process.exit(1);
console.log(`✓ ${scripts.length} script(s) valides, ${dirs.size} dossiers de samples présents`);
