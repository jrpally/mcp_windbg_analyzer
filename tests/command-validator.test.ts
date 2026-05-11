import { CommandValidator } from '../src/windbg/command-validator';

describe('CommandValidator', () => {
  // ─── Allowed commands ───────────────────────────────────────────────────────

  describe('allowed commands', () => {
    const allowed = [
      '!analyze -v',
      '!analyze',
      'kb',
      'k',
      'kv',
      'kp',
      'kn',
      '~* kb',
      '~* k',
      '~',
      '!threads',
      '!clrstack',
      '!clrstack -a',
      '!pe',
      '!dumpstack',
      '!syncblk',
      '!syncblk -all',
      '!dumpheap -stat',
      '!dumpheap',
      '!dumpheap -type System.String',
      'lm',
      'lmv',
      'lmvm ntdll',
      '.reload',
      '.sympath',
      '.sympath+',
      '.chain',
      '!eeheap',
      '!address -summary',
      '!peb',
      '!teb',
      'r',
      '~0 kb',
      '~3 !clrstack',
      '~12 k',
      'dt ntdll!_PEB',
      'x ntdll!*',
      '.frame 4',
      '!gcroot 0x00001234',
      '!dumpobj 0xabcdef12',
    ];

    for (const cmd of allowed) {
      it(`allows: ${cmd}`, () => {
        expect(CommandValidator.validate(cmd).allowed).toBe(true);
      });
    }
  });

  // ─── Blocked commands ───────────────────────────────────────────────────────

  describe('blocked commands', () => {
    const blocked = [
      'g',
      'p',
      'p 10',
      't',
      't 5',
      'pa 0x1234',
      'ta 0x1234',
      'restart',
      '.kill',
      '.kill 1',
      '.detach',
      '.writedump test.dmp',
      '.dump /ma crash.dmp',
      'q',
      'qq',
      'bp 0x12345678',
      'bu module!func',
      'ba r4 0x12345678',
      'bd 1',
      'bc *',
      '.shell dir',
      '.sleep 1000',
      '!py script.py',
    ];

    for (const cmd of blocked) {
      it(`blocks: ${cmd}`, () => {
        const result = CommandValidator.validate(cmd);
        expect(result.allowed).toBe(false);
        expect(result.reason).toBeDefined();
      });
    }
  });

  // ─── Edge cases ─────────────────────────────────────────────────────────────

  describe('edge cases', () => {
    it('is case-insensitive', () => {
      expect(CommandValidator.validate('KB').allowed).toBe(true);
      expect(CommandValidator.validate('!ANALYZE -V').allowed).toBe(true);
    });

    it('trims whitespace', () => {
      expect(CommandValidator.validate('  kb  ').allowed).toBe(true);
    });

    it('returns reason string when blocked', () => {
      const result = CommandValidator.validate('g');
      expect(typeof result.reason).toBe('string');
      expect(result.reason!.length).toBeGreaterThan(0);
    });

    it('returns undefined reason when allowed', () => {
      const result = CommandValidator.validate('kb');
      expect(result.reason).toBeUndefined();
    });

    it('getAllowedCommands returns non-empty array', () => {
      const cmds = CommandValidator.getAllowedCommands();
      expect(Array.isArray(cmds)).toBe(true);
      expect(cmds.length).toBeGreaterThan(0);
    });

    it('blocks unknown command not in allow list', () => {
      const result = CommandValidator.validate('weirdcmd');
      expect(result.allowed).toBe(false);
    });
  });
});
