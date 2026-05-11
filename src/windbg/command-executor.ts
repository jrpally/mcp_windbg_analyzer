import { ChildProcess } from 'child_process';
import { CommandResult } from '../types/index.js';
import { CommandValidator } from './command-validator.js';

const COMMAND_TIMEOUT_MS = 45_000;
const OUTPUT_SETTLE_MS = 600;

/** Matches CDB/WinDbg interactive prompts: 0:000>, 0:001>, KDDBG>, etc. */
const CDB_PROMPT_RE = /\d+:\d+[>]+\s*$|KDDBG[^>]*>\s*$/m;

/**
 * Drives a CDB/WinDbg child process stdin/stdout, serialising command
 * execution and capturing output between the prompt boundaries.
 */
export class CommandExecutor {
  private readonly proc: ChildProcess;
  private outputBuffer = '';
  private resolveOutput: ((output: string) => void) | null = null;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(childProcess: ChildProcess) {
    this.proc = childProcess;
    this.proc.stdout?.setEncoding('utf8');
    this.proc.stderr?.setEncoding('utf8');
    this.proc.stdout?.on('data', (chunk: string) => this.onData(chunk));
    this.proc.stderr?.on('data', (chunk: string) => this.onData(chunk));
  }

  private onData(chunk: string): void {
    this.outputBuffer += chunk;

    // Prefer prompt-based completion over settle timer for accuracy
    if (CDB_PROMPT_RE.test(this.outputBuffer)) {
      this.flush();
      return;
    }

    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => this.flush(), OUTPUT_SETTLE_MS);
  }

  private flush(): void {
    if (this.settleTimer) {
      clearTimeout(this.settleTimer);
      this.settleTimer = null;
    }
    if (this.resolveOutput) {
      const output = this.outputBuffer;
      this.outputBuffer = '';
      const resolver = this.resolveOutput;
      this.resolveOutput = null;
      resolver(output);
    }
  }

  /** Execute a validated WinDbg command and return structured result. */
  async execute(command: string): Promise<CommandResult> {
    const validation = CommandValidator.validate(command);
    if (!validation.allowed) {
      return {
        command,
        output: validation.reason ?? 'Command not allowed',
        exitCode: -1,
        timestamp: new Date(),
        durationMs: 0,
      };
    }

    const start = Date.now();
    try {
      const output = await this.sendCommand(command);
      return {
        command,
        output,
        exitCode: 0,
        timestamp: new Date(),
        durationMs: Date.now() - start,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        command,
        output: msg,
        exitCode: 1,
        timestamp: new Date(),
        durationMs: Date.now() - start,
      };
    }
  }

  private sendCommand(command: string): Promise<string> {
    return new Promise((resolve, reject) => {
      this.outputBuffer = '';
      this.resolveOutput = resolve;

      const timeout = setTimeout(() => {
        this.resolveOutput = null;
        reject(new Error(`Command timed out after ${COMMAND_TIMEOUT_MS}ms: ${command}`));
      }, COMMAND_TIMEOUT_MS);

      const originalResolve = this.resolveOutput;
      this.resolveOutput = (output: string) => {
        clearTimeout(timeout);
        resolve(output);
      };

      this.proc.stdin?.write(command + '\r\n', (err) => {
        if (err) {
          clearTimeout(timeout);
          this.resolveOutput = null;
          reject(err);
        }
      });
    });
  }

  /**
   * Drain startup output emitted by CDB before the first prompt appears
   * (copyright banner, symbol loading messages, etc.).
   */
  async drainInitialOutput(timeoutMs = 5000): Promise<string> {
    return new Promise((resolve) => {
      this.resolveOutput = resolve;
      setTimeout(() => {
        if (this.resolveOutput) {
          const output = this.outputBuffer;
          this.outputBuffer = '';
          this.resolveOutput = null;
          resolve(output);
        }
      }, timeoutMs);
    });
  }
}
