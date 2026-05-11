import { randomUUID } from 'crypto';
import { DumpSession } from './dump-session.js';
import { WinDbgClientOptions } from '../windbg/windbg-client.js';
import { DumpSessionInfo } from '../types/index.js';

const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1_000; // 30 minutes

/**
 * Manages the lifecycle of all active dump sessions.
 * Supports concurrent sessions and automatic cleanup of idle sessions.
 */
export class SessionManager {
  private readonly sessions = new Map<string, DumpSession>();
  private readonly cleanupInterval: ReturnType<typeof setInterval>;

  constructor() {
    this.cleanupInterval = setInterval(
      () => void this.cleanupIdleSessions(),
      60_000,
    );
    // Allow Node.js to exit even if the interval is running
    this.cleanupInterval.unref?.();
  }

  /**
   * Open a new dump session. Rejects if CDB cannot open the file.
   */
  async openSession(
    dumpPath: string,
    options?: WinDbgClientOptions,
  ): Promise<DumpSession> {
    const id = randomUUID();
    const session = new DumpSession(id, dumpPath, options);
    this.sessions.set(id, session);
    try {
      await session.open();
    } catch (err) {
      this.sessions.delete(id);
      throw err;
    }
    return session;
  }

  getSession(id: string): DumpSession | undefined {
    return this.sessions.get(id);
  }

  async closeSession(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) return;
    await session.close();
    this.sessions.delete(id);
  }

  listSessions(): DumpSessionInfo[] {
    return Array.from(this.sessions.values()).map((s) => s.toInfo());
  }

  /** Gracefully close all sessions and stop the cleanup timer. */
  async shutdown(): Promise<void> {
    clearInterval(this.cleanupInterval);
    const closures = Array.from(this.sessions.values()).map((s) => s.close());
    await Promise.allSettled(closures);
    this.sessions.clear();
  }

  private async cleanupIdleSessions(): Promise<void> {
    const now = Date.now();
    for (const [id, session] of this.sessions) {
      const idleMs = now - session.lastActivity.getTime();
      if (idleMs > SESSION_IDLE_TIMEOUT_MS) {
        await session.close().catch(() => undefined);
        this.sessions.delete(id);
      }
    }
  }
}
