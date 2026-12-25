export class CompactionEngine {
  constructor(ctx, name = "compaction") { this.ctx = ctx; this.name = name; }
}
export class BasicCompactionEngine extends CompactionEngine {
  constructor(ctx, config) { super(ctx, "compaction"); this.config = config; }
}
export class ManualCompactionError extends Error {
  constructor(code, message, options) { super(message, options); this.code = code; }
}
export const CompactionId = (value) => value;
export const compactCheckpointSource = (compactionId, sourceCommandId) => ({ compactionId, ...(sourceCommandId === undefined ? {} : { sourceCommandId }) });
export const isCompactCheckpointSource = (source) => source?.kind === "compact-checkpoint";
export const toolPairingBalancedBefore = (session, seq) => (typeof session?.__pairingBefore === "function" ? session.__pairingBefore(seq) : true);
export const toolPairingBalancedAfter = (session, seq) => (typeof session?.__pairingAfter === "function" ? session.__pairingAfter(seq) : true);
export const createUserMessage = (value) => value;
