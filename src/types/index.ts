// ─── Dump Session ────────────────────────────────────────────────────────────

export interface DumpSessionInfo {
  id: string;
  dumpPath: string;
  pid: number | null;
  status: 'opening' | 'ready' | 'error' | 'closed';
  openedAt: Date;
  lastActivity: Date;
  symbolPath?: string;
}

// ─── Command Execution ────────────────────────────────────────────────────────

export interface CommandResult {
  command: string;
  output: string;
  exitCode: number;
  timestamp: Date;
  durationMs: number;
}

// ─── Crash Analysis ───────────────────────────────────────────────────────────

export interface ExceptionInfo {
  code: string;
  description: string;
  faultingThread: number;
  topFrame: string;
  suspectedIssue: string;
  rawOutput: string;
}

export interface StackFrame {
  frameNumber: number;
  returnAddress: string;
  stackPointer: string;
  functionName: string;
  sourceFile?: string;
  sourceLine?: number;
  module: string;
  offset: string;
}

export interface ThreadInfo {
  id: number;
  osId: string;
  state: string;
  waitReason?: string;
  topFrame: string;
  frames: StackFrame[];
}

export interface ModuleInfo {
  name: string;
  baseAddress: string;
  size: number;
  version?: string;
  path?: string;
  timestamp?: string;
}

export interface HeapStat {
  methodTable: string;
  count: number;
  totalSize: number;
  typeName: string;
}

export interface SyncBlock {
  index: number;
  syncBlock: string;
  monitorHolder: string;
  ownerThread: string;
  waiters: number;
  typeName: string;
}

export interface DeadlockAnalysis {
  detected: boolean;
  suspectedThreads: number[];
  lockChain: string[];
  evidence: string[];
  recommendation: string;
}

// ─── Repository Correlation ───────────────────────────────────────────────────

export interface RepoMatch {
  file: string;
  line: number;
  column: number;
  matchText: string;
  context: string;
}

export interface SuspiciousPattern {
  pattern: string;
  description: string;
  matches: RepoMatch[];
  severity: 'low' | 'medium' | 'high';
}

// ─── Report ───────────────────────────────────────────────────────────────────

export interface DumpReport {
  sessionId: string;
  dumpPath: string;
  generatedAt: Date;
  exception?: ExceptionInfo;
  threads: ThreadInfo[];
  modules: ModuleInfo[];
  heapStats: HeapStat[];
  syncBlocks: SyncBlock[];
  deadlockAnalysis?: DeadlockAnalysis;
  repoMatches: RepoMatch[];
  suspiciousPatterns: SuspiciousPattern[];
  rootCauseHypothesis: string;
  suggestedFix: string;
  regressionTests: string[];
}

// ─── Command Routing ──────────────────────────────────────────────────────────

export interface CommandRouteResult {
  question: string;
  commands: string[];
  reasoning: string;
}

// ─── Tool Responses ───────────────────────────────────────────────────────────

export interface ToolResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}
