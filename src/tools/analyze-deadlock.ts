import { SessionManager } from '../sessions/session-manager.js';
import { ThreadParser } from '../parsers/thread-parser.js';
import { SyncBlockParser } from '../parsers/syncblock-parser.js';
import { DeadlockAnalysis, ToolResponse } from '../types/index.js';

/**
 * Known kernel / CLR wait frames that indicate a blocked thread.
 */
const BLOCKING_FRAMES: ReadonlyArray<string> = [
  'ntdll!NtWaitForSingleObject',
  'ntdll!NtWaitForMultipleObjects',
  'ntdll!ZwWaitForSingleObject',
  'ntdll!ZwWaitForMultipleObjects',
  'kernel32!WaitForSingleObject',
  'kernelbase!WaitForSingleObjectEx',
  'clr!JITutil_MonContention',
  'clr!JITutil_MonEnterWorker',
  'clr!JITutil_MonReliableEnter',
  'coreclr!JITutil_MonContention',
  'coreclr!JITutil_MonEnterWorker',
  'mscorwks!JITutil_MonContention',
];

/**
 * Analyse an active dump session for deadlocks, blocked threads, and lock contention.
 */
export async function analyzeDeadlock(
  sessionManager: SessionManager,
  sessionId: string,
): Promise<ToolResponse<DeadlockAnalysis>> {
  const session = sessionManager.getSession(sessionId);
  if (!session) {
    return { success: false, error: `Session "${sessionId}" not found.` };
  }

  try {
    const [threadsResult, syncblkResult] = await Promise.all([
      session.execute('~* kb'),
      session.execute('!syncblk'),
    ]);

    const threads = ThreadParser.parseAllThreadStacks(threadsResult.output);
    const syncBlocks = SyncBlockParser.parse(syncblkResult.output);

    const suspectedThreads: number[] = [];
    const evidence: string[] = [];

    for (const thread of threads) {
      const isBlocked = thread.frames.some((f) => {
        const qualified = `${f.module}!${f.functionName}`.toLowerCase();
        return BLOCKING_FRAMES.some((bf) => qualified.includes(bf.toLowerCase()));
      });
      if (isBlocked) {
        suspectedThreads.push(thread.id);
        evidence.push(`Thread ${thread.id} (OS:${thread.osId}) blocked at: ${thread.topFrame}`);
      }
    }

    // Report contested sync blocks
    const contested = syncBlocks.filter((s) => s.waiters > 0);
    for (const sb of contested) {
      evidence.push(
        `SyncBlock ${sb.index}: ${sb.typeName} — owned by thread ${sb.ownerThread}, ${sb.waiters} waiter(s)`,
      );
    }

    if (syncBlocks.length > 0) {
      evidence.push(`${syncBlocks.length} total sync block(s) found in dump`);
    }

    // Deadlock heuristic: ≥2 blocked threads OR ≥1 blocked thread + contested lock
    const detected =
      suspectedThreads.length >= 2 ||
      (suspectedThreads.length >= 1 && contested.length > 0);

    const lockChain = syncBlocks
      .filter((s) => s.waiters > 0)
      .map((s) => `Thread ${s.ownerThread} holds lock on ${s.typeName}`);

    const recommendation = detected
      ? 'Deadlock detected. Review lock acquisition order for consistent global ordering. ' +
        'Replace blocking .Result / .Wait() calls with await. Consider using SemaphoreSlim.WaitAsync().'
      : suspectedThreads.length === 1
      ? 'One thread appears blocked. Possible livelock or single-threaded stall. Verify the owning thread is not waiting on the blocked thread.'
      : 'No clear deadlock pattern detected in available evidence.';

    return {
      success: true,
      data: { detected, suspectedThreads, lockChain, evidence, recommendation },
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: msg };
  }
}
