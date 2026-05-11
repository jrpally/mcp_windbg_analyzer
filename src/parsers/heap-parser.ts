import { HeapStat } from '../types/index.js';

/**
 * Parses the output of `!dumpheap -stat`.
 *
 * Example line:
 *   00007ff8abc12345      1234     5678901 System.String
 *   MT          Count       TotalSize Class Name
 */
export class HeapParser {
  static parse(output: string): HeapStat[] {
    const stats: HeapStat[] = [];

    // Skip header lines; each data line has: <MT hex> <count> <totalSize> <typeName>
    const RE = /^([0-9a-fA-F`]{8,})\s+(\d+)\s+(\d+)\s+(.+)$/gm;
    let m: RegExpExecArray | null;

    while ((m = RE.exec(output)) !== null) {
      const [, mt, count, totalSize, typeName] = m;
      const trimmedType = typeName.trim();

      // Skip table header row and free-block entries
      if (
        trimmedType === 'Class Name' ||
        trimmedType === 'Free' ||
        trimmedType === ''
      ) {
        continue;
      }

      stats.push({
        methodTable: mt,
        count: parseInt(count, 10),
        totalSize: parseInt(totalSize, 10),
        typeName: trimmedType,
      });
    }

    // Sort descending by total bytes (largest consumers first)
    return stats.sort((a, b) => b.totalSize - a.totalSize);
  }
}
