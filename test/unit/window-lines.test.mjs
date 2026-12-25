/** 上下文窗口设置与按窗口比例缩放刀线。 */
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok " + n); } else { fail++; console.log("  FAIL " + n + " " + x); } };

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "spine-window-lines-"));
process.env.SPINE_SETTINGS_FILE = join(dir, "spine-settings.json");
process.env.SPINE_PRESETS_FILE = join(dir, "spine-presets.json");
process.env.SPINE_SHADOW_DIR = join(dir, "shadow");

const { knifeLinesForWindow, normalizeKnifeLines, CONTEXT_WINDOW_LINE_RATIOS } = await import("../../src/config/knife-lines.js");
const { readSettings, writeOverrides, describeSettings } = await import("../../src/config/settings.js");
const { CURRENT_BASELINE } = await import("../../src/config/migrate.js");

console.log("1. 1M 基准比例");
{
  const lines = knifeLinesForWindow(1000000);
  ok(lines.minTokens === CURRENT_BASELINE.minTokens, "小刀起点与当前基线一致：" + lines.minTokens);
  ok(lines.keepRoundTokens === CURRENT_BASELINE.keepRoundTokens, "收尾线与当前基线一致：" + lines.keepRoundTokens);
  ok(lines.chunkMin === CURRENT_BASELINE.chunkMin && lines.chunkMax === CURRENT_BASELINE.chunkMax,
    "一刀上下限与当前基线一致：" + lines.chunkMin + "/" + lines.chunkMax);
  ok(lines.deepCutAbove === CURRENT_BASELINE.deepCutAbove, "中刀线与当前基线一致：" + lines.deepCutAbove);
  ok(lines.officialAbove === CURRENT_BASELINE.officialAbove, "大刀线与当前基线一致：" + lines.officialAbove);
  ok(lines.bigGate === CURRENT_BASELINE.bigGate, "停切线与当前基线一致：" + lines.bigGate);
  ok(lines.pointerTokens === CURRENT_BASELINE.pointerTokens, "指针阈值与当前基线一致：" + lines.pointerTokens);
  ok(Object.keys(lines).length === Object.keys(CONTEXT_WINDOW_LINE_RATIOS).length, "比例表里的每一项都算出来");
  ok(JSON.stringify(knifeLinesForWindow(0)) === "{}" && JSON.stringify(knifeLinesForWindow(-1)) === "{}", "0/负数窗口不缩放");
  ok(JSON.stringify(knifeLinesForWindow("")) === "{}" && JSON.stringify(knifeLinesForWindow(undefined)) === "{}", "空窗口不缩放");
}

console.log("2. 按窗口缩放");
{
  const at400 = knifeLinesForWindow(400000);
  ok(at400.minTokens === 19000 && at400.keepRoundTokens === 19000, "400k：小刀 19k / 收尾 19k：" + JSON.stringify(at400));
  ok(at400.chunkMin === 3000 && at400.chunkMax === 13000, "400k：一刀 3k–13k：" + JSON.stringify(at400));
  ok(at400.deepCutAbove === 48000 && at400.officialAbove === 108000 && at400.bigGate === 260000,
    "400k：中刀 48k / 大刀 108k / 停切 260k：" + JSON.stringify(at400));
  const at128 = knifeLinesForWindow(128000);
  ok(at128.minTokens === 6000 && at128.chunkMin === 1000 && at128.chunkMax === 4000,
    "128k：小刀 6k / 一刀 1k–4k：" + JSON.stringify(at128));
  ok(at128.deepCutAbove === 15000 && at128.officialAbove === 35000 && at128.bigGate === 83000,
    "128k：中刀 15k / 大刀 35k / 停切 83k：" + JSON.stringify(at128));
  const tiny = normalizeKnifeLines({ ...knifeLinesForWindow(16000), mergeMaxSpan: 4 }).values;
  ok(tiny.deepCutAbove >= tiny.keepRoundTokens + tiny.chunkMax, "极小窗口归一化后中刀仍留足一刀");
  ok(tiny.mergeMaxSpan <= 2, "极小窗口的中刀窗口被自动收窄：" + tiny.mergeMaxSpan);
}

console.log("3. readSettings 按窗口提供默认刀线，显式值优先");
{
  const e = readSettings({ contextWindow: 400000 }, {});
  ok(e.contextWindow === 400000, "窗口值保留");
  ok(e.chunkMax === 13000 && e.deepCutAbove === 48000 && e.officialAbove === 108000 && e.bigGate === 260000,
    "400k 未显式填写的刀线按比例：" + [e.chunkMax, e.deepCutAbove, e.officialAbove, e.bigGate].join("/"));
  ok(e.pointerTokens === 13000, "指针阈值跟随缩放后的一刀上限：" + e.pointerTokens);
  const off = readSettings({ contextWindow: 400000, deepCutAbove: 0, officialAbove: 0, bigGate: 0 }, {});
  ok(off.deepCutAbove === 0 && off.officialAbove === 0 && off.bigGate === 0,
    "显式关掉中刀/大刀时不被窗口默认值盖住：" + [off.deepCutAbove, off.officialAbove, off.bigGate].join("/"));
  const fixed = readSettings({ contextWindow: 400000, chunkMax: 999999, minTokens: 777777 }, {});
  ok(fixed.chunkMax === 999999 && fixed.minTokens === 777777, "显式绝对刀线优先于窗口默认值：" + fixed.chunkMax + "/" + fixed.minTokens);
  const env = readSettings({}, { SPINE_CONTEXT_WINDOW: "128000" });
  ok(env.chunkMax === 4000 && env.deepCutAbove === 15000 && env.officialAbove === 35000, "环境变量可指定窗口并缩放");
  const layerOnly = readSettings({}, {}, { contextWindow: 256000 });
  ok(layerOnly.contextWindow === 0, "按会话/工作区的自定义档不拥有全局窗口");
  const layerAndGlobal = readSettings({}, { SPINE_CONTEXT_WINDOW: "512000" }, { contextWindow: 256000, officialAbove: 300000 });
  ok(layerAndGlobal.contextWindow === 512000 && layerAndGlobal.officialAbove === 300000,
    "自定义档的显式刀线优先于窗口默认值");
  const none = readSettings({}, {});
  ok(none.contextWindow === 0 && none.deepCutAbove === 120000 && none.officialAbove === 270000 && none.chunkMax === 32000,
    "没设窗口时用推荐档默认值");
}

console.log("4. 保存/清除窗口设置");
{
  await writeOverrides({ contextWindow: 128000 });
  ok(readSettings({}, {}).chunkMax === 4000, "文件里的窗口立即驱动默认刀线");
  const described = describeSettings({});
  ok(described.effective.contextWindow === 128000 && described.defaults.contextWindow === 0, "describe 带出窗口生效值与默认值");
  await writeOverrides({ contextWindow: null });
  ok(!Object.prototype.hasOwnProperty.call(JSON.parse(readFileSync(join(dir, "spine-settings.json"), "utf8")), "contextWindow"),
    "清空窗口后文件里没有该项");
  ok(readSettings({}, {}).contextWindow === 0, "清空窗口后回到自动");
  ok(readSettings({}, {}).chunkMax === 32000 && readSettings({}, {}).deepCutAbove === 120000, "清空后回到未缩放的推荐档默认值");
  writeFileSync(join(dir, "spine-settings.json"), JSON.stringify({ contextWindow: 128000, deepCutAbove: 120000 }), "utf8");
  const old = readSettings({}, {});
  ok(old.chunkMax === 4000 && old.deepCutAbove === 120000, "显式写入的中刀线优先于窗口默认值");
}

console.log("5. 切换窗口时整套保存的刀线跟着比例走，自定义值保留");
{
  writeFileSync(join(dir, "spine-settings.json"), JSON.stringify({
    contextWindow: 1000000,
    minTokens: 48000, keepRounds: 3, keepRoundTokens: 48000,
    chunkMin: 8000, chunkMax: 32000, deepCutAbove: 120000,
    officialAbove: 270000, bigGate: 650000, mergeMaxSpan: 4,
  }), "utf8");
  await writeOverrides({ contextWindow: 256000 });
  const after = readSettings({}, {});
  ok(after.contextWindow === 256000 && after.minTokens === 12000 && after.keepRoundTokens === 12000 && after.chunkMin === 2000 && after.chunkMax === 8000,
    "从 1M 切到 256K 后小刀/一刀按比例：" + [after.minTokens, after.keepRoundTokens, after.chunkMin, after.chunkMax].join("/"));
  ok(after.deepCutAbove === 31000 && after.officialAbove === 69000 && after.bigGate === 166000 && after.pointerTokens === 8000,
    "中刀/大刀/停切线/指针阈值按比例：" + [after.deepCutAbove, after.officialAbove, after.bigGate, after.pointerTokens].join("/"));
  const stored = JSON.parse(readFileSync(join(dir, "spine-settings.json"), "utf8"));
  ok(stored.contextWindow === 256000 && stored.deepCutAbove === undefined && stored.bigGate === undefined && stored.mergeMaxSpan === 4,
    "等旧窗口默认值的整存刀线被清掉（交给新窗口默认值），非窗口项保留");

  writeFileSync(join(dir, "spine-settings.json"), JSON.stringify({
    contextWindow: 256000, minTokens: 60000, keepRoundTokens: 12000, chunkMin: 2000, chunkMax: 8000,
    deepCutAbove: 31000, officialAbove: 69000, bigGate: 166000,
  }), "utf8");
  await writeOverrides({ contextWindow: 1000000 });
  const back = readSettings({}, {});
  ok(back.minTokens === 60000, "偏离窗口默认值的自定义 minTokens 60k 保留：" + back.minTokens);
  ok(back.keepRoundTokens === 48000 && back.chunkMax === 32000 && back.deepCutAbove === 120000 && back.officialAbove === 270000 && back.bigGate === 650000,
    "其余上一窗口默认值切回 1M 后回到 1M 基线：" + [back.keepRoundTokens, back.chunkMax, back.deepCutAbove, back.officialAbove, back.bigGate].join("/"));

  writeFileSync(join(dir, "spine-settings.json"), JSON.stringify({
    contextWindow: 256000, minTokens: 12000, keepRoundTokens: 12000, chunkMin: 2000, chunkMax: 8000,
    deepCutAbove: 31000, officialAbove: 69000, bigGate: 166000, mergeMaxSpan: 4,
  }), "utf8");
  await writeOverrides({ contextWindow: null });
  const followed = readSettings({}, {});
  ok(followed.contextWindow === 0 && followed.minTokens === 48000 && followed.deepCutAbove === 120000 && followed.officialAbove === 270000 && followed.bigGate === 650000,
    "切回跟随宿主后刀线回到 1M 基线：" + [followed.contextWindow, followed.minTokens, followed.deepCutAbove, followed.officialAbove, followed.bigGate].join("/"));
}

rmSync(dir, { recursive: true, force: true });
console.log("\n通过 " + pass + " / 失败 " + fail);
if (fail) process.exitCode = 1;
