import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Bohrium stores sessions in `<brainDataDir>/brain.db` instead of DSH's
 * per-session zstd log. `estimateCumulativeSaved` only needs step timestamps
 * and the latest request model, so read those incrementally from the sqlite
 * event table and expose the same `{ times, provider, model }` shape as
 * `scanSession()`.
 */
export function resolveBrainDataDir(ctx, env = process.env) {
  let dataDir = "";
  try {
    dataDir = ctx?.get?.("brainDataDir") || ctx?.brainDataDir || "";
  } catch {}
  if (typeof dataDir === "string" && dataDir) return dataDir;
  const fromEnv = env?.BRAIN_DATA_DIR;
  if (typeof fromEnv === "string" && fromEnv) return fromEnv;
  const dshHome = env?.DSH_HOME;
  if (typeof dshHome === "string" && dshHome) return dirname(dirname(dshHome));
  const home = homedir();
  return home ? join(home, ".bohrium") : "";
}

export function resolveBrainDbPath(ctx, env = process.env) {
  const dataDir = resolveBrainDataDir(ctx, env);
  return dataDir ? join(dataDir, "brain.db") : "";
}

export function createBrainTimelineReader(options = {}) {
  const env = options.env || process.env;
  const explicitPath = typeof options.dbPath === "string" ? options.dbPath : "";
  const states = new Map();
  let db = null;
  let dbFile = "";
  let dbMissingLogged = false;

  const closeDb = () => {
    if (!db) return;
    try { db.close(); } catch {}
    db = null;
    dbFile = "";
  };

  const ensureDb = (file) => {
    if (db && dbFile === file) return db;
    closeDb();
    if (!file || !existsSync(file)) return null;
    try {
      db = new DatabaseSync(file, { readOnly: true });
    } catch (error) {
      try {
        db = new DatabaseSync(file);
      } catch {
        db = null;
      }
    }
    if (!db) return null;
    dbFile = file;
    return db;
  };

  const reader = (sid) => {
    if (typeof sid !== "string" || !sid) return null;
    const file = explicitPath || resolveBrainDbPath(options.ctx, env);
    if (!file) return null;
    const handle = ensureDb(file);
    if (!handle) {
      if (!dbMissingLogged) {
        dbMissingLogged = true;
        try { options.logger?.debug?.("spine: brain timeline unavailable: " + file); } catch {}
      }
      return null;
    }
    let state = states.get(sid);
    if (!state) {
      state = { lastSeq: 0, times: [], provider: "", model: "" };
      states.set(sid, state);
    }
    try {
      const latest = Number(handle.prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM events WHERE session_id = ?").get(sid)?.seq || 0);
      if (latest < state.lastSeq) {
        state.lastSeq = 0;
        state.times = [];
        state.provider = "";
        state.model = "";
      }
      const rows = handle.prepare(
        "SELECT seq, type, data FROM events WHERE session_id = ? AND seq > ? AND type IN ('step/start', 'request/header') ORDER BY seq ASC"
      ).all(sid, state.lastSeq);
      for (const row of rows) {
        const seq = Number(row?.seq) || 0;
        if (seq > state.lastSeq) state.lastSeq = seq;
        let event;
        try { event = JSON.parse(String(row?.data ?? "")); } catch { continue; }
        const type = row?.type || event?.type;
        if (type === "step/start") {
          const time = Number(event?.time ?? event?.data?.time);
          if (Number.isFinite(time) && time > 0) state.times.push(time);
          continue;
        }
        if (type === "request/header") {
          const config = event?.data?.header?.config || event?.data?.config;
          if (config && typeof config === "object") {
            if (typeof config.provider === "string" && config.provider) state.provider = config.provider;
            if (typeof config.model === "string" && config.model) state.model = config.model;
          }
        }
      }
    } catch (error) {
      try { options.logger?.debug?.("spine: brain timeline read failed: " + String(error?.message ?? error)); } catch {}
      return null;
    }
    state.times.sort((a, b) => a - b);
    return { times: state.times.slice(), provider: state.provider, model: state.model };
  };
  reader.dispose = closeDb;
  reader.path = () => explicitPath || resolveBrainDbPath(options.ctx, env);
  return reader;
}

/**
 * Read session summaries and cwd metadata from SciX's sqlite stores:
 * `projection-cache.db` holds the same projection rows the live session panel
 * reads (`spine.cuts`, `tokenUsage`, `title`, `workingDirectory`, ...), while
 * `brain.db` supplies the session workspace path and created time. Returning
 * them in the shape `readInsights` already understands makes session,
 * workspace and all-session scopes agree in SciX.
 */
export function createBrainScopeReader(options = {}) {
  const env = options.env || process.env;
  const dataDir = typeof options.dataDir === "string" && options.dataDir
    ? options.dataDir
    : resolveBrainDataDir(options.ctx, env);
  const projFile = options.projectionDbPath || (env.SPINE_PROJECTION_DB || (dataDir ? join(dataDir, "projection-cache.db") : ""));
  const brainFile = options.brainDbPath || resolveBrainDbPath(options.ctx, env);
  let projDb = null;
  let brainDb = null;
  let cacheKey = "";
  let cachedSummaries = [];
  let cachedCwds = new Map();
  const num = (value) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };

  const closeAll = () => {
    if (projDb) { try { projDb.close(); } catch {} projDb = null; }
    if (brainDb) { try { brainDb.close(); } catch {} brainDb = null; }
  };
  const open = (file, readOnly = true) => {
    if (!file || !existsSync(file)) return null;
    try { return new DatabaseSync(file, { readOnly }); } catch {
      try { return new DatabaseSync(file); } catch { return null; }
    }
  };
  const load = () => {
    const key = `${projFile}|${brainFile}`;
    if (!projDb || cacheKey !== key) {
      closeAll();
      projDb = open(projFile);
      brainDb = open(brainFile);
      cacheKey = key;
    }
    cachedSummaries = [];
    cachedCwds = new Map();
    if (!projDb) return;
    const meta = new Map();
    if (brainDb) {
      try {
        for (const row of brainDb.prepare("SELECT id, workspace_path, created_at, updated_at FROM sessions").all()) {
          if (typeof row?.id !== "string" || !row.id) continue;
          meta.set(row.id, {
            cwd: typeof row.workspace_path === "string" ? row.workspace_path : "",
            createdAt: num(row.created_at),
            updatedAt: num(row.updated_at),
          });
        }
      } catch {}
    }
    const grouped = new Map();
    try {
      for (const row of projDb.prepare("SELECT session_id, created_at, unit_key, ver, seq, val FROM projection_rows").all()) {
        const sid = typeof row?.session_id === "string" ? row.session_id : "";
        if (!sid || typeof row?.unit_key !== "string" || !row.unit_key) continue;
        let group = grouped.get(sid);
        if (!group) {
          group = { createdAt: num(row.created_at), rows: {} };
          grouped.set(sid, group);
        }
        let value = null;
        try { value = JSON.parse(String(row.val ?? "null")); } catch { value = null; }
        group.rows[row.unit_key] = { ver: num(row.ver), seq: num(row.seq), val: value };
      }
    } catch {}
    for (const [sid, group] of grouped) {
      const m = meta.get(sid) || {};
      const rows = group.rows;
      const val = (key) => rows[key]?.val;
      const usage = val("tokenUsage")?.totals || {};
      const stats = val("sessionStats") || {};
      const activity = val("contextActivity")?.days || {};
      const title = typeof val("title") === "string" ? val("title") : "";
      const workingDirectory = typeof val("workingDirectory") === "string" ? val("workingDirectory") : "";
      const cwd = workingDirectory || m.cwd || "";
      const spineRow = val("spine.cuts");
      const cutState = spineRow && typeof spineRow === "object" && Array.isArray(spineRow.cuts)
        ? { sid: String(spineRow.sid || sid), kinds: spineRow.kinds || {}, savedBy: spineRow.savedBy || {}, cuts: spineRow.cuts }
        : null;
      const usageTotals = {
        uncachedInput: num(usage.uncachedInputTokens),
        output: num(usage.outputTokens),
        cacheRead: num(usage.cacheReadTokens),
        cacheWrite: num(usage.cacheWriteTokens),
      };
      usageTotals.prompt = usageTotals.uncachedInput + usageTotals.cacheRead + usageTotals.cacheWrite;
      const days = {};
      for (const [day, value] of Object.entries(activity)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !value || typeof value !== "object") continue;
        days[day] = { tokens: num(value.tokens), requests: num(value.requests) };
      }
      cachedSummaries.push({
        sid,
        cwd,
        createdAt: m.createdAt || group.createdAt,
        title,
        usage: usageTotals,
        turns: num(stats.turns),
        steps: num(stats.steps),
        days,
        cutState,
        updatedAt: m.updatedAt || group.createdAt,
      });
      if (cwd) cachedCwds.set(sid, cwd);
    }
    for (const [sid, m] of meta) if (m.cwd && !cachedCwds.has(sid)) cachedCwds.set(sid, m.cwd);
  };

  const summaryReader = () => {
    load();
    return cachedSummaries;
  };
  const cwdReader = (sid) => {
    if (typeof sid !== "string" || !sid) return "";
    load();
    if (cachedCwds.has(sid)) return cachedCwds.get(sid);
    const wanted = sid.toLowerCase();
    for (const [key, value] of cachedCwds) if (key.toLowerCase() === wanted) return value;
    return "";
  };
  summaryReader.dispose = closeAll;
  summaryReader.dbPath = () => projFile;
  return { summaryReader, cwdReader, dispose: closeAll };
}
