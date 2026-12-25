export const STOCK_ENGINE = "@deepseek-ai/dsh-compaction-basic";

let Vendored = null;
let HostBase = null;

async function loadVendor() {
  if (!Vendored) {
    const mod = await import("../vendor/compaction-bundle.js");
    Vendored = mod.BasicCompactionEngine;
    Object.setPrototypeOf(DynamicBasicCompactionEngine.prototype, Vendored.prototype);
    if (!HostBase) Object.setPrototypeOf(DynamicBasicCompactionEngine, Vendored);
  }
  return import("../vendor/compaction-bundle.js");
}

/**
 * A base class whose prototype chain can be pointed at the host's live
 * compaction-basic implementation at takeover time.
 *
 * SciX bundles a customized BasicCompactionEngine (reactive options,
 * maxThresholdTokens, presetCompactionFor) and checks `instanceof
 * BasicCompactionEngine` internally, but does not expose that package to
 * external plugins. Extending the stock instance's constructor at runtime
 * keeps `instanceof`, error classes and host-only policy behavior intact.
 */
export class DynamicBasicCompactionEngine {
  constructor(ctx, config) {
    const Base = HostBase || Vendored;
    if (!Base) throw new Error("spine: compaction base class is not loaded");
    const options = HostBase ? hostOptions(config) : config;
    const instance = new Base(ctx, options);
    Object.setPrototypeOf(instance, new.target.prototype);
    return instance;
  }
}

function hostOptions(config) {
  const source = config && typeof config === "object" ? config : {};
  const policies = Array.isArray(source.modelPolicies) ? source.modelPolicies : [];
  return {
    ...source,
    // SciX's BasicCompactionEngine reads modelPolicies through a reactive
    // binding; its plugin-level catalog service appends additional policies.
    modelPolicies: { get: () => policies },
  };
}

export function setHostCompactionBase(ctor) {
  if (typeof ctor !== "function") return false;
  HostBase = ctor;
  Object.setPrototypeOf(DynamicBasicCompactionEngine.prototype, ctor.prototype);
  Object.setPrototypeOf(DynamicBasicCompactionEngine, ctor);
  return true;
}

export function resetHostCompactionBase() {
  HostBase = null;
  if (Vendored) {
    Object.setPrototypeOf(DynamicBasicCompactionEngine.prototype, Vendored.prototype);
    Object.setPrototypeOf(DynamicBasicCompactionEngine, Vendored);
  }
}

export const loadBase = async () => {
  await loadVendor();
  return { BasicCompactionEngine: DynamicBasicCompactionEngine };
};

export const loadCompaction = async () => {
  const mod = await loadVendor();
  return {
    CompactionEngine: mod.CompactionEngine,
    CompactionId: mod.CompactionId,
    ManualCompactionError: mod.ManualCompactionError,
    compactCheckpointSource: mod.compactCheckpointSource,
    isCompactCheckpointSource: mod.isCompactCheckpointSource,
    toolPairingBalancedAfter: mod.toolPairingBalancedAfter,
    toolPairingBalancedBefore: mod.toolPairingBalancedBefore,
  };
};

export const loadLlm = () => import("@deepseek-ai/dsh-llm");

export const loadSchema = () => import("@deepseek-ai/schemastery");
