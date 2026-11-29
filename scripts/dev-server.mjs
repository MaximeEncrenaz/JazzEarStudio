// Serveur de développement sans dépendance : sert index.html, account.js et
// samples/ comme le fait nginx en production, et relaie /api/ vers le backend.
//
//   npm --prefix backend run dev        # backend sur :8000
//   node scripts/dev-server.mjs         # http://localhost:5173
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const PORT = Number(process.env.PORT) || 5173;
const BACKEND = process.env.BACKEND_URL || "http://127.0.0.1:8000";
const ROOT = path.resolve(import.meta.dirname, "..");
const ALLOWED = [/^\/$/, /^\/index\.html$/, /^\/account\.js$/, /^\/samples\/[\w-]+\/[\w#-]+\.mp3$/];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mp3": "audio/mpeg" };

http
  .createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) {
      const target = new URL(url.pathname + url.search, BACKEND);
      const p = http.request(target, { method: req.method, headers: { ...req.headers, host: target.host } }, (r) => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      });
      p.on("error", () => {
        res.writeHead(502, { "content-type": "application/json" });
        res.end('{"error":"backend_unavailable","message":"Backend injoignable"}');
      });
      req.pipe(p);
      return;
    }
    const pathname = decodeURIComponent(url.pathname);
    if (!ALLOWED.some((re) => re.test(pathname))) {
      res.writeHead(404);
      return res.end("Not found");
    }
    const file = path.join(ROOT, pathname === "/" ? "index.html" : pathname);
    fs.readFile(file, (err, buf) => {
      if (err) {
        res.writeHead(404);
        return res.end("Not found");
      }
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-cache" });
      res.end(buf);
    });
  })
  .listen(PORT, () => console.log(`Jazz Ear Studio : http://localhost:${PORT} (API → ${BACKEND})`));
