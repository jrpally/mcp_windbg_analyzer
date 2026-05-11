import { spawn, ChildProcess } from 'child_process';
import { existsSync } from 'fs';
import { CommandExecutor } from './command-executor.js';
import { CommandResult } from '../types/index.js';

const DEFAULT_CDB_CANDIDATES: ReadonlyArray<string> = [
  'C:\\Program Files (x86)\\Windows Kits\\10\\Debuggers\\x64\\cdb.exe',
  'C:\\Program Files\\Windows Kits\\10\\Debuggers\\x64\\cdb.exe',
  'C:\\Program Files (x86)\\Windows Kits\\10\\Debuggers\\x86\\cdb.exe',
  'C:\\Debuggers\\x64\\cdb.exe',
  'C:\\Debuggers\\cdb.exe',
  // Allow PATH resolution as last resort
  'cdb.exe',
];

const DEFAULT_SYMBOL_PATH =
  'srv*C:\\Symbols*https://msdl.microsoft.com/download/symbols';

export interface WinDbgClientOptions {
  /** Path to cdb.exe; auto-detected if omitted. */
  cdbPath?: string;
  /** Symbol server path; defaults to public Microsoft symbol server. */
  symbolPath?: string;
}

/**
 * Manages a single CDB process for offline dump analysis.
 * Uses CommandExecutor for serialised, validated command dispatch.
 */
export class WinDbgClient {
  private readonly cdbPath: string;
  private readonly symbolPath: string;
  private proc: ChildProcess | null = null;
  private executor: CommandExecutor | null = null;

  constructor(options: WinDbgClientOptions = {}) {
    this.cdbPath = options.cdbPath ?? WinDbgClient.findCdb();
    this.symbolPath = options.symbolPath ?? DEFAULT_SYMBOL_PATH;
  }

  private static findCdb(): string {
    for (const candidate of DEFAULT_CDB_CANDIDATES) {
      if (existsSync(candidate)) return candidate;
    }
    // Will fail at runtime if cdb.exe is not on PATH — that is the correct behaviour
    return 'cdb.exe';
  }

  async openDump(dumpPath: string): Promise<void> {
    if (!existsSync(dumpPath)) {
      throw new Error(`Dump file not found: ${dumpPath}`);
    }

    const args = [
      '-z', dumpPath,        // open dump
      '-y', this.symbolPath, // symbol path
      '-lines',              // load line-number information
      '-nosqm',              // disable SQM telemetry
      '-snul',               // suppress noisy null deref messages
    ];

    this.proc = spawn(this.cdbPath, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    this.proc.on('error', (err) => {
      throw new Error(`Failed to start CDB: ${err.message}. Ensure Windows Debugging Tools are installed.`);
    });

    this.executor = new CommandExecutor(this.proc);

    // Let CDB print the startup banner before sending commands
    await this.executor.drainInitialOutput(4000);

    // Attempt to load SOS for managed dump analysis (ignore failures)
    await this.tryLoadExtension('.loadby sos clr');
    await this.tryLoadExtension('.loadby sos coreclr');
  }

  private async tryLoadExtension(command: string): Promise<void> {
    try {
      await this.executor!.execute(command);
    } catch {
      // Extension not available — non-fatal
    }
  }

  async execute(command: string): Promise<CommandResult> {
    if (!this.executor) {
      throw new Error('No dump session is open. Call openDump() first.');
    }
    return this.executor.execute(command);
  }

  async close(): Promise<void> {
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.stdin?.write('q\r\n');
        await new Promise<void>((resolve) => setTimeout(resolve, 800));
      } finally {
        this.proc.kill('SIGTERM');
        this.proc = null;
        this.executor = null;
      }
    }
  }

  isOpen(): boolean {
    return this.proc !== null && !this.proc.killed;
  }
}
