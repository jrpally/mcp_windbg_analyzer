import { DumpSession } from '../sessions/dump-session.js';
import { AnalyzeParser } from '../parsers/analyze-parser.js';
import { ThreadParser } from '../parsers/thread-parser.js';
import { ModuleParser } from '../parsers/module-parser.js';
import { HeapParser } from '../parsers/heap-parser.js';
import { SyncBlockParser } from '../parsers/syncblock-parser.js';
import { RepoSearcher } from '../repo/repo-searcher.js';
import { PatternDetector } from '../repo/pattern-detector.js';
import {
  DumpReport,
  ExceptionInfo,
  RepoMatch,
  SuspiciousPattern,
  SyncBlock,
  ThreadInfo,
} from '../types/index.js';

/**
 * Orchestrates all parsers and repo analysis to produce a complete DumpReport.
 * The evidence pipeline is always: CDB output → parser → structured type → report.
 */
export class ReportGenerator {
  private readonly session: DumpSession;
  private readonly repoRoot?: string;

  constructor(session: DumpSession, repoRoot?: string) {
    this.session = session;
    this.repoRoot = repoRoot;
  }

  async generate(): Promise<DumpReport> {
    // Run primary data-collection commands concurrently
    const [analyzeOut, threadsOut, modulesOut, heapOut, syncblkOut] =
      await Promise.all([
        this.session.execute('!analyze -v'),
        this.session.execute('~* kb'),
        this.session.execute('lm'),
        this.session.execute('!dumpheap -stat'),
        this.session.execute('!syncblk'),
      ]);

    const exception = AnalyzeParser.parse(analyzeOut.output + '\n' + (await this.session.execute('.ecxr')).output);
    const threads = ThreadParser.parseAllThreadStacks(threadsOut.output);
    const modules = ModuleParser.parse(modulesOut.output);
    const heapStats = HeapParser.parse(heapOut.output);
    const syncBlocks = SyncBlockParser.parse(syncblkOut.output);

    let repoMatches: RepoMatch[] = [];
    let suspiciousPatterns: SuspiciousPattern[] = [];

    if (this.repoRoot) {
      const searcher = new RepoSearcher(this.repoRoot);
      const detector = new PatternDetector(this.repoRoot);

      const topSymbol = exception.topFrame?.split('!').pop() ?? '';
      const [matches, patterns] = await Promise.all([
        topSymbol ? searcher.searchSymbol(topSymbol) : Promise.resolve([]),
        detector.detectAll(),
      ]);

      repoMatches = matches;
      suspiciousPatterns = patterns;
    }

    const rootCauseHypothesis = this.buildRootCause(exception, threads, syncBlocks);
    const suggestedFix = this.buildFix(exception, suspiciousPatterns);
    const regressionTests = this.buildRegressionTests(exception, suspiciousPatterns);

    return {
      sessionId: this.session.id,
      dumpPath: this.session.dumpPath,
      generatedAt: new Date(),
      exception,
      threads,
      modules,
      heapStats,
      syncBlocks,
      repoMatches,
      suspiciousPatterns,
      rootCauseHypothesis,
      suggestedFix,
      regressionTests,
    };
  }

  // ─── Private reasoning helpers ───────────────────────────────────────────────

  private buildRootCause(
    ex: ExceptionInfo,
    threads: ThreadInfo[],
    syncBlocks: SyncBlock[],
  ): string {
    const parts: string[] = [];

    parts.push(
      `Exception ${ex.code} (${ex.description}) on thread ${ex.faultingThread}.`,
    );

    const contested = syncBlocks.filter((s) => s.waiters > 0);
    if (contested.length > 0) {
      parts.push(
        `${contested.length} contested sync block(s) indicate possible deadlock or severe lock contention.`,
      );
    }

    const blockedCount = threads.filter((t) =>
      t.frames.some((f) =>
        ['NtWaitForSingleObject', 'MonContention', 'MonEnterWorker'].some((k) =>
          f.functionName.includes(k),
        ),
      ),
    ).length;

    if (blockedCount > 1) {
      parts.push(`${blockedCount} threads are blocked in wait/contention frames.`);
    }

    parts.push(`Top frame: ${ex.topFrame}. ${ex.suspectedIssue}.`);

    return parts.join(' ');
  }

  private buildFix(
    ex: ExceptionInfo,
    patterns: SuspiciousPattern[],
  ): string {
    const highSeverity = patterns.filter((p) => p.severity === 'high');

    if (highSeverity.length > 0) {
      const descriptions = highSeverity.map((p) => p.description).join('; ');
      return (
        `Address high-severity async patterns: ${descriptions}. ` +
        'Refactor to use async/await throughout and remove all sync-over-async calls (.Result, .Wait(), GetAwaiter().GetResult()).'
      );
    }

    const lower = ex.description.toLowerCase() + ex.suspectedIssue.toLowerCase();

    if (lower.includes('deadlock')) {
      return (
        'Restructure lock acquisition to a consistent global ordering. ' +
        'Replace blocking .Result / .Wait() with await. Consider using SemaphoreSlim.WaitAsync().'
      );
    }

    if (lower.includes('access_violation') || lower.includes('null')) {
      return `Add null-guard before dereferencing at ${ex.topFrame}. Validate all pointer and reference arguments at method entry points.`;
    }

    if (lower.includes('stack_overflow')) {
      return `Stack overflow detected at ${ex.topFrame}. Check for infinite recursion or unbounded recursive calls.`;
    }

    return `Review ${ex.topFrame} for the root cause of exception ${ex.code}.`;
  }

  private buildRegressionTests(
    ex: ExceptionInfo,
    patterns: SuspiciousPattern[],
  ): string[] {
    const tests: string[] = [
      `Reproduce: trigger the scenario that caused exception ${ex.code} at ${ex.topFrame}`,
    ];

    for (const p of patterns.filter((p) => p.severity === 'high').slice(0, 2)) {
      tests.push(`Verify elimination of: ${p.description}`);
    }

    tests.push('Load / stress test to detect regressions under concurrent access');

    return tests;
  }
}
