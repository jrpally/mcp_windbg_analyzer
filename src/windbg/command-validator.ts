/**
 * Command allow/block list enforcing read-only WinDbg analysis commands.
 * All write, execution-control, and process-management commands are blocked.
 */

const ALLOWED_COMMANDS: ReadonlySet<string> = new Set([
  // Automated analysis
  '!analyze',
  '!analyze -v',
  // Exception context
  '.ecxr',
  // Stack traces
  'k',
  'kb',
  'kv',
  'kp',
  'kn',
  'kf',
  '~* k',
  '~* kb',
  '~* kv',
  // Thread list
  '~',
  // CLR / managed
  '!threads',
  '!clrstack',
  '!clrstack -a',
  '!pe',
  '!dumpstack',
  '!eestack',
  '!eeheap',
  '!finalizequeue',
  '!gcroot',
  '!dumpobj',
  '!dumpmt',
  '!dumpmd',
  '!name2ee',
  '!threadpool',
  // Sync / lock analysis
  '!syncblk',
  '!syncblk -all',
  // Heap
  '!dumpheap',
  '!dumpheap -stat',
  // Module info
  'lm',
  'lmv',
  'lmvm',
  // Symbols
  '.reload',
  '.sympath',
  '.sympath+',
  '.chain',
  // Registers / memory read-only
  'r',
  'u',
  'ub',
  'uf',
  'dt',
  'dv',
  'x',
  // Process info
  '!peb',
  '!teb',
  '!handle',
  '!runaway',
  '!address',
  '!address -summary',
  // Misc
  '.time',
  '.cls',
  'version',
  'vertarget',
  '.frame',
  '.effmach',
]);

/**
 * Prefixes that are always blocked regardless of arguments.
 * These include execution-control, write, and process-control commands.
 */
const BLOCKED_PREFIXES: ReadonlyArray<string> = [
  'g',       // go
  'p',       // step over
  't',       // step into
  'pa',      // step to address
  'ta',      // trace to address
  'pt',      // step to next return
  'tt',      // trace to next return
  'restart',
  '.kill',
  '.detach',
  '.write',
  '.dump',
  'q',       // quit
  'qq',      // quit unconditionally
  'bd',      // breakpoint disable
  'bc',      // breakpoint clear
  'be',      // breakpoint enable
  'bp',      // set breakpoint
  'bu',      // unresolved breakpoint
  'ba',      // breakpoint on access
  '.sleep',
  '!py',     // Python scripting
  '.shell',  // shell commands
  '.open',
  '.record',
];

export interface ValidationResult {
  allowed: boolean;
  reason?: string;
}

export class CommandValidator {
  /**
   * Validates that a WinDbg command is safe to execute.
   * Returns { allowed: true } or { allowed: false, reason: string }.
   */
  static validate(command: string): ValidationResult {
    const trimmed = command.trim();
    const normalized = trimmed.toLowerCase();

    // Check blocked prefixes first — fastest rejection path
    for (const blocked of BLOCKED_PREFIXES) {
      if (
        normalized === blocked ||
        normalized.startsWith(blocked + ' ') ||
        normalized.startsWith(blocked + '\t')
      ) {
        return {
          allowed: false,
          reason: `Command "${trimmed}" is blocked. Only read-only analysis commands are permitted.`,
        };
      }
    }

    // Allow thread-specific stack commands: ~0 kb, ~3 k, ~2 !clrstack, etc.
    if (/^~\d+\s+(k|kb|kv|kp|kn|kf|!clrstack|!dumpstack|!eestack)(\s.*)?$/i.test(normalized)) {
      return { allowed: true };
    }

    // Allow !dumpheap with type/address arguments: !dumpheap -type System.String
    if (/^!dumpheap(\s.*)?$/.test(normalized)) {
      return { allowed: true };
    }

    // Allow lmvm with module name: lmvm ntdll
    if (/^lmv?m?\s+\S+/.test(normalized)) {
      return { allowed: true };
    }

    // Allow dt with type/address: dt ntdll!_PEB, dt 0x...
    if (/^dt\s+\S+/.test(normalized)) {
      return { allowed: true };
    }

    // Allow x with module/symbol pattern: x ntdll!*
    if (/^x\s+\S+/.test(normalized)) {
      return { allowed: true };
    }

    // Allow .frame with number: .frame 3
    if (/^\.frame\s+\d+/.test(normalized)) {
      return { allowed: true };
    }

    // Allow !gcroot with address: !gcroot 0x...
    if (/^!gcroot\s+[0-9a-fx`]+/i.test(normalized)) {
      return { allowed: true };
    }

    // Allow !dumpobj with address
    if (/^!dumpobj\s+[0-9a-fx`]+/i.test(normalized)) {
      return { allowed: true };
    }

    // Check exact/prefix match against allow list
    for (const allowed of ALLOWED_COMMANDS) {
      const normalizedAllowed = allowed.toLowerCase();
      if (normalized === normalizedAllowed || normalized.startsWith(normalizedAllowed + ' ')) {
        return { allowed: true };
      }
    }

    return {
      allowed: false,
      reason: `Command "${trimmed}" is not in the allowed command list. Use read-only WinDbg analysis commands only.`,
    };
  }

  static getAllowedCommands(): string[] {
    return Array.from(ALLOWED_COMMANDS);
  }
}
