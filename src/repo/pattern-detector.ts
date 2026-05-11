import { RepoSearcher } from './repo-searcher.js';
import { SuspiciousPattern } from '../types/index.js';

interface PatternSpec {
  pattern: string;
  description: string;
  severity: SuspiciousPattern['severity'];
}

/**
 * Patterns known to cause deadlocks, hangs, or async misuse in .NET/C++ code.
 * Listed in descending severity order.
 */
const PATTERNS: ReadonlyArray<PatternSpec> = [
  {
    pattern: '\\.Result\\b',
    description: 'Blocking .Result access on a Task — classic sync-over-async deadlock',
    severity: 'high',
  },
  {
    pattern: 'GetAwaiter\\(\\)\\.GetResult\\(\\)',
    description: 'GetAwaiter().GetResult() — sync-over-async antipattern',
    severity: 'high',
  },
  {
    pattern: '\\.Wait\\(\\)',
    description: 'Task.Wait() blocks the calling thread — deadlock-prone on UI/ASP threads',
    severity: 'high',
  },
  {
    pattern: '\\.WaitOne\\(',
    description: 'WaitHandle.WaitOne() — blocking wait, potential deadlock',
    severity: 'high',
  },
  {
    pattern: 'Task\\.Run[^(]*\\.Result',
    description: 'Task.Run(...).Result — wrapping async in Task.Run and blocking',
    severity: 'high',
  },
  {
    pattern: 'Control\\.Invoke\\s*\\(',
    description: 'Control.Invoke() — synchronous UI-thread marshalling, blocks caller',
    severity: 'medium',
  },
  {
    pattern: 'Dispatcher\\.Invoke\\s*\\(',
    description: 'Dispatcher.Invoke() — WPF synchronous UI dispatch, blocks caller',
    severity: 'medium',
  },
  {
    pattern: 'Monitor\\.Enter\\s*\\(',
    description: 'Manual Monitor.Enter — ensure paired Monitor.Exit in finally block',
    severity: 'medium',
  },
  {
    pattern: 'lock\\s*\\(',
    description: 'lock statement — verify consistent lock acquisition order',
    severity: 'low',
  },
  {
    pattern: 'Thread\\.Sleep\\s*\\(',
    description: 'Thread.Sleep — blocking sleep on managed thread',
    severity: 'low',
  },
  {
    pattern: 'Mutex\\.WaitOne',
    description: 'Mutex.WaitOne — OS-level blocking wait',
    severity: 'medium',
  },
  {
    pattern: 'SemaphoreSlim\\.Wait\\b',
    description: 'SemaphoreSlim.Wait (sync) — prefer WaitAsync()',
    severity: 'medium',
  },
];

/**
 * Scans the repository for known suspicious concurrency and async patterns.
 */
export class PatternDetector {
  private readonly searcher: RepoSearcher;

  constructor(repoRoot: string) {
    this.searcher = new RepoSearcher(repoRoot);
  }

  async detectAll(): Promise<SuspiciousPattern[]> {
    const results: SuspiciousPattern[] = [];

    // Run all searches concurrently
    const searches = PATTERNS.map(async (spec) => {
      const matches = await this.searcher.searchPattern(spec.pattern);
      if (matches.length > 0) {
        results.push({
          pattern: spec.pattern,
          description: spec.description,
          severity: spec.severity,
          matches,
        });
      }
    });

    await Promise.allSettled(searches);

    // Sort: high → medium → low
    const order: Record<SuspiciousPattern['severity'], number> = { high: 0, medium: 1, low: 2 };
    return results.sort((a, b) => order[a.severity] - order[b.severity]);
  }
}
