import { SessionManager } from '../sessions/session-manager.js';
import { StackParser } from '../parsers/stack-parser.js';
import { RepoSearcher } from '../repo/repo-searcher.js';
import { PatternDetector } from '../repo/pattern-detector.js';
import { RepoMatch, ToolResponse } from '../types/index.js';

export interface StackToRepoResult {
  /** Stack frames that matched source files in the repository. */
  frames: Array<{
    frame: string;
    matches: RepoMatch[];
  }>;
  /** Suspicious concurrency / async patterns found in the codebase. */
  suspiciousPatterns: Array<{
    pattern: string;
    description: string;
    severity: 'low' | 'medium' | 'high';
    matches: RepoMatch[];
  }>;
}

/** Module names that are OS / runtime — skip source correlation. */
const SYSTEM_MODULE_PREFIXES: ReadonlyArray<string> = [
  'ntdll', 'kernel32', 'kernelbase', 'user32', 'win32u', 'gdi32',
  'combase', 'rpcrt4', 'sechost', 'advapi32', 'msvcrt', 'vcruntime',
  'clr', 'coreclr', 'mscorwks', 'mscoreei', 'mscorlib',
];

/**
 * Map faulting stack frames to source files in the repository.
 */
export async function mapStackToRepo(
  sessionManager: SessionManager,
  sessionId: string,
  repoRoot: string,
): Promise<ToolResponse<StackToRepoResult>> {
  const session = sessionManager.getSession(sessionId);
  if (!session) {
    return { success: false, error: `Session "${sessionId}" not found.` };
  }

  try {
    const stackResult = await session.execute('kb');
    const frames = StackParser.parse(stackResult.output);

    const searcher = new RepoSearcher(repoRoot);
    const detector = new PatternDetector(repoRoot);

    // Search top non-system frames in parallel
    const userFrames = frames
      .slice(0, 15)
      .filter((f) => f.functionName && !isSystemModule(f.module));

    const frameSearches = userFrames.map(async (f) => {
      const matches = await searcher.searchSymbol(f.functionName);
      return { frame: `${f.module}!${f.functionName}`, matches };
    });

    const [frameResults, patterns] = await Promise.all([
      Promise.all(frameSearches),
      detector.detectAll(),
    ]);

    return {
      success: true,
      data: {
        frames: frameResults.filter((r) => r.matches.length > 0),
        suspiciousPatterns: patterns.map((p) => ({
          pattern: p.pattern,
          description: p.description,
          severity: p.severity,
          matches: p.matches,
        })),
      },
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: msg };
  }
}

function isSystemModule(module: string): boolean {
  const lower = module.toLowerCase();
  return SYSTEM_MODULE_PREFIXES.some((prefix) => lower.startsWith(prefix));
}
