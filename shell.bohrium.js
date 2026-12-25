import { loadBase, loadSchema, resetHostCompactionBase, setHostCompactionBase, STOCK_ENGINE } from "./src/engine/adapter.js";
import { configSchema, engineConfig } from "./src/config/settings.js";
import { installSettingsBridge } from "./src/config/bridge.js";
import { installPruneHook } from "./src/recall/prune-hook.js";
import { registerRecallTools } from "./src/recall/tool.js";
import { spineProjectionDefinition } from "./src/engine/projection.js";
import { readGlobalStats } from "./src/engine/stats.js";
import { DEFAULTS, readSettings } from "./src/config/settings.js";
import { presetLayerFor } from "./src/config/presets.js";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";
import { docsFor } from "./src/config/docs.js";
import { shadowDirectory, sessionDir } from "./src/engine/shadow.js";
import { defaultV2, v2Enabled } from "./src/recall/store-switch.js";
import { installHostContextWindow, syncSessionContextWindow } from "./src/engine/host-context.js";
import { createBrainScopeReader, createBrainTimelineReader } from "./src/engine/brain-timeline.js";

// SciX persists sessions in brain.db; there is no zstd session log under
// DSH_HOME/sessions for the v2 backend to index. Let its captures store raw
// text in the fallback zstd store instead of failing with missing-session-log.
if (process.env.SPINE_SESSIONLESS === undefined) process.env.SPINE_SESSIONLESS = "1";

let Engine = null;
let Stock = null;
let loadError = null;
let Schema = null;
let brainTimeline = null;
let brainScope = null;

function brainScopeReader(ctx) {
  if (brainScope) return brainScope;
  try {
    brainScope = createBrainScopeReader({ ctx, logger: ctx?.logger });
  } catch (error) {
    ctx?.logger?.debug?.("spine: brain scope reader skipped: " + reasonText(error));
    brainScope = { summaryReader: () => [], cwdReader: () => "" };
  }
  return brainScope;
}

function brainTimelineReader(ctx) {
  if (brainTimeline) return brainTimeline;
  try {
    brainTimeline = createBrainTimelineReader({ ctx, logger: ctx?.logger });
  } catch (error) {
    ctx?.logger?.debug?.("spine: brain timeline reader skipped: " + reasonText(error));
    brainTimeline = () => null;
  }
  return brainTimeline;
}

if (process.env.SPINE_ENGINE_FAIL === "import") {
  loadError = new Error("spine: engine import refused");
} else {
  try {
    const engine = await import("./src/engine/index.js");
    Engine = engine.default;
  } catch (error) {
    loadError = error instanceof Error ? error : new Error(String(error));
  }
}

try {
  const stock = await loadBase();
  Stock = stock.BasicCompactionEngine;
} catch (error) {
  if (!loadError) loadError = error instanceof Error ? error : new Error(String(error));
}

try {
  const schema = await loadSchema();
  Schema = configSchema(schema.default, Stock?.Config);
} catch {
  Schema = null;
}

function reasonText(error) {
  return error instanceof Error ? error.message : String(error);
}

export function preflightConfig(config = {}) {
  return engineConfig(config);
}

function compactionRecord(ctx) {
  const key = ctx?.[Symbol.for("cordis.isolate")]?.compaction;
  return key === undefined ? undefined : ctx?.reflect?.store?.[key];
}

function providerModuleName(record) {
  const fiber = record?.fiber ?? record?.ctx?.fiber;
  try {
    return fiber?.entry?.options?.name
      ?? fiber?.runtime?.name
      ?? fiber?.name
      ?? "";
  } catch {
    return "";
  }
}

function releaseCompaction(ctx, previous) {
  const store = ctx?.reflect?.store;
  const key = ctx?.[Symbol.for("cordis.isolate")]?.compaction;
  const current = compactionRecord(ctx);
  const currentFiber = current?.fiber ?? current?.ctx?.fiber;
  const contextFiber = ctx?.fiber;
  if (!current || current === previous || currentFiber !== contextFiber) return false;
  delete store[key];
  if (contextFiber?.store?.compaction === current) delete contextFiber.store.compaction;
  return true;
}

function detachRootStockCompaction(ctx) {
  const store = ctx?.reflect?.store;
  const current = compactionRecord(ctx);
  const key = ctx?.[Symbol.for("cordis.isolate")]?.compaction;
  const fiber = current?.fiber ?? current?.ctx?.fiber;
  if (!current || fiber === ctx?.fiber) return false;
  if (providerModuleName(current) !== STOCK_ENGINE) return false;
  if (compactionRecord(ctx) !== current) return false;
  const fiberStore = fiber?.store;
  if (fiberStore?.compaction === current) delete fiberStore.compaction;
  delete store[key];
  return { store, key, current, fiber, fiberStore };
}

function commitRootStockCompaction(replacement) {
  if (!replacement || replacement.committed) return false;
  replacement.committed = true;
  try {
    const pending = replacement.fiber?.dispose?.();
    pending?.catch?.(() => {});
  } catch {}
  return true;
}

function rollbackRootStockCompaction(replacement) {
  if (!replacement || replacement.committed) return false;
  const current = replacement.store?.[replacement.key];
  if (current !== undefined && current !== replacement.current) return false;
  replacement.store[replacement.key] = replacement.current;
  if (replacement.fiberStore && replacement.fiberStore.compaction === undefined) {
    replacement.fiberStore.compaction = replacement.current;
  }
  return true;
}

export function releaseRootStockCompaction(ctx, { deferDispose = false } = {}) {
  const replacement = detachRootStockCompaction(ctx);
  if (!replacement) return false;
  if (deferDispose) {
    replacement.committed = false;
    replacement.commit = () => commitRootStockCompaction(replacement);
    replacement.rollback = () => rollbackRootStockCompaction(replacement);
    return replacement;
  }
  commitRootStockCompaction(replacement);
  return true;
}

const REPO_URL = "https://github.com/Raysnows/bohr-compact-x";
const ISSUES_URL = REPO_URL + "/issues";

let latestConfig = null;

function contextWindowSetting(config = latestConfig) {
  try {
    return Math.max(0, Number(readSettings(config || {}, process.env, null).contextWindow) || 0);
  } catch {
    return 0;
  }
}

function reconcileSessionContext(ctx, sid, { resolveHost = false } = {}) {
  return syncSessionContextWindow(ctx, sid, contextWindowSetting(latestConfig), { resolveHost })
    .catch((error) => {
      ctx?.logger?.debug?.("spine: context window sync skipped: " + reasonText(error));
      return false;
    });
}

function reconcileLiveSessions(ctx, options = {}) {
  let sessions;
  try { sessions = ctx?.get?.("sessions") ?? ctx?.sessions; } catch { sessions = undefined; }
  let live = [];
  try { live = sessions?.list?.() || []; } catch {}
  for (const session of live) {
    const sid = typeof session?.id === "string" ? session.id : "";
    if (sid) reconcileSessionContext(ctx, sid, options);
  }
}

function installNativeContextWindow(ctx) {
  const handle = installHostContextWindow(ctx, {
    getWindow: () => contextWindowSetting(latestConfig),
  });
  if (!handle.installed) {
    ctx?.logger?.debug?.("spine: host context window override unavailable");
    return;
  }
  reconcileLiveSessions(ctx);
  try {
    ctx.on?.("session/created", (session) => {
      const sid = typeof session?.id === "string" ? session.id : "";
      if (!sid) return;
      setImmediate(() => { reconcileSessionContext(ctx, sid); });
    });
  } catch (error) {
    ctx?.logger?.debug?.("spine: context window session hook skipped: " + reasonText(error));
  }
}

function pluginDir() {
  try { return dirname(fileURLToPath(import.meta.url)); } catch { return ""; }
}

function ownVersion(dir) {
  if (!dir) return "";
  try { return String(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version || ""); } catch { return ""; }
}

let zod = null;
try { zod = (await import("zod")).z; } catch {}

function installCutsProjection(ctx) {
  try {
    const projections = ctx?.get?.("sessionProjections");
    if (!projections?.register) return;
    const here = pluginDir();
    const definition = spineProjectionDefinition({
      zod,
      shadowDir: (sid) => {
        try { return sessionDir(shadowDirectory(), sid || "__default__"); } catch { return ""; }
      },
      settingsReader: (sid) => readSettings(latestConfig || {}, process.env, presetLayerFor(sid || "")),
      globalStatsReader: () => readGlobalStats({ dir: shadowDirectory() }),
      timelineReader: brainTimelineReader(ctx),
      defaults: DEFAULTS,
      docs: docsFor(here, { repo: REPO_URL, issues: ISSUES_URL, version: ownVersion(here) }),
    });
    let handle = null;
    let disposed = false;
    Promise.resolve(projections.register(definition))
      .then((registered) => {
        handle = registered;
        if (disposed) { try { registered?.dispose?.(); } catch {} }
      })
      .catch((error) => ctx?.logger?.debug?.(`spine: cuts projection skipped: ${reasonText(error)}`));
    ctx?.effect?.(() => () => {
      disposed = true;
      try { handle?.dispose?.(); } catch {}
    }, "spine: cuts projection");
  } catch (error) {
    ctx?.logger?.debug?.(`spine: cuts projection unavailable: ${reasonText(error)}`);
  }
}

function installPanelBridge(ctx) {
  try {
    const here = pluginDir();
    installSettingsBridge(ctx, {
      getConfig: () => latestConfig || {},
      allowDesktopOrigin: true,
      docs: docsFor(here, { repo: REPO_URL, issues: ISSUES_URL, version: ownVersion(here) }),
      timelineReader: brainTimelineReader(ctx),
      summaryReader: brainScopeReader(ctx).summaryReader,
      cwdReader: brainScopeReader(ctx).cwdReader,
      onContextWindowSaved: async ({ sid }) => {
        if (sid) await reconcileSessionContext(ctx, sid, { resolveHost: true });
        reconcileLiveSessions(ctx, { resolveHost: true });
      },
    });
  } catch (error) {
    ctx?.logger?.debug?.("spine: settings bridge skipped: " + String(error?.message ?? error));
  }
}

function visibleTakeover(ctx, reason) {
  const line = `spine: ${MARK}。${reason}`;
  console.error(line);
  ctx?.logger?.warn?.(line);
}

const MARK = "本会话未接管";

/**
 * Bohrium Science Space entry.
 *
 * SciX keeps the stock compaction row in its core cordis.yml, and bundle
 * patches cannot edit core rows. The stock provider is replaced at runtime
 * once it appears on ctx.compaction; if the plugin loads first, it waits for
 * the stock provider with an internal/service listener instead of racing it.
 */
export default class LiveCompactEntry {
  static inject = ["llm", "tokenMeter", "sessions"];
  static Config = Schema || Stock?.Config || Engine?.Config;

  constructor(ctx, config) {
    try { latestConfig = config || {}; } catch {}
    installNativeContextWindow(ctx);
    installCutsProjection(ctx);
    installPanelBridge(ctx);
    try { registerRecallTools(ctx, ctx.get?.("tools")); } catch (error) { ctx?.logger?.debug?.("spine: recall tools skipped: " + String(error?.message ?? error)); }
    if (v2Enabled()) {
      try {
        const backend = defaultV2();
        const attachPruneHook = (targetCtx) => {
          const pruner = targetCtx?.get?.("toolResultPruner");
          if (!pruner) return;
          targetCtx.effect?.(() => installPruneHook(pruner, backend.fallback), "spine v2: prune hook");
        };
        if (typeof ctx.inject === "function") {
          try { ctx.inject(["toolResultPruner"], attachPruneHook); } catch { attachPruneHook(ctx); }
        } else {
          attachPruneHook(ctx);
        }
      } catch {}
    }

    const previousCompaction = compactionRecord(ctx);
    let cause = loadError;
    let resolvedConfig;
    if (!cause) {
      try {
        resolvedConfig = preflightConfig(config);
      } catch (error) {
        cause = error instanceof Error ? error : new Error(String(error));
      }
    }
    const canRun = !cause && Boolean(Engine) && Boolean(resolvedConfig);
    if (!canRun) {
      visibleTakeover(ctx, cause ? reasonText(cause) : "spine: engine missing");
      return;
    }

    let settled = false;
    let takingOver = false;
    const attempt = () => {
      if (settled || takingOver) return false;
      const current = compactionRecord(ctx);
      if (!current) return false;
      if (providerModuleName(current) !== STOCK_ENGINE) {
        visibleTakeover(ctx, "当前压缩服务不是宿主原版 compaction-basic，保持不动");
        settled = true;
        return false;
      }
      const replacement = releaseRootStockCompaction(ctx, { deferDispose: true });
      if (!replacement) return false;
      takingOver = true;
      try {
        const stockInstance = current?.value;
        const baseClass = stockInstance?.constructor;
        if (!setHostCompactionBase(baseClass)) throw new Error("spine: host compaction class unavailable");
        new Engine(ctx, config, resolvedConfig);
        replacement.commit?.();
        settled = true;
        return true;
      } catch (error) {
        cause = error instanceof Error ? error : new Error(String(error));
        releaseCompaction(ctx, previousCompaction);
        replacement.rollback?.();
        resetHostCompactionBase();
        settled = true;
        visibleTakeover(ctx, `本会话未接管。` + reasonText(cause));
        return false;
      } finally {
        takingOver = false;
      }
    };

    if (attempt()) return;
    if (settled || compactionRecord(ctx)) return;

    // Stock compaction had not been provided yet when this plugin activated.
    // Wait for it, then replace it under this (already active) plugin fiber.
    try {
      const off = ctx.on("internal/service", (name) => {
        if (name !== "compaction" || settled) return;
        attempt();
      }, { global: true });
      ctx.effect?.(() => () => { try { off?.(); } catch {} }, "spine: stock compaction waiter");
    } catch (error) {
      visibleTakeover(ctx, `无法等待宿主压缩服务：` + reasonText(error));
    }
  }
}
