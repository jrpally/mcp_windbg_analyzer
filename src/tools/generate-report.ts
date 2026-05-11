import { SessionManager } from '../sessions/session-manager.js';
import { ReportGenerator } from '../reports/report-generator.js';
import { DumpReport, ToolResponse } from '../types/index.js';

/**
 * Generate a comprehensive structured dump analysis report for an active session.
 */
export async function generateReport(
  sessionManager: SessionManager,
  sessionId: string,
  repoRoot?: string,
): Promise<ToolResponse<DumpReport>> {
  const session = sessionManager.getSession(sessionId);
  if (!session) {
    return { success: false, error: `Session "${sessionId}" not found.` };
  }
  try {
    const generator = new ReportGenerator(session, repoRoot);
    const report = await generator.generate();
    return { success: true, data: report };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: msg };
  }
}
