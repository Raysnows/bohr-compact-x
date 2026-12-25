/**
 * Host-native context window override.
 *
 * The composer's context ring reads the session's `contextPressure` projection,
 * which only learns `contextWindow` from `request/context` events. Those events
 * are built from `LlmService.normalizeModelInfo()`. Wrapping that one method
 * makes the next request use the configured window and also feeds the same
 * window to the host's compaction pressure calculations (they resolve model
 * info through the same service). For a window change made while a session is
 * already open, we append an equivalent `request/context` event so the native
 * ring updates immediately instead of waiting for the next model call.
 *
 * Cordis exposes services through context proxies: function reads are wrapped
 * again on every access, so identity checks like `llm.normalizeModelInfo ===
 * wrapper` are invalid. Keep patch state on a Symbol (proxied through without
 * wrapping) and inspect the underlying property descriptor to verify.
 */
const PATCH_STATE = Symbol.for("bohr-compact-x.host-context.v1");

function positiveWindow(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function rawMethodInfo(obj, name) {
  const own = Object.getOwnPropertyDescriptor(obj, name);
  if (own) return { hadOwn: true, raw: own.value };
  let proto = Object.getPrototypeOf(obj);
  while (proto) {
    const desc = Object.getOwnPropertyDescriptor(proto, name);
    if (desc) return { hadOwn: false, raw: desc.value };
    proto = Object.getPrototypeOf(proto);
  }
  return { hadOwn: false, raw: undefined };
}

export function installHostContextWindow(ctx, options = {}) {
  const getWindow = typeof options.getWindow === "function" ? options.getWindow : () => 0;
  const llm = ctx?.get?.("llm") ?? ctx?.llm;
  if (!llm || typeof llm.normalizeModelInfo !== "function") {
    return { installed: false, dispose() {} };
  }

  const existing = llm[PATCH_STATE];
  if (existing && typeof existing.wrapper === "function") {
    existing.refs += 1;
    existing.getWindow = getWindow;
    return { installed: true, dispose: stateHandle(llm, existing) };
  }

  const originalProxy = llm.normalizeModelInfo;
  const info = rawMethodInfo(llm, "normalizeModelInfo");
  const state = {
    refs: 1,
    getWindow,
    originalProxy,
    raw: info.raw,
    hadOwn: info.hadOwn,
    wrapper: null,
    released: false,
  };
  const wrapper = function normalizeModelInfoWithWindow(...args) {
    const modelInfo = state.originalProxy.apply(this, args);
    const window = positiveWindow(state.getWindow());
    if (!window || !modelInfo || typeof modelInfo !== "object") return modelInfo;
    const context = modelInfo.context && typeof modelInfo.context === "object"
      ? { ...modelInfo.context, contextWindow: window }
      : { contextWindow: window };
    return { ...modelInfo, context };
  };
  state.wrapper = wrapper;

  try {
    llm.normalizeModelInfo = wrapper;
    llm[PATCH_STATE] = state;
  } catch {
    try { restorePatch(llm, state); } catch {}
    return { installed: false, dispose() {} };
  }
  const installedDesc = Object.getOwnPropertyDescriptor(llm, "normalizeModelInfo");
  if (llm[PATCH_STATE] !== state || !installedDesc || installedDesc.value !== wrapper) {
    try { restorePatch(llm, state); } catch {}
    return { installed: false, dispose() {} };
  }

  let off = null;
  try {
    off = ctx?.effect?.(() => () => releasePatch(llm, state), "spine: host context window");
  } catch {}
  let done = false;
  return {
    installed: true,
    dispose() {
      if (done) return;
      done = true;
      if (typeof off === "function") {
        try { off(); } catch {}
      } else {
        releasePatch(llm, state);
      }
    },
  };
}

function stateHandle(llm, state) {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    releasePatch(llm, state);
  };
}

function restorePatch(llm, state) {
  try {
    if (state.hadOwn && typeof state.raw === "function") llm.normalizeModelInfo = state.raw;
    else delete llm.normalizeModelInfo;
  } catch {}
  try { delete llm[PATCH_STATE]; } catch {}
}

function releasePatch(llm, state) {
  if (!state || state.released) return;
  state.refs -= 1;
  if (state.refs > 0) return;
  state.released = true;
  if (llm[PATCH_STATE] !== state) return;
  restorePatch(llm, state);
}

/** Resolve the host's own capacity, bypassing the override only because the
 *  settings change has already been written when this is called. */
export async function resolveHostContextWindow(llm, provider, model) {
  if (!llm || typeof llm.resolveModelInfo !== "function" || !provider || !model) return 0;
  try {
    const info = await llm.resolveModelInfo(provider, model);
    return positiveWindow(info?.context?.contextWindow);
  } catch {
    return 0;
  }
}

/**
 * Append a non-surface `request/context` event matching the last request so
 * `contextPressure` (and therefore the native composer ring) updates now.
 * Returns true only when an event was actually appended.
 */
export function appendContextWindowEvent(session, window, sessions) {
  if (!session || typeof session.append !== "function" || typeof session.requestContext !== "function") return false;
  let current;
  try { current = session.requestContext(); } catch { return false; }
  if (!current || typeof current.provider !== "string" || typeof current.model !== "string") return false;

  const next = positiveWindow(window);
  const previous = positiveWindow(current.contextWindow);
  if (next === previous) return false;

  const data = { ...current };
  delete data.contextWindow;
  if (next > 0) data.contextWindow = next;
  try {
    session.append("request/context", data);
  } catch {
    return false;
  }
  try {
    const pending = sessions?.flush?.(session);
    if (pending && typeof pending.catch === "function") pending.catch(() => {});
  } catch {}
  return true;
}

/**
 * Update one live session to the configured global window. With
 * `resolveHost: true`, a zero configured window re-resolves the host's real
 * capacity and writes that value (or removes the field) before returning.
 */
export async function syncSessionContextWindow(ctx, sid, window, options = {}) {
  if (typeof sid !== "string" || !sid) return false;
  const sessions = ctx?.get?.("sessions") ?? ctx?.sessions;
  const session = sessions?.get?.(sid);
  if (!session) return false;

  let target = positiveWindow(window);
  if (!target) {
    if (!options.resolveHost) return false;
    let current;
    try { current = session.requestContext?.(); } catch { current = undefined; }
    if (!current?.provider || !current?.model) return false;
    const llm = ctx?.get?.("llm") ?? ctx?.llm;
    target = await resolveHostContextWindow(llm, current.provider, current.model);
  }
  return appendContextWindowEvent(session, target, sessions);
}
