import { SessionManager } from '../sessions/session-manager.js';
import { AnalyzeParser } from '../parsers/analyze-parser.js';
import { StackParser } from '../parsers/stack-parser.js';
import { ExceptionInfo, ToolResponse } from '../types/index.js';

/**
 * Run !analyze -v, .ecxr, and kb to extract structured exception information.
 */
export async function getException(
  sessionManager: SessionManager,
  sessionId: string,
): Promise<ToolResponse<ExceptionInfo>> {
  const session = sessionManager.getSession(sessionId);
  if (!session) {
    return { success: false, error: `Session "${sessionId}" not found.` };
  }
  try {
    const [analyzeResult, ecxrResult, stackResult] = await Promise.all([
      session.execute('!analyze -v'),
      session.execute('.ecxr'),
      session.execute('kb'),
    ]);

    const exception = AnalyzeParser.parse(
      analyzeResult.output + '\n' + ecxrResult.output,
    );

    // Refine top frame from the actual stack
    const frames = StackParser.parse(stackResult.output);
    if (frames.length > 0) {
      exception.topFrame = `${frames[0].module}!${frames[0].functionName}`;
    }

    return { success: true, data: exception };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: msg };
  }
}
