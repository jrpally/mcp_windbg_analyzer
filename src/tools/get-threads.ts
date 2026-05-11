import { SessionManager } from '../sessions/session-manager.js';
import { ThreadParser } from '../parsers/thread-parser.js';
import { ThreadInfo, ToolResponse } from '../types/index.js';

/**
 * Retrieve all threads with their full stack traces from an active dump session.
 */
export async function getThreads(
  sessionManager: SessionManager,
  sessionId: string,
): Promise<ToolResponse<ThreadInfo[]>> {
  const session = sessionManager.getSession(sessionId);
  if (!session) {
    return { success: false, error: `Session "${sessionId}" not found.` };
  }
  try {
    const result = await session.execute('~* kb');
    const threads = ThreadParser.parseAllThreadStacks(result.output);
    return { success: true, data: threads };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: msg };
  }
}
