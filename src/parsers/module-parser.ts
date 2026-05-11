import { ModuleInfo } from '../types/index.js';

/**
 * Parses the output of `lm` / `lmv` into structured ModuleInfo objects.
 *
 * Example lm line:
 *   00007ff8`99a30000 00007ff8`99b10000   ntdll      (pdb symbols)
 *
 * Example lmv extended detail block (multi-line, follows the base line):
 *   Image path: C:\Windows\System32\ntdll.dll
 *   File version:  10.0.22621.3296
 *   ...
 */
export class ModuleParser {
  static parse(output: string): ModuleInfo[] {
    const modules: ModuleInfo[] = [];

    // Split into module blocks (lmv emits a blank line between each entry)
    const blocks = output.split(/\n(?=\s*[0-9a-fA-F`])/);

    for (const block of blocks) {
      const headerMatch = block.match(
        /^([0-9a-fA-F`]+)\s+([0-9a-fA-F`]+)\s+(\S+)/,
      );
      if (!headerMatch) continue;

      const [, start, end, name] = headerMatch;

      // Skip table header
      if (name === 'start' || name === 'end') continue;

      let size = 0;
      try {
        const startN = BigInt(`0x${start.replace('`', '')}`);
        const endN = BigInt(`0x${end.replace('`', '')}`);
        size = Number(endN - startN);
      } catch {
        size = 0;
      }

      const pathMatch = block.match(/Image path:\s*(.+)/i);
      const versionMatch = block.match(/File version:\s*(.+)/i);
      const timestampMatch = block.match(/Timestamp:\s*(.+)/i);

      modules.push({
        name,
        baseAddress: start,
        size,
        path: pathMatch?.[1]?.trim(),
        version: versionMatch?.[1]?.trim(),
        timestamp: timestampMatch?.[1]?.trim(),
      });
    }

    return modules;
  }
}
