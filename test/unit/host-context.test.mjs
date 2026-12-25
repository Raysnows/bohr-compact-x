/** 宿主原生上下文窗口覆盖（改窗口只影响下一次请求；绝不在空闲会话主动写 request/context）。 */
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok " + n); } else { fail++; console.log("  FAIL " + n + " " + x); } };

const {
  installHostContextWindow,
  resolveHostContextWindow,
} = await import("../../src/engine/host-context.js");
const HOST_CONTEXT_MODULE = await import("../../src/engine/host-context.js");

function fakeCtx(llm, sessions) {
  const cleanups = [];
  return {
    llm,
    get(name) {
      if (name === "llm") return llm;
      if (name === "sessions") return sessions;
      return undefined;
    },
    effect(fn) {
      const off = fn();
      cleanups.push(off);
      return off;
    },
    cleanups,
  };
}

console.log("1. normalizeModelInfo 覆盖 contextWindow");
{
  const originalCalls = [];
  const original = function normalizeModelInfo(registration, model, raw) {
    originalCalls.push([registration.provider, model, raw.context?.contextWindow]);
    return {
      provider: registration.provider,
      id: model,
      name: raw.name,
      ...(raw.context ? { context: { ...raw.context } } : {}),
      ...(raw.defaultMaxTokens ? { defaultMaxTokens: raw.defaultMaxTokens } : {}),
    };
  };
  class FakeLlm {
    normalizeModelInfo(...args) { return original.apply(this, args); }
  }
  const llm = new FakeLlm();
  const prototypeMethod = llm.normalizeModelInfo;
  let window = 512000;
  const ctx = fakeCtx(llm, null);
  const first = installHostContextWindow(ctx, { getWindow: () => window });
  ok(first.installed === true, "安装成功");
  ok(llm.normalizeModelInfo !== prototypeMethod, "方法已被包装");

  const out = llm.normalizeModelInfo({ provider: "p" }, "m", { name: "M", defaultMaxTokens: 8192 });
  ok(out.context?.contextWindow === 512000, "宿主原本没有 context 时补上 512K：" + JSON.stringify(out.context));
  ok(out.defaultMaxTokens === 8192 && out.provider === "p" && out.id === "m", "其余模型字段原样保留");
  ok(originalCalls.length === 1, "原方法只调用一次");
  const raw = llm.normalizeModelInfo({ provider: "p" }, "m", { name: "M", context: { contextWindow: 128000 } });
  ok(raw.context.contextWindow === 512000, "覆盖宿主识别的小窗口");
  const originalRaw = { provider: "p", id: "m", name: "M", context: { contextWindow: 128000 } };
  window = 0;
  ok(llm.normalizeModelInfo({ provider: "p" }, "m", originalRaw).context.contextWindow === 128000, "窗口设 0 时透传宿主值");
  window = 256000;
  ok(llm.normalizeModelInfo({ provider: "p" }, "m", originalRaw).context.contextWindow === 256000, "窗口切换后下一次调用立即使用新值");

  // 重复安装不能让包装层层叠加
  const second = installHostContextWindow(ctx, { getWindow: () => 1000000 });
  const before = originalCalls.length;
  const doubled = llm.normalizeModelInfo({ provider: "p" }, "m", originalRaw);
  ok(doubled.context.contextWindow === 1000000 && originalCalls.length === before + 1, "重复安装不叠两层包装");
  second.dispose();
  first.dispose();
  ok(llm.normalizeModelInfo === prototypeMethod, "释放后恢复原方法");
  ok(!Object.prototype.hasOwnProperty.call(llm, "normalizeModelInfo"), "恢复为原型方法（不留下自有属性）");
}

console.log("2. 窗口切换不再主动写 request/context（无 run 写入会让 SciX 会话 poison）");
{
  ok(typeof HOST_CONTEXT_MODULE.appendContextWindowEvent === "undefined"
    && typeof HOST_CONTEXT_MODULE.syncSessionContextWindow === "undefined",
    "不再导出即时写 request/context 的函数");
  const { readFileSync } = await import("node:fs");
  const shell = readFileSync(new URL("../../shell.bohrium.js", import.meta.url), "utf8");
  ok(!shell.includes("syncSessionContextWindow") && !shell.includes("onContextWindowSaved"),
    "玻尔入口不在保存窗口 / 创建会话时同步写事件");
  ok(!shell.includes('append("request/context"') && !shell.includes("append('request/context'"),
    "玻尔入口没有手写 request/context 事件");

  let sessionCreatedHooks = 0;
  const llm = {
    normalizeModelInfo(reg, model, raw) {
      return { provider: reg.provider, id: model, name: raw.name };
    },
  };
  const ctx = fakeCtx(llm, { list() { return []; }, get() { throw new Error("不应读取会话"); } });
  ctx.on = (name) => { if (name === "session/created") sessionCreatedHooks += 1; };
  let window = 128000;
  const handle = installHostContextWindow(ctx, { getWindow: () => window });
  ok(handle.installed === true, "窗口覆盖安装成功");
  ok(sessionCreatedHooks === 0, "不订阅 session/created 主动写事件");
  ok(llm.normalizeModelInfo({ provider: "p" }, "m", { name: "M" }).context.contextWindow === 128000,
    "下一个请求解析模型时拿到新窗口");
  window = 256000;
  ok(llm.normalizeModelInfo({ provider: "p" }, "m", { name: "M" }).context.contextWindow === 256000,
    "再切窗口同样只在下一次模型解析生效");
  handle.dispose();
}

console.log("3. 宿主真实窗口只读查询");
{
  const llm = { async resolveModelInfo(provider, model) { return { provider, id: model, name: "M", context: { contextWindow: 999000 } }; } };
  ok(await resolveHostContextWindow(llm, "p", "m") === 999000, "能查到宿主返回的窗口");
  ok(await resolveHostContextWindow(null, "p", "m") === 0, "没有 llm 时安全返回 0");
  ok(await resolveHostContextWindow({ async resolveModelInfo() { throw new Error("no"); } }, "p", "m") === 0,
    "解析失败时安全返回 0");
}

console.log("4. 无 llm 服务时安全降级");
{
  const ctx = fakeCtx(undefined, null);
  const handle = installHostContextWindow(ctx, { getWindow: () => 256000 });
  ok(handle.installed === false, "缺 llm 时报告未安装");
  handle.dispose();
}

console.log("5. Cordis 风格服务代理（每次读函数都套新 Proxy）");
{
  class FakeLlm {
    normalizeModelInfo(registration, model, raw) {
      return {
        provider: registration.provider,
        id: model,
        name: raw.name,
        context: { contextWindow: raw.context?.contextWindow ?? 128000 },
      };
    }
  }
  const target = new FakeLlm();
  const proxy = new Proxy(target, {
    get(t, key) {
      const value = Reflect.get(t, key, t);
      if (typeof key === "symbol") return value;
      if (typeof value === "function") {
        return new Proxy(value, { apply(fn, thisArg, args) { return Reflect.apply(fn, t, args); } });
      }
      return value;
    },
    set(t, key, value) { return Reflect.set(t, key, value); },
  });
  const ctx = fakeCtx(proxy, null);
  const handle = installHostContextWindow(ctx, { getWindow: () => 512000 });
  ok(handle.installed === true, "代理上也能安装成功");
  const read1 = proxy.normalizeModelInfo;
  const read2 = proxy.normalizeModelInfo;
  ok(read1 !== read2, "模拟每次读取都会产生不同的包装函数");
  const result = proxy.normalizeModelInfo({ provider: "p" }, "m", { name: "M" });
  ok(result.context.contextWindow === 512000, "通过代理调用时覆盖生效");
  handle.dispose();
  ok(proxy.normalizeModelInfo({ provider: "p" }, "m", { name: "M" }).context.contextWindow === 128000,
    "释放后代理调用恢复宿主值");
  ok(Object.getOwnPropertyDescriptor(target, "normalizeModelInfo") === undefined,
    "释放后重建目标上没有残留自有方法");
  ok(target[Symbol.for("bohr-compact-x.host-context.v1")] === undefined, "释放后清除 Symbol 补丁状态");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
if (fail) process.exitCode = 1;
