import { SessionManager } from '../sessions/session-manager.js';
import { DumpSessionInfo, ToolResponse } from '../types/index.js';
import { WinDbgClientOptions } from '../windbg/windbg-client.js';

/**
 * Open a crash dump file and return the new session identifier.
 */
export async function openDump(
  sessionManager: SessionManager,
  dumpPath: string,
  symbolPath?: string,
): Promise<ToolResponse<DumpSessionInfo>> {
  const options: WinDbgClientOptions = {};
  if (symbolPath) options.symbolPath = symbolPath;

  try {
    const session = await sessionManager.openSession(dumpPath, options);
    return { success: true, data: session.toInfo() };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: msg };
  }
}
