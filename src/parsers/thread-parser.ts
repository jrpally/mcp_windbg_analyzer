import { ThreadInfo } from '../types/index.js';
import { StackParser } from './stack-parser.js';

/**
 * Parses WinDbg thread-related output:
 *  - `~` (thread list)
 *  - `~* kb` (all-thread stack dump)
 */
export class ThreadParser {
  /**
   * Parse the output of `~` (thread enumeration).
   * Returns partial ThreadInfo (no stack frames).
   */
  static parseThreadList(output: string): Pick<ThreadInfo, 'id' | 'osId' | 'state'>[] {
    const threads: Pick<ThreadInfo, 'id' | 'osId' | 'state'>[] = [];
    // Pattern: "   0  Id: abcd.ef12 Suspend: 1 Teb: ... Win32Thread: ... WAIT: ..."
    const RE = /^\s*(\d+)\s+Id:\s*[0-9a-fA-F]+\.([0-9a-fA-F]+)\s+(.*)/gm;
    let m: RegExpExecArray | null;
    while ((m = RE.exec(output)) !== null) {
      threads.push({
        id: parseInt(m[1], 10),
        osId: m[2],
        state: m[3].trim(),
      });
    }
    return threads;
  }

  /**
   * Parse the output of `~* kb` into full ThreadInfo objects including stacks.
   */
  static parseAllThreadStacks(output: string): ThreadInfo[] {
    const threads: ThreadInfo[] = [];

    // CDB prefixes each thread block with a header like:
    //    0  Id: 1234.5678 Suspend: 1 Teb: ... WAIT
    // Split on those boundaries
    const blocks = output.split(/(?=^\s*\d+\s+Id:)/m);

    for (const block of blocks) {
      const headerMatch = block.match(
        /^\s*(\d+)\s+Id:\s*[0-9a-fA-F]+\.([0-9a-fA-F]+)\s*(.*)/,
      );
      if (!headerMatch) continue;

      const threadId = parseInt(headerMatch[1], 10);
      const osId = headerMatch[2];
      const state = headerMatch[3].trim();
      const frames = StackParser.parse(block);
      const topFrame =
        frames.length > 0
          ? `${frames[0].module}!${frames[0].functionName}`
          : 'Unknown';

      threads.push({ id: threadId, osId, state, frames, topFrame });
    }

    return threads;
  }
}
