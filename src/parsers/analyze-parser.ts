import { ExceptionInfo } from '../types/index.js';

/**
 * Parses the output of `!analyze -v` and `.ecxr` into a structured ExceptionInfo.
 */
export class AnalyzeParser {
  static parse(output: string): ExceptionInfo {
    const code = extractField(output, /EXCEPTION_CODE:\s*(0x[0-9a-fA-F]+)/);
    const codeStr = extractField(output, /EXCEPTION_CODE_STR:\s*(.+)/);
    const faultingThread = extractThreadId(output);
    const topFrame = extractTopFrame(output);
    const probableCause = extractField(output, /PROBABLE_CAUSE:\s*(.+)/);
    const followUp = extractField(output, /FOLLOWUP_NAME:\s*(.+)/);
    const suspectedIssue =
      probableCause || followUp || inferSuspectedIssue(output);

    return {
      code: code || extractField(output, /ExceptionCode:\s*(0x[0-9a-fA-F]+)/) || 'UNKNOWN',
      description: codeStr || mapExceptionCode(code),
      faultingThread,
      topFrame: topFrame || 'Unknown',
      suspectedIssue,
      rawOutput: output,
    };
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function extractField(output: string, pattern: RegExp): string {
  const m = output.match(pattern);
  return m ? m[1].trim() : '';
}

function extractThreadId(output: string): number {
  // THREAD_ID field (hex)
  const m = output.match(/THREAD_ID:\s*([0-9a-fA-F]+)/);
  if (m) return parseInt(m[1], 16);

  // Fallback: first numeric thread reference
  const m2 = output.match(/STACK_TEXT[\s\S]{0,200}?(\d{1,3})\s+[0-9a-f`]{8,}/);
  if (m2) return parseInt(m2[1], 10);

  return 0;
}

function extractTopFrame(output: string): string {
  // Prefer MODULE!Symbol pattern in STACK_TEXT section
  const stackSection = output.match(/STACK_TEXT:([\s\S]*?)(?:\n\n|\nFOLLOWUP|$)/);
  if (stackSection) {
    const frame = stackSection[1].match(/([a-zA-Z0-9_]+)!([^\s\+\[]+)/);
    if (frame) return `${frame[1]}!${frame[2]}`;
  }
  // Global fallback
  const globalFrame = output.match(/([a-zA-Z0-9_]+)!([^\s\+\[\(]+)/);
  return globalFrame ? `${globalFrame[1]}!${globalFrame[2]}` : '';
}

function inferSuspectedIssue(output: string): string {
  const upper = output.toUpperCase();
  if (upper.includes('DEADLOCK')) return 'Potential deadlock detected';
  if (upper.includes('STACK_OVERFLOW')) return 'Stack overflow';
  if (upper.includes('ACCESS_VIOLATION')) return 'Access violation — null or invalid pointer dereference';
  if (upper.includes('HEAP_CORRUPTION')) return 'Heap corruption';
  if (upper.includes('DIVIDE_BY_ZERO')) return 'Integer divide by zero';
  if (upper.includes('CLR') || upper.includes('CLR!')) return 'CLR/managed code exception';
  if (upper.includes('ILLEGAL_INSTRUCTION')) return 'Illegal CPU instruction';
  return 'Unhandled exception';
}

function mapExceptionCode(code: string): string {
  const MAP: Record<string, string> = {
    '0XC0000005': 'ACCESS_VIOLATION',
    '0XC00000FD': 'STACK_OVERFLOW',
    '0XC0000094': 'INTEGER_DIVIDE_BY_ZERO',
    '0X80000003': 'BREAKPOINT',
    '0X80000004': 'SINGLE_STEP',
    '0XC0000025': 'NONCONTINUABLE_EXCEPTION',
    '0XC000001D': 'ILLEGAL_INSTRUCTION',
    '0X800705B4': 'COMException — timeout or wait abandoned',
    '0XE0434352': 'CLR Exception (.NET)',
    '0XE0434F4D': 'CLR Exception (.NET)',
    '0XC0000374': 'HEAP_CORRUPTION',
    '0XC0000409': 'STACK_BUFFER_OVERRUN',
  };
  return MAP[code.toUpperCase()] || code;
}
