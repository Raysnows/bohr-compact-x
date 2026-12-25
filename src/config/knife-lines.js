const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/** 1M 窗口下的推荐刀线；窗口缩放用同一组比例，面板也按这组比例预览。 */
export const CONTEXT_WINDOW_BASELINE = 1_000_000;
export const CONTEXT_WINDOW_LINE_RATIOS = Object.freeze({
  minTokens: 0.048,
  pointerTokens: 0.032,
  keepRoundTokens: 0.048,
  chunkMin: 0.008,
  chunkMax: 0.032,
  deepCutAbove: 0.12,
  officialAbove: 0.27,
  bigGate: 0.65,
});

/**
 * 按上下文窗口计算刀线。0/未知窗口返回空对象，调用方保留原来的绝对值。
 * 统一取整到 1k 且不低于 1k，避免 128k 这类窗口算出零头。
 */
export function knifeLinesForWindow(contextWindow) {
  const window = Number(contextWindow);
  if (!Number.isFinite(window) || window <= 0) return {};
  const scaled = (ratio) => Math.max(1000, Math.round((window * ratio) / 1000) * 1000);
  const out = {};
  for (const [key, ratio] of Object.entries(CONTEXT_WINDOW_LINE_RATIOS)) out[key] = scaled(ratio);
  return out;
}

export function normalizeKnifeLines(input = {}) {
  const values = { ...input };
  const fixes = [];
  const put = (name, value) => {
    const before = num(values[name], 0);
    if (before === value) return;
    values[name] = value;
    fixes.push({ name, from: before, to: value });
  };

  const C = Math.max(0, num(values.chunkMax, 0));
  if (num(values.chunkMin, 0) > C) put("chunkMin", C);
  if (num(values.keepRoundTokens, 0) < C) put("keepRoundTokens", C);
  const stop = Math.max(num(values.keepRoundTokens, 0), C);
  const minTokens = num(values.minTokens, 0);

  let mid = num(values.deepCutAbove, 0) > 0 ? num(values.deepCutAbove, 0) : 0;
  let big = num(values.officialAbove, 0) > 0 ? num(values.officialAbove, 0) : 0;
  let gate = num(values.bigGate, 0);
  if (mid > 0) {
    const floor = Math.max(stop + C, minTokens);
    if (mid < floor) { mid = floor; put("deepCutAbove", mid); }
  }
  if (big > 0) {
    const floor = Math.max((mid > 0 ? mid : stop) + C, minTokens);
    if (big < floor) { big = floor; put("officialAbove", big); }
  }
  if (big > 0) {
    if (gate < big) { gate = big; put("bigGate", gate); }
  } else if (mid > 0) {
    if (gate < mid + C) { gate = mid + C; put("bigGate", gate); }
  }
  if (mid > 0) {
    const ceiling = big > 0 ? big : gate;
    const room = Math.max(0, ceiling - mid);
    const span = num(values.mergeMaxSpan, 0);
    const maxSpan = Math.max(1, Math.floor(room / Math.max(1, C)));
    if (span > maxSpan) put("mergeMaxSpan", maxSpan);
  }
  return { values, fixes };
}
