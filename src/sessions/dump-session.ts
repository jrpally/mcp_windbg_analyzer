import { WinDbgClient, WinDbgClientOptions } from '../windbg/windbg-client.js';
import { CommandResult, DumpSessionInfo } from '../types/index.js';

/**
 * Represents a single open dump analysis session.
 * Wraps WinDbgClient with lifecycle management and command history.
 */
export class DumpSession {
  public readonly id: string;
  public readonly dumpPath: string;
  public status: DumpSessionInfo['status'] = 'opening';
  public readonly openedAt: Date;
  public lastActivity: Date;

  private readonly client: WinDbgClient;
  private readonly history: CommandResult[] = [];

  constructor(id: string, dumpPath: string, options?: WinDbgClientOptions) {
    this.id = id;
    this.dumpPath = dumpPath;
    this.openedAt = new Date();
    this.lastActivity = new Date();
    this.client = new WinDbgClient(options);
  }

  async open(): Promise<void> {
    try {
      await this.client.openDump(this.dumpPath);
      this.status = 'ready';
    } catch (err) {
      this.status = 'error';
      throw err;
    }
  }

  async execute(command: string): Promise<CommandResult> {
    if (this.status !== 'ready') {
      throw new Error(
        `Session ${this.id} is not ready (status: ${this.status}). ` +
          'Open the dump first.',
      );
    }
    this.lastActivity = new Date();
    const result = await this.client.execute(command);
    this.history.push(result);
    return result;
  }

  async close(): Promise<void> {
    await this.client.close();
    this.status = 'closed';
  }

  getHistory(): ReadonlyArray<CommandResult> {
    return this.history;
  }

  toInfo(): DumpSessionInfo {
    return {
      id: this.id,
      dumpPath: this.dumpPath,
      pid: null,
      status: this.status,
      openedAt: this.openedAt,
      lastActivity: this.lastActivity,
    };
  }
}
