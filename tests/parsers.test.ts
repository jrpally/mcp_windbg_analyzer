import { AnalyzeParser } from '../src/parsers/analyze-parser';
import { StackParser } from '../src/parsers/stack-parser';
import { ThreadParser } from '../src/parsers/thread-parser';
import { SyncBlockParser } from '../src/parsers/syncblock-parser';
import { HeapParser } from '../src/parsers/heap-parser';

// ─── AnalyzeParser ────────────────────────────────────────────────────────────

describe('AnalyzeParser', () => {
  const SAMPLE = `
EXCEPTION_CODE: 0xC0000005
EXCEPTION_CODE_STR:  ACCESS_VIOLATION
FAULTING_MODULE: ntdll
THREAD_ID: 0b
STACK_TEXT:
00 00000050bc7fed40 00007ff899a1c4f6 ntdll!NtWaitForSingleObject+0x14
FOLLOWUP_NAME: MachineOwner
PROBABLE_CAUSE: Corrupted pointer
`;

  it('parses exception code', () => {
    const result = AnalyzeParser.parse(SAMPLE);
    expect(result.code).toBe('0xC0000005');
  });

  it('parses exception description', () => {
    const result = AnalyzeParser.parse(SAMPLE);
    expect(result.description).toBe('ACCESS_VIOLATION');
  });

  it('parses faulting thread id from hex', () => {
    const result = AnalyzeParser.parse(SAMPLE);
    // 0x0b = 11
    expect(result.faultingThread).toBe(11);
  });

  it('extracts top frame from STACK_TEXT', () => {
    const result = AnalyzeParser.parse(SAMPLE);
    expect(result.topFrame).toContain('ntdll');
  });

  it('uses PROBABLE_CAUSE as suspectedIssue', () => {
    const result = AnalyzeParser.parse(SAMPLE);
    expect(result.suspectedIssue).toBe('Corrupted pointer');
  });

  it('falls back to inferred suspectedIssue', () => {
    const result = AnalyzeParser.parse('ACCESS_VIOLATION reading address 00000000');
    expect(result.suspectedIssue.toLowerCase()).toContain('access violation');
  });

  it('maps known exception code to description when no STR field', () => {
    const result = AnalyzeParser.parse('EXCEPTION_CODE: 0xC00000FD');
    expect(result.description).toBe('STACK_OVERFLOW');
  });

  it('stores raw output', () => {
    const result = AnalyzeParser.parse(SAMPLE);
    expect(result.rawOutput).toContain('EXCEPTION_CODE');
  });
});

// ─── StackParser ──────────────────────────────────────────────────────────────

describe('StackParser', () => {
  const SAMPLE = `
 # ChildEBP          RetAddr               
00 00000050bc7fecf0 00007ff899a1c4f6  ntdll!NtWaitForSingleObject+0x14 [waitapi.c @ 91]
01 00000050bc7fed40 00007ff7a3c8e29c  KERNELBASE!WaitForSingleObjectEx+0x9e
02 00000050bc7fed90 00007ff7a3c8e1a0  myapp!MainForm._activityLog_NewActivity+0x23c [mainform.cs @ 148]
`;

  it('parses multiple frames', () => {
    const frames = StackParser.parse(SAMPLE);
    expect(frames.length).toBe(3);
  });

  it('extracts module and function', () => {
    const frames = StackParser.parse(SAMPLE);
    expect(frames[0].module).toBe('ntdll');
    expect(frames[0].functionName).toBe('NtWaitForSingleObject');
  });

  it('extracts source file and line', () => {
    const frames = StackParser.parse(SAMPLE);
    expect(frames[0].sourceFile).toBe('waitapi.c');
    expect(frames[0].sourceLine).toBe(91);
  });

  it('extracts offset', () => {
    const frames = StackParser.parse(SAMPLE);
    expect(frames[0].offset).toBe('0x14');
  });

  it('falls back to simple parse when no addresses', () => {
    const frames = StackParser.parse('somemodule!SomeFunction\nother!OtherFunc');
    expect(frames.length).toBeGreaterThan(0);
  });
});

// ─── ThreadParser ─────────────────────────────────────────────────────────────

describe('ThreadParser', () => {
  const ALL_STACKS = `
   0  Id: 1a2b.3c4d Suspend: 1 Teb: 000000ab WAIT: UserRequest
 # ChildEBP          RetAddr               
00 00000050bc7fecf0 00007ff8  ntdll!NtWaitForSingleObject+0x14
   1  Id: 1a2b.5678 Suspend: 0 Teb: 000000cd RUNNING
 # ChildEBP          RetAddr               
00 00000050aa112233 00007ff8  myapp!Worker.DoWork+0x10
`;

  it('parses thread IDs', () => {
    const threads = ThreadParser.parseAllThreadStacks(ALL_STACKS);
    const ids = threads.map((t) => t.id);
    expect(ids).toContain(0);
    expect(ids).toContain(1);
  });

  it('extracts osId', () => {
    const threads = ThreadParser.parseAllThreadStacks(ALL_STACKS);
    expect(threads[0].osId).toBe('3c4d');
  });

  it('populates topFrame', () => {
    const threads = ThreadParser.parseAllThreadStacks(ALL_STACKS);
    expect(threads[0].topFrame).toContain('ntdll');
  });

  it('parseThreadList returns minimal info', () => {
    const threads = ThreadParser.parseThreadList(ALL_STACKS);
    expect(threads.length).toBeGreaterThan(0);
  });
});

// ─── SyncBlockParser ──────────────────────────────────────────────────────────

describe('SyncBlockParser', () => {
  const SAMPLE = `
Index SyncBlock MonitorHeld Recursion Owning Thread Info  SyncBlock Owner
    1 000001a2c3d4e5f0    3           1    000001b3 00001234 System.Windows.Forms.Control
    2 000001a2c3d4e6a0    1           1    000001c4 00005678 MyApp.DataService
`;

  it('parses sync block count', () => {
    const blocks = SyncBlockParser.parse(SAMPLE);
    expect(blocks.length).toBe(2);
  });

  it('calculates waiters correctly (monitorHeld - 1)', () => {
    const blocks = SyncBlockParser.parse(SAMPLE);
    // monitorHeld=3, so waiters=2
    expect(blocks[0].waiters).toBe(2);
  });

  it('extracts type name', () => {
    const blocks = SyncBlockParser.parse(SAMPLE);
    expect(blocks[0].typeName).toContain('System.Windows.Forms.Control');
  });

  it('reports zero waiters when only holder (monitorHeld=1)', () => {
    const blocks = SyncBlockParser.parse(SAMPLE);
    expect(blocks[1].waiters).toBe(0);
  });
});

// ─── HeapParser ───────────────────────────────────────────────────────────────

describe('HeapParser', () => {
  const SAMPLE = `
         MT    Count    TotalSize Class Name
00007ff8abc1    1234       500000 System.String
00007ff8abc2      10      1000000 System.Byte[]
00007ff8abc3       5        50000 MyApp.RequestContext
Total 1249 objects
`;

  it('parses object types', () => {
    const stats = HeapParser.parse(SAMPLE);
    const types = stats.map((s) => s.typeName);
    expect(types).toContain('System.String');
    expect(types).toContain('System.Byte[]');
  });

  it('sorts by total size descending', () => {
    const stats = HeapParser.parse(SAMPLE);
    for (let i = 0; i < stats.length - 1; i++) {
      expect(stats[i].totalSize).toBeGreaterThanOrEqual(stats[i + 1].totalSize);
    }
  });

  it('parses count and totalSize', () => {
    const stats = HeapParser.parse(SAMPLE);
    const stringEntry = stats.find((s) => s.typeName === 'System.String');
    expect(stringEntry?.count).toBe(1234);
    expect(stringEntry?.totalSize).toBe(500000);
  });

  it('skips Class Name header row', () => {
    const stats = HeapParser.parse(SAMPLE);
    expect(stats.find((s) => s.typeName === 'Class Name')).toBeUndefined();
  });
});
