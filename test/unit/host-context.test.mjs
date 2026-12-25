/** 宿主原生上下文窗口覆盖（底部上下文环 / 压缩策略 / 立即刷新）。 */
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok " + n); } else { fail++; console.log("  FAIL " + n + " " + x); } };

const {
  installHostContextWindow,
  appendContextWindowEvent,
  syncSessionContextWindow,
  resolveHostContextWindow,
} = await import("../../src/engine/host-context.js");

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

console.log("2. 追加 request/context 事件立即刷新投影");
{
  let current = { provider: "p", model: "m", contextWindow: 128000, systemPromptUpdate: "in-history" };
  const appended = [];
  const session = {
    append(type, data) { appended.push({ type, data }); current = { ...data }; },
    requestContext() { return current; },
  };
  const sessions = { flush(sessionRef) { flushed.push(sessionRef); return Promise.resolve(); } };
  const flushed = [];
  ok(appendContextWindowEvent(session, 512000, sessions) === true, "窗口不同会追加事件");
  ok(appended.length === 1 && appended[0].type === "request/context", "事件类型是 request/context");
  ok(appended[0].data.contextWindow === 512000, "事件携带新窗口");
  ok(appended[0].data.provider === "p" && appended[0].data.model === "m"
    && appended[0].data.systemPromptUpdate === "in-history", "provider/model/systemPromptUpdate 原样保留");
  ok(appendContextWindowEvent(session, 512000, sessions) === false && appended.length === 1, "窗口相同不重复写事件");
  ok(flushed.length === 1 && flushed[0] === session, "写入后触发宿主 flush");
  ok(appendContextWindowEvent(session, 0, sessions) === true, "跟随宿主时写一个不带 contextWindow 的事件");
  ok(appended.length === 2 && !Object.prototype.hasOwnProperty.call(appended[1].data, "contextWindow"),
    "新事件省略 contextWindow，投影会移除旧窗口");
  ok(appendContextWindowEvent(session, 0, sessions) === false && appended.length === 2, "已经是跟随状态就不重复写");
  ok(appendContextWindowEvent({ requestContext: () => undefined, append() {} }, 512000) === false, "还没有历史请求上下文时不硬写");
}

console.log("3. syncSessionContextWindow 按会话刷新与跟随宿主");
{
  let current = { provider: "p", model: "m", contextWindow: 128000 };
  const appended = [];
  const session = {
    append(type, data) { appended.push({ type, data }); current = { ...data }; },
    requestContext() { return current; },
  };
  const sessions = { get: (sid) => (sid === "s1" ? session : undefined), flush() {} };
  const llm = { async resolveModelInfo(provider, model) { return { provider, id: model, name: "M", context: { contextWindow: 999000 } }; } };
  const ctx = fakeCtx(llm, sessions);

  ok(await syncSessionContextWindow(ctx, "s1", 512000) === true, "有窗口时直接写入");
  ok(appended.at(-1).data.contextWindow === 512000, "写入配置窗口");
  ok(await syncSessionContextWindow(ctx, "missing", 512000) === false, "会话不在 live store 时跳过");

  const sessionB = {
    append(type, data) { appended.push({ type, data }); current = { ...data }; },
    requestContext() { return current; },
  };
  current = { provider: "p", model: "m", contextWindow: 500000 };
  const sessionsB = { get: () => sessionB, flush() {} };
  const ctxB = fakeCtx(llm, sessionsB);
  const before = appended.length;
  ok(await syncSessionContextWindow(ctxB, "s1", 0) === false, "窗口 0 且不要求解析宿主时不发事件");
  ok(appended.length === before, "没有多余事件");
  ok(await syncSessionContextWindow(ctxB, "s1", 0, { resolveHost: true }) === true, "跟随宿主时解析真实容量并写入");
  ok(appended.at(-1).data.contextWindow === 999000, "写入宿主返回的窗口：" + appended.at(-1).data.contextWindow);
  ok(await resolveHostContextWindow(null, "p", "m") === 0, "没有 llm 时安全返回 0");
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
