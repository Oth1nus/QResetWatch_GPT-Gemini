export interface ResetEventItem {
  id: string;
  announcedAt: string;
  type: string;
  status: string;
  scheduledFor: string | null;
  text: string;
  textZh: string | null;
  url: string | null;
  author: string;
}

export interface TargetStatus {
  id: 'codex' | 'agy';
  name: string;
  handle: string;
  provider: string;
  providerUrl: string;
  ok: boolean;
  error: string | null;
  status: 'just_reset' | 'fresh' | 'scheduled' | 'waiting' | 'overdue' | 'error';
  mood: 'sparkle' | 'happy' | 'idle' | 'sleepy';
  latestReset: ResetEventItem | null;
  scheduledReset: ResetEventItem | null;
  stats: {
    totalResets: number | null;
    avgIntervalDays: number | null;
    elapsedMs: number | null;
    elapsedLabel: string;
    compactElapsed: string;
    heatPercent: number;
    chance6h: number | null;
    chance24h: number | null;
    tiboWorkLabelZh: string | null;
  };
  speechBubble: string;
  heatmap14d: Array<{ date: string; count: number }>;
  history: ResetEventItem[];
}

export interface UnifiedSnapshot {
  fetchedAt: string;
  codex: TargetStatus;
  agy: TargetStatus;
}

export interface FetchOptions {
  fetchImpl?: (
    url: string,
    init: { signal: AbortSignal },
  ) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
  timeoutMs?: number;
  nowMs?: number;
}

export interface SnapshotFetchOptions extends FetchOptions {
  proxyUrl?: string;
}

export function formatElapsedZh(elapsedMs: number | null): string;
export function formatCompactElapsed(elapsedMs: number | null): string;
export function buildHeatmap14d(history: readonly ResetEventItem[], nowMs?: number): TargetStatus['heatmap14d'];
export function computeStatusAndMood(options: {
  latestReset: ResetEventItem | null;
  scheduledReset: ResetEventItem | null;
  avgIntervalDays: number | null;
  elapsedMs: number | null;
  nowMs?: number;
}): Pick<TargetStatus, 'status' | 'mood'>;
export const DEFAULT_CHARACTER_NAMES: Readonly<Record<TargetStatus['id'], string>>;
export function buildSpeechBubble(
  targetId: TargetStatus['id'],
  status: TargetStatus['status'],
  latestReset: ResetEventItem | null,
  scheduledReset: ResetEventItem | null,
  stats: TargetStatus['stats'],
  nowMs?: number,
  characterName?: string,
): string;
export function formatTargetSpeechBubble(target: TargetStatus, characterName?: string, nowMs?: number): string;
export function detectNewResets(
  prevSnapshot: UnifiedSnapshot | null | undefined,
  nextSnapshot: UnifiedSnapshot,
): Array<{ targetId: TargetStatus['id']; reset: ResetEventItem; isScheduled: boolean }>;

export function parseTiboSay(statusJson: unknown, resetsJson?: unknown, nowMs?: number): TargetStatus;
export function parseDidCodexReset(statusJson: unknown, nowMs?: number): TargetStatus;
export function parseAgyResets(statusJson: unknown, resetsJson?: unknown, nowMs?: number): TargetStatus;
export function fetchCodexStatus(options?: FetchOptions): Promise<TargetStatus>;
export function fetchAgyStatus(options?: FetchOptions): Promise<TargetStatus>;
export function fetchUnifiedSnapshot(options?: SnapshotFetchOptions): Promise<UnifiedSnapshot>;

export interface QuotaWindow {
  remainingPercent: number;
  usedPercent: number;
  windowMinutes: number;
  resetsAt: string | null;
  resetCountdown: string;
}

export interface AgentQuota {
  available: boolean;
  source: 'codex-cli' | 'agy-cli' | 'sync' | 'unavailable';
  status: 'ok' | 'unauthenticated' | 'not_installed' | 'error';
  message: string | null;
  planType: string | null;
  fiveHour: QuotaWindow | null;
  weekly: QuotaWindow | null;
  fetchedAt: string;
}

export interface QuotaSnapshot {
  fetchedAt: string;
  codex: AgentQuota;
  agy: AgentQuota;
}

export type SyncQuotaWindow = Omit<QuotaWindow, 'resetCountdown'>;

export interface SyncAgentQuota extends Pick<AgentQuota, 'status' | 'planType' | 'fetchedAt'> {
  fiveHour: SyncQuotaWindow | null;
  weekly: SyncQuotaWindow | null;
}

export interface SyncQuotaSnapshot {
  fetchedAt: string;
  codex: SyncAgentQuota;
  agy: SyncAgentQuota;
}

export function formatResetCountdownZh(resetsAt: string | number | null, nowMs?: number): string;
export function parseCodexRateLimits(rpcResult: unknown, nowMs?: number): AgentQuota;
export function parseAgyUsageOutput(rawOutput: unknown, nowMs?: number): AgentQuota;
export function sanitizeQuotaForSync(quotaSnapshot: unknown): SyncQuotaSnapshot;
export function createUnavailableQuota(
  source: AgentQuota['source'],
  status: AgentQuota['status'],
  message?: string | null,
  nowMs?: number,
): AgentQuota;
