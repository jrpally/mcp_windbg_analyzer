import { StackFrame } from '../types/index.js';

/**
 * Parses the output of k / kb / kv / kn / kf WinDbg stack-trace commands
 * into strongly-typed StackFrame objects.
 */
export class StackParser {
  static parse(output: string): StackFrame[] {
    const frames = parseFullFormat(output);
    return frames.length > 0 ? frames : parseFallback(output);
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Full format produced by kb / kv:
 *   00 00000050`bc7fecf0 00007ff8`9a1c4f60  ntdll!NtWaitForSingleObject+0x14
 *   01 00000050`bc7fed40 00007ff7`a3c8e29c  KERNELBASE!WaitForSingleObjectEx+0x9e [file @ line]
 */
function parseFullFormat(output: string): StackFrame[] {
  const frames: StackFrame[] = [];
  const RE =
    /^[\s]*(?:#?\s*([0-9a-fA-F]+))\s+([0-9a-fA-F`]+)\s+([0-9a-fA-F`]+)\s+([^\s!]+)!([^\s+\[]+)(?:\+0x([0-9a-fA-F]+))?(?:\s+\[([^\]]+)\s+@\s*(\d+)\])?/gm;

  let m: RegExpExecArray | null;
  while ((m = RE.exec(output)) !== null) {
    const [, frameHex, retAddr, sp, module, func, offset, srcFile, srcLine] = m;
    frames.push({
      frameNumber: parseInt(frameHex, 16),
      returnAddress: retAddr ?? '',
      stackPointer: sp ?? '',
      module: module ?? '',
      functionName: func?.trim() ?? '',
      offset: offset ? `0x${offset}` : '0x0',
      sourceFile: srcFile?.trim(),
      sourceLine: srcLine ? parseInt(srcLine, 10) : undefined,
    });
  }
  return frames;
}

/**
 * Minimal fallback: only module!symbol present (e.g. from !analyze output snippets).
 */
function parseFallback(output: string): StackFrame[] {
  const frames: StackFrame[] = [];
  const RE = /([a-zA-Z0-9_]+)!([^\s\+\[\(]+)/g;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = RE.exec(output)) !== null) {
    frames.push({
      frameNumber: i++,
      returnAddress: '',
      stackPointer: '',
      module: m[1],
      functionName: m[2],
      offset: '0x0',
    });
  }
  return frames;
}
