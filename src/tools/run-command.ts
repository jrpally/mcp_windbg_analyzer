import { SessionManager } from '../sessions/session-manager.js';
import { CommandResult, ToolResponse } from '../types/index.js';

/**
 * Execute a single validated WinDbg command in an active dump session.
 */
export async function runCommand(
  sessionManager: SessionManager,
  sessionId: string,
  command: string,
): Promise<ToolResponse<CommandResult>> {
  const session = sessionManager.getSession(sessionId);
  if (!session) {
    return { success: false, error: `Session "${sessionId}" not found. Open a dump first.` };
  }
  try {
    const result = await session.execute(command);
    return { success: true, data: result };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: msg };
  }
}
