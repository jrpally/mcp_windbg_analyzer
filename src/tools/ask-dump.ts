import { SessionManager } from '../sessions/session-manager.js';
import { CommandRouter } from '../prompts/command-router.js';
import { CommandResult, ToolResponse } from '../types/index.js';

export interface AskDumpResult {
  question: string;
  commands: string[];
  results: CommandResult[];
  reasoning: string;
}

/**
 * Translate a natural-language question into WinDbg commands, execute them,
 * and return the raw evidence for AI reasoning.
 */
export async function askDump(
  sessionManager: SessionManager,
  sessionId: string,
  question: string,
): Promise<ToolResponse<AskDumpResult>> {
  const session = sessionManager.getSession(sessionId);
  if (!session) {
    return { success: false, error: `Session "${sessionId}" not found. Open a dump first.` };
  }

  const route = CommandRouter.route(question);
  const results: CommandResult[] = [];

  for (const cmd of route.commands) {
    const result = await session.execute(cmd);
    results.push(result);
  }

  return {
    success: true,
    data: {
      question,
      commands: route.commands,
      results,
      reasoning: route.reasoning,
    },
  };
}
