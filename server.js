/* eslint-disable no-console */
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { URL } = require("url");
let Pool;
try {
  // Optional: only used when DATABASE_URL is set
  ({ Pool } = require("pg"));
} catch {
  Pool = null;
}

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 5173);
const DB_PATH = path.join(ROOT, "leaderboard.json");
const DATABASE_URL = process.env.DATABASE_URL || "";
const USE_PG = Boolean(DATABASE_URL);

/** @type {import('pg').Pool | null} */
let pgPool = null;
let pgReady = false;

function readJsonFileSafe(filePath, fallback) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJsonFileAtomic(filePath, data) {
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, filePath);
}

function getDb() {
  const db = readJsonFileSafe(DB_PATH, { rows: [] });
  if (!db || !Array.isArray(db.rows)) return { rows: [] };
  return db;
}

function addScoreFile({ name, score }) {
  const db = getDb();
  db.rows.push({
    name,
    score,
    created_at: new Date().toISOString(),
  });
  // Keep file bounded
  db.rows.sort((a, b) => b.score - a.score || a.created_at.localeCompare(b.created_at));
  db.rows = db.rows.slice(0, 500);
  writeJsonFileAtomic(DB_PATH, db);
}

function getPgPool() {
  if (!USE_PG) return null;
  if (!Pool) throw new Error("pg dependency missing. Run: npm install");
  if (pgPool) return pgPool;

  // Render/Neon style: SSL is commonly required in production
  pgPool = new Pool({
    connectionString: DATABASE_URL,
    ssl: process.env.PGSSLMODE === "disable" ? false : { rejectUnauthorized: false },
    max: 5,
  });
  return pgPool;
}

async function ensurePgSchema() {
  if (!USE_PG || pgReady) return;
  const pool = getPgPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS scores (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      score BIGINT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_scores_score ON scores(score DESC);`);
  pgReady = true;
}

async function addScorePg({ name, score }) {
  await ensurePgSchema();
  const pool = getPgPool();
  await pool.query("INSERT INTO scores(name, score) VALUES($1, $2)", [name, score]);
}

async function getLeaderboardPg() {
  await ensurePgSchema();
  const pool = getPgPool();
  const r = await pool.query(
    "SELECT name, score, created_at FROM scores ORDER BY score DESC, created_at ASC LIMIT 20",
  );
  return r.rows.map((row) => ({
    name: row.name,
    score: Number(row.score),
    created_at: new Date(row.created_at).toISOString(),
  }));
}

function getLeaderboardFile() {
  const db = getDb();
  return db.rows
    .slice()
    .sort((a, b) => b.score - a.score || a.created_at.localeCompare(b.created_at))
    .slice(0, 20)
    .map((r) => ({ name: r.name, score: r.score, created_at: r.created_at }));
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(body);
}

function sendNoContent(res) {
  res.writeHead(204, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end();
}

function sendFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const type =
    ext === ".html"
      ? "text/html; charset=utf-8"
      : ext === ".css"
        ? "text/css; charset=utf-8"
        : ext === ".js"
          ? "application/javascript; charset=utf-8"
          : "application/octet-stream";
  const data = fs.readFileSync(filePath);
  res.writeHead(200, { "Content-Type": type, "Content-Length": data.length });
  res.end(data);
}

function safePath(p) {
  const joined = path.join(ROOT, p);
  const norm = path.normalize(joined);
  if (!norm.startsWith(ROOT)) return null;
  return norm;
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => resolve(raw));
  });
}

function validateNameAndScore(body) {
  const name = String((body && body.name) || "").trim();
  const score = Number(body && body.score);
  if (!name || name.length > 24) return { ok: false, error: "Name must be 1-24 chars" };
  if (!Number.isFinite(score) || score < 0 || score > 10_000_000) return { ok: false, error: "Invalid score" };
  return { ok: true, name, score: Math.floor(score) };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);

    if (req.method === "OPTIONS") return sendNoContent(res);

    if (url.pathname === "/api/health" && req.method === "GET") {
      return sendJson(res, 200, { ok: true, storage: USE_PG ? "postgres" : "file" });
    }

    if (url.pathname === "/api/leaderboard" && req.method === "GET") {
      const rows = USE_PG ? await getLeaderboardPg() : getLeaderboardFile();
      return sendJson(res, 200, { ok: true, rows });
    }

    if (url.pathname === "/api/score" && req.method === "POST") {
      const raw = await readBody(req);
      let body;
      try {
        body = JSON.parse(raw || "{}");
      } catch {
        return sendJson(res, 400, { ok: false, error: "Invalid JSON" });
      }

      const v = validateNameAndScore(body);
      if (!v.ok) return sendJson(res, 400, { ok: false, error: v.error });

      if (USE_PG) await addScorePg({ name: v.name, score: v.score });
      else addScoreFile({ name: v.name, score: v.score });

      return sendJson(res, 200, { ok: true });
    }

    // static
    const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    const filePath = safePath(pathname);
    if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not found");
    }
    return sendFile(res, filePath);
  } catch (e) {
    return sendJson(res, 500, { ok: false, error: String(e?.message || e) });
  }
});

function getLanIps() {
  const nets = os.networkInterfaces();
  /** @type {string[]} */
  const out = [];
  for (const name of Object.keys(nets)) {
    for (const n of nets[name] || []) {
      if (!n || n.family !== "IPv4" || n.internal) continue;
      out.push(n.address);
    }
  }
  return Array.from(new Set(out));
}

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Serving on http://127.0.0.1:${PORT}`);
  const ips = getLanIps();
  for (const ip of ips) console.log(`LAN: http://${ip}:${PORT}`);
  if (USE_PG) console.log("Storage: Postgres (DATABASE_URL set)");
  else console.log("Storage: File (leaderboard.json)");
});

