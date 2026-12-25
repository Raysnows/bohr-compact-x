import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { recallEventBody } from "./log-reader.js";

/**
 * SciX has no per-session zstd log, but every event is persisted in
 * `<brainDataDir>/brain.db` (`events.data` is the complete JSON event).
 * Recall/search use this read-only fallback for events that have no raw tool
 * backup (assistant reasoning, tool-call arguments, checkpoints, prose).
 * `node:sqlite` is loaded lazily so DSH runtimes that never take this path do
 * not import it.
 */
let db = null;
let dbFile = "";
let sqliteChecked = false;
let sqliteRequire = null;
let selectEvent = null;
let failed = false;

function brainDataDir() {
  const explicit = process.env.SPINE_BRAIN_DIR || process.env.BRAIN_DATA_DIR;
  if (explicit) return explicit;
  const dshHome = process.env.DSH_HOME;
  if (dshHome) return dirname(dirname(dshHome));
  const home = homedir();
  return home ? join(home, ".bohrium") : "";
}

function databaseClass() {
  if (sqliteRequire) return sqliteRequire;
  try {
    const require = createRequire(import.meta.url);
    const mod = require("node:sqlite");
    if (mod && typeof mod.DatabaseSync === "function") sqliteRequire = mod.DatabaseSync;
  } catch {}
  sqliteChecked = true;
  return sqliteRequire;
}

function ensureDb() {
  if (failed) return null;
  const file = brainDataDir() ? join(brainDataDir(), "brain.db") : "";
  if (!file || !existsSync(file)) return null;
  if (db && dbFile === file) return db;
  if (db) { try { db.close(); } catch {} db = null; dbFile = ""; selectEvent = null; }
  const DatabaseSync = databaseClass();
  if (!DatabaseSync) { failed = true; return null; }
  try {
    db = new DatabaseSync(file, { readOnly: true });
  } catch {
    try { db = new DatabaseSync(file); } catch { failed = true; return null; }
  }
  try {
    selectEvent = db.prepare("SELECT data FROM events WHERE session_id = ? AND seq = ?");
  } catch {
    try { db.close(); } catch {}
    db = null; failed = true; return null;
  }
  dbFile = file;
  return db;
}

export function brainRecallBody(sid, seq) {
  if (!sid || !Number.isFinite(Number(seq))) return null;
  if (process.env.SPINE_SESSIONLESS !== "1" && !process.env.SPINE_BRAIN_DIR && !process.env.BRAIN_DATA_DIR) return null;
  const handle = ensureDb();
  if (!handle || !selectEvent) return null;
  try {
    const row = selectEvent.get(sid, Number(seq));
    if (!row || typeof row.data !== "string" || !row.data) return null;
    const event = JSON.parse(row.data);
    const text = recallEventBody(event);
    return typeof text === "string" && text ? text : null;
  } catch { return null; }
}

export function resetBrainRecallCache() {
  if (db) { try { db.close(); } catch {} }
  db = null; dbFile = ""; selectEvent = null; failed = false;
  sqliteRequire = null; sqliteChecked = false;
}
