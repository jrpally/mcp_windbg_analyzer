/**
 * ci-agent-loop.ts — Agentic CI/CD crash analysis loop using @github/copilot-sdk.
 *
 * The Copilot agent acts as a WinDbg expert:
 *   1. Receives an initial dump summary (exception, modules, threads)
 *   2. Calls `run_windbg_command` tool to gather more evidence
 *   3. Repeats until it calls `finish_analysis` with the full report
 *
 * Requires: GITHUB_TOKEN or GH_TOKEN (set automatically in GitHub Actions)
 */

import { CopilotClient, defineTool, approveAll } from '@github/copilot-sdk';
import { DumpSession } from './sessions/dump-session.js';
import { CommandValidator } from './windbg/command-validator.js';
import { DumpReport } from './types/index.js';

// ─── Auth resolution ─────────────────────────────────────────────────────────

function resolveToken(): string {
  const token = process.env['GITHUB_TOKEN'] ?? process.env['GH_TOKEN'];
  if (!token) {
    throw new Error('GITHUB_TOKEN or GH_TOKEN must be set to use --ai analysis.');
  }
  return token;
}

/** Returns true when a GitHub token is present. */
export function isLLMConfigured(): boolean {
  return !!(process.env['GITHUB_TOKEN'] ?? process.env['GH_TOKEN']);
}

// ─── System prompt ────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are an expert Windows crash dump analyst with deep knowledge of:
- WinDbg and CDB commands
- .NET / CLR internals (both .NET Framework and .NET Core / CoreCLR)
- Native Windows debugging (Win32, COM, NT kernel)
- Common crash patterns: deadlocks, GC'd delegates, stack overflows, access violations, heap corruption

Your task is to analyse a Windows crash dump to determine the root cause and propose a fix.

## Workflow
1. Read the initial dump summary provided to you.
2. Use the \`run_windbg_command\` tool to gather evidence. Run at least 3–5 commands.
3. Think step-by-step about what the evidence tells you.
4. When you have a clear picture, call \`finish_analysis\` with your conclusions.

## Rules
- Only call \`run_windbg_command\` with commands from the allowed list.
- Base ALL conclusions on evidence from the dump — do not speculate.
- If evidence is ambiguous, note the uncertainty in root_cause and set confidence to "low" or "medium".
- Run commands efficiently: avoid re-running a command you already have results for.
- Maximum 12 tool calls before calling \`finish_analysis\`.`;

// ─── Public types ─────────────────────────────────────────────────────────────

export interface AgentLoopOptions {
  /** Maximum number of `run_windbg_command` calls. Default: 12 */
  maxCommandCalls?: number;
  /** Called after each tool call for progress logging. */
  onProgress?: (step: AgentStep) => void;
}

export interface AgentStep {
  type: 'command' | 'finish' | 'thought';
  command?: string;
  reason?: string;
  output?: string;
  error?: string;
  message?: string;
}

interface FinishArgs {
  root_cause: string;
  suggested_fix: string;
  exception_code: string;
  exception_type: string;
  faulting_thread: string;
  top_frame: string;
  regression_tests: string[];
  severity: string;
  confidence: string;
}

// ─── Agent loop ───────────────────────────────────────────────────────────────

export class CIAgentLoop {
  private readonly session: DumpSession;
  private readonly maxCalls: number;
  private readonly onProgress?: (step: AgentStep) => void;

  constructor(session: DumpSession, opts: AgentLoopOptions = {}) {
    this.session = session;
    this.maxCalls = opts.maxCommandCalls ?? 12;
    this.onProgress = opts.onProgress;
  }

  async run(): Promise<DumpReport> {
    const initialContext = await this.gatherInitialContext();
    const gitHubToken = resolveToken();
    const model = process.env['GITHUB_MODEL'] ?? 'gpt-4.1';

    let finishArgs: FinishArgs | null = null;
    let commandCount = 0;
    const maxCalls = this.maxCalls;
    const onProgress = this.onProgress;
    const executeCommand = this.executeCommand.bind(this);

    const client = new CopilotClient({ gitHubToken });
    await client.start();

    try {
      const sessionConfig: Parameters<typeof client.createSession>[0] = {
        model,
        onPermissionRequest: approveAll,
        infiniteSessions: { enabled: false },
        systemMessage: { mode: 'replace', content: SYSTEM_PROMPT },
        tools: [
          defineTool('run_windbg_command', {
            description:
              'Execute a read-only WinDbg / CDB command against the open crash dump and return the raw output. ' +
              'Use this to gather evidence before writing your final analysis. ' +
              'Allowed commands include: !analyze -v, kb, ~* kb, !syncblk, !threads, !clrstack, !pe, ' +
              '!dumpheap -stat, !eeheap, lm, !address -summary, .ecxr, !runaway, vertarget, .time, r, ' +
              '!threadpool, !handle, !peb, dt, x, uf, u, !dumpobj, !dumpmt, !gcroot, !finalizequeue.',
            parameters: {
              type: 'object',
              properties: {
                command: { type: 'string', description: 'The WinDbg command to run, exactly as you would type it in WinDbg.' },
                reason: { type: 'string', description: 'One-sentence explanation of why you are running this command.' },
              },
              required: ['command', 'reason'],
            } as Record<string, unknown>,
            skipPermission: true,
            handler: async (args: Record<string, unknown>) => {
              const command = args['command'] as string;
              const reason = args['reason'] as string;
              if (commandCount >= maxCalls) {
                return '[LIMIT] Maximum command calls reached. Please call finish_analysis now.';
              }
              onProgress?.({ type: 'command', command, reason });
              const result = await executeCommand(command);
              commandCount++;
              onProgress?.({
                type: 'command',
                command,
                reason,
                output: result.slice(0, 300) + (result.length > 300 ? '…' : ''),
              });
              return result;
            },
          }),
          defineTool('finish_analysis', {
            description:
              'Call this when you have gathered enough evidence to write the final crash report. ' +
              'Provide all required fields based ONLY on evidence you observed from the dump commands.',
            parameters: {
              type: 'object',
              properties: {
                root_cause: { type: 'string', description: 'Precise root cause of the crash (2-4 sentences).' },
                suggested_fix: { type: 'string', description: 'Minimal code change or configuration fix.' },
                exception_code: { type: 'string', description: 'Exception or HRESULT code (e.g. 0x80131623).' },
                exception_type: { type: 'string', description: 'Exception type name (e.g. System.ExecutionEngineException).' },
                faulting_thread: { type: 'string', description: 'Thread ID or thread number that faulted.' },
                top_frame: { type: 'string', description: 'Top relevant stack frame (module!function format).' },
                regression_tests: { type: 'array', items: { type: 'string' }, description: 'Regression test scenarios (1-5 items).' },
                severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low'], description: 'Crash severity.' },
                confidence: { type: 'string', enum: ['high', 'medium', 'low'], description: 'Confidence in root cause.' },
              },
              required: ['root_cause', 'suggested_fix', 'exception_code', 'exception_type',
                         'faulting_thread', 'top_frame', 'regression_tests', 'severity', 'confidence'],
            } as Record<string, unknown>,
            skipPermission: true,
            handler: async (args: Record<string, unknown>) => {
              finishArgs = args as unknown as FinishArgs;
              onProgress?.({ type: 'finish', message: 'Copilot called finish_analysis' });
              return 'Analysis recorded.';
            },
          }),
        ],
      };

      const copilotSession = await client.createSession(sessionConfig);

      await copilotSession.sendAndWait({
        prompt:
          `# Crash Dump: ${this.session.dumpPath}\n\n` +
          `## Initial Context\n\n${initialContext}\n\n` +
          `Please analyse this crash dump. Start by running additional WinDbg commands ` +
          `to gather the evidence you need, then call \`finish_analysis\` with your findings.`,
      });

      await copilotSession.disconnect();
    } finally {
      await client.stop();
    }

    return this.buildReport(finishArgs);
  }

  // ─── Private helpers ──────────────────────────────────────────────────────

  private async gatherInitialContext(): Promise<string> {
    const lines: string[] = [];

    const commands: Array<[string, string]> = [
      ['vertarget', 'Target Info'],
      ['.exr -1', 'Exception Record'],
      ['lm', 'Loaded Modules'],
      ['~', 'Thread List'],
    ];

    for (const [cmd, label] of commands) {
      try {
        const result = await this.session.execute(cmd);
        lines.push(`### ${label} (\`${cmd}\`)\n\`\`\`\n${result.output.trim()}\n\`\`\``);
      } catch {
        lines.push(`### ${label} (\`${cmd}\`)\n*(command failed)*`);
      }
    }

    return lines.join('\n\n');
  }

  private async executeCommand(command: string): Promise<string> {
    const validation = CommandValidator.validate(command);
    if (!validation.allowed) {
      return `[BLOCKED] Command not allowed: ${validation.reason}`;
    }

    try {
      const result = await this.session.execute(command);
      const output = result.output.trim();
      if (output.length > 8000) {
        return output.slice(0, 8000) + `\n\n[Output truncated — ${output.length} chars total]`;
      }
      return output || '(no output)';
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return `[ERROR] ${msg}`;
    }
  }

  private buildReport(finishArgs: FinishArgs | null): DumpReport {
    const rootCause =
      finishArgs?.root_cause ?? 'Analysis incomplete — Copilot did not call finish_analysis.';
    const suggestedFix = finishArgs?.suggested_fix ?? 'No fix generated.';

    return {
      sessionId: this.session.id,
      dumpPath: this.session.dumpPath,
      generatedAt: new Date(),
      exception: finishArgs
        ? {
            code: finishArgs.exception_code,
            description: finishArgs.exception_type,
            faultingThread: Number(finishArgs.faulting_thread) || 0,
            topFrame: finishArgs.top_frame,
            suspectedIssue: rootCause.split('.')[0] ?? rootCause,
            rawOutput: '',
          }
        : undefined,
      threads: [],
      modules: [],
      heapStats: [],
      syncBlocks: [],
      repoMatches: [],
      suspiciousPatterns: [],
      rootCauseHypothesis: rootCause,
      suggestedFix,
      regressionTests: finishArgs?.regression_tests ?? [],
    };
  }
}
