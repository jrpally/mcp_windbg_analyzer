import { SessionManager } from '../src/sessions/session-manager';

/**
 * Unit tests for SessionManager that do NOT require CDB to be installed.
 * Integration tests (actually opening a .dmp) are handled separately.
 */
describe('SessionManager', () => {
  let manager: SessionManager;

  beforeEach(() => {
    manager = new SessionManager();
  });

  afterEach(async () => {
    await manager.shutdown();
  });

  it('returns undefined for a non-existent session ID', () => {
    expect(manager.getSession('00000000-0000-0000-0000-000000000000')).toBeUndefined();
  });

  it('returns an empty array when no sessions are open', () => {
    const list = manager.listSessions();
    expect(Array.isArray(list)).toBe(true);
    expect(list).toHaveLength(0);
  });

  it('closes a non-existent session without throwing', async () => {
    await expect(
      manager.closeSession('00000000-0000-0000-0000-000000000000'),
    ).resolves.not.toThrow();
  });

  it('shutdown resolves with no open sessions', async () => {
    await expect(manager.shutdown()).resolves.not.toThrow();
  });

  it('rejects opening a non-existent dump file', async () => {
    await expect(
      manager.openSession('C:\\non\\existent\\file.dmp'),
    ).rejects.toThrow();
  });
});

// ─── CommandRouter integration tests ─────────────────────────────────────────

import { CommandRouter } from '../src/prompts/command-router';

describe('CommandRouter', () => {
  it('routes crash question to analyze commands', () => {
    const result = CommandRouter.route('why did it crash?');
    expect(result.commands).toContain('!analyze -v');
    expect(result.commands).toContain('kb');
  });

  it('routes deadlock question to sync block commands', () => {
    const result = CommandRouter.route('is there a deadlock?');
    expect(result.commands).toContain('!syncblk');
  });

  it('routes memory question to heap commands', () => {
    const result = CommandRouter.route('check for memory leaks');
    expect(result.commands).toContain('!dumpheap -stat');
  });

  it('routes thread question to thread commands', () => {
    const result = CommandRouter.route('show me all threads');
    expect(result.commands).toContain('~* kb');
  });

  it('provides reasoning for every route', () => {
    const questions = [
      'why did it crash?',
      'is there a deadlock?',
      'check memory',
      'show threads',
      'list modules',
      'show clr stacks',
      'check symbols',
      'map to source',
      'suggest a fix',
    ];
    for (const q of questions) {
      const result = CommandRouter.route(q);
      expect(typeof result.reasoning).toBe('string');
      expect(result.reasoning.length).toBeGreaterThan(0);
    }
  });

  it('falls back gracefully for unknown question', () => {
    const result = CommandRouter.route('xyzzy plugh');
    expect(Array.isArray(result.commands)).toBe(true);
    expect(result.commands.length).toBeGreaterThan(0);
  });
});
