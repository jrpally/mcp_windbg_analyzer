import { SyncBlock } from '../types/index.js';

/**
 * Parses the output of `!syncblk` / `!syncblk -all`.
 *
 * Example output:
 *   Index SyncBlock MonitorHeld Recursion Owning Thread Info  SyncBlock Owner
 *       1 000001a2c3d4e5f0    3           1    000001b3 00001234 MyApp.Worker
 */
export class SyncBlockParser {
  static parse(output: string): SyncBlock[] {
    const blocks: SyncBlock[] = [];

    // Skip header; each data line: index  syncBlockAddr  monitorHeld  recursion  ownerThreadAddr  osThreadId  typeName
    const RE =
      /^\s*(\d+)\s+([0-9a-fA-F`]+)\s+(\d+)\s+(\d+)\s+([0-9a-fA-F`]+)\s+([0-9a-fA-F]+)\s+(.*)/gm;

    let m: RegExpExecArray | null;
    while ((m = RE.exec(output)) !== null) {
      const [, index, syncBlock, monitorHeld, , ownerThread, , rest] = m;

      // monitorHeld = 1 means the lock is held; values > 1 indicate waiters
      const held = parseInt(monitorHeld, 10);
      const waiters = Math.max(0, held - 1);

      blocks.push({
        index: parseInt(index, 10),
        syncBlock,
        monitorHolder: ownerThread,
        ownerThread,
        waiters,
        typeName: rest.trim(),
      });
    }

    return blocks;
  }
}
