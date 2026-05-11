import { execFile } from 'child_process';
import { promisify } from 'util';
import { RepoMatch } from '../types/index.js';

const execFileAsync = promisify(execFile);
const MAX_BUFFER = 10 * 1024 * 1024; // 10 MB

/**
 * Searches a repository using ripgrep (rg).
 * ripgrep must be on PATH or installed via the VS Code extension.
 */
export class RepoSearcher {
  private readonly repoRoot: string;

  constructor(repoRoot: string) {
    this.repoRoot = repoRoot;
  }

  /** Search for a symbol name across common source file types. */
  async searchSymbol(symbol: string): Promise<RepoMatch[]> {
    // Escape special regex characters in symbol name
    const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.ripgrep(escaped, [
      '--type', 'cs',
      '--type', 'cpp',
      '--type', 'c',
      '--type', 'ts',
      '--type', 'js',
    ]);
  }

  /** Search for an arbitrary regex pattern. */
  async searchPattern(pattern: string): Promise<RepoMatch[]> {
    return this.ripgrep(pattern, [
      '--type', 'cs',
      '--type', 'cpp',
      '--type', 'c',
      '--type', 'ts',
      '--type', 'js',
    ]);
  }

  private async ripgrep(query: string, extraArgs: string[] = []): Promise<RepoMatch[]> {
    try {
      const { stdout } = await execFileAsync(
        'rg',
        [
          '--line-number',
          '--column',
          '--no-heading',
          '--context', '2',
          '--max-count', '50',
          ...extraArgs,
          query,
          this.repoRoot,
        ],
        { maxBuffer: MAX_BUFFER },
      );
      return parseRipgrepOutput(stdout);
    } catch (err: unknown) {
      // Exit code 1 means no matches — not an error
      if ((err as NodeJS.ErrnoException & { status?: number }).status === 1) return [];
      // Suppress ripgrep-not-found errors gracefully
      if (
        (err as NodeJS.ErrnoException).code === 'ENOENT' ||
        (err as NodeJS.ErrnoException).code === 'EACCES'
      ) {
        return [];
      }
      throw err;
    }
  }
}

// ─── Output Parser ────────────────────────────────────────────────────────────

function parseRipgrepOutput(output: string): RepoMatch[] {
  const matches: RepoMatch[] = [];
  const lines = output.split('\n');

  let currentMatch: Partial<RepoMatch> | null = null;
  const contextLines: string[] = [];

  for (const line of lines) {
    // Match line: file:lineNumber:column:text
    const matchLine = line.match(/^([^:]+):(\d+):(\d+):(.*)$/);
    if (matchLine) {
      if (currentMatch) {
        matches.push({ ...currentMatch, context: contextLines.join('\n') } as RepoMatch);
      }
      currentMatch = {
        file: matchLine[1],
        line: parseInt(matchLine[2], 10),
        column: parseInt(matchLine[3], 10),
        matchText: matchLine[4],
      };
      contextLines.length = 0;
      contextLines.push(matchLine[4]);
    } else if (line === '--') {
      // Group separator
      if (currentMatch) {
        matches.push({ ...currentMatch, context: contextLines.join('\n') } as RepoMatch);
        currentMatch = null;
        contextLines.length = 0;
      }
    } else if (currentMatch) {
      // Context line
      contextLines.push(line.replace(/^[^:-]+[-:]\d+[-:]/, '').trimEnd());
    }
  }

  if (currentMatch) {
    matches.push({ ...currentMatch, context: contextLines.join('\n') } as RepoMatch);
  }

  return matches;
}
