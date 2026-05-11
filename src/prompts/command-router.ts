import { CommandRouteResult } from '../types/index.js';

interface Route {
  /** Lower-cased keywords that activate this route. */
  keywords: string[];
  /** Ordered list of WinDbg commands to execute. */
  commands: string[];
  /** Human-readable explanation of the route. */
  reasoning: string;
}

/**
 * Keyword-based routing table.
 * Routes are evaluated by counting keyword hits; the route with the highest
 * score wins. Ties go to the first matching route.
 */
const ROUTES: ReadonlyArray<Route> = [
  {
    keywords: ['why', 'crash', 'exception', 'fault', 'error', 'cause', 'what happened'],
    commands: ['!analyze -v', '.ecxr', 'kb'],
    reasoning:
      'Running automated crash analysis (!analyze -v), capturing exception context (.ecxr), and extracting the faulting stack (kb)',
  },
  {
    keywords: ['deadlock', 'hang', 'freeze', 'stuck', 'lock', 'waiting', 'blocked', 'contention'],
    commands: ['~* kb', '!syncblk', '!threads'],
    reasoning:
      'Collecting all thread stacks (~* kb), sync-block table (!syncblk), and CLR thread list (!threads) to detect lock contention',
  },
  {
    keywords: ['thread', 'threads', 'all stacks', 'stack trace', 'suspicious thread', 'show threads'],
    commands: ['~', '~* kb'],
    reasoning: 'Listing all threads (~) and capturing their full call stacks (~* kb)',
  },
  {
    keywords: ['memory', 'heap', 'allocation', 'leak', 'oom', 'out of memory', 'gen2', 'large object'],
    commands: ['!dumpheap -stat', '!eeheap', '!address -summary'],
    reasoning:
      'Analysing managed heap statistics (!dumpheap -stat), CLR heap segments (!eeheap), and virtual-memory summary (!address -summary)',
  },
  {
    keywords: ['module', 'modules', 'loaded', 'dll', 'version', 'image'],
    commands: ['lm'],
    reasoning: 'Listing all loaded modules with base addresses and versions (lm)',
  },
  {
    keywords: ['clr', 'managed', '.net', 'dotnet', 'managed stack', 'clrstack', 'finalizer'],
    commands: ['!threads', '!clrstack -a'],
    reasoning: 'Inspecting CLR thread list (!threads) and managed call stacks (!clrstack -a)',
  },
  {
    keywords: ['inner exception', 'managed exception', '.net exception', 'last exception'],
    commands: ['!pe', '!clrstack'],
    reasoning: 'Dumping the last .NET exception (!pe) and managed call stack (!clrstack)',
  },
  {
    keywords: ['symbol', 'symbols', 'pdb', 'reload', 'missing symbol'],
    commands: ['.sympath', '.reload'],
    reasoning: 'Verifying the symbol path (.sympath) and reloading symbols (.reload)',
  },
  {
    keywords: ['map', 'source', 'code', 'file', 'repository', 'frame', 'frames', 'method'],
    commands: ['!analyze -v', 'kb'],
    reasoning:
      'Extracting faulting analysis and stack frames for source-code correlation against the repository',
  },
  {
    keywords: ['fix', 'recommend', 'suggestion', 'solution', 'repair', 'how to fix', 'patch'],
    commands: ['!analyze -v', 'kb', '!syncblk'],
    reasoning:
      'Gathering comprehensive crash evidence (analysis + stack + locks) needed for fix recommendation',
  },
  {
    keywords: ['register', 'registers', 'cpu', 'context'],
    commands: ['.ecxr', 'r'],
    reasoning: 'Capturing exception context register state (.ecxr) and current registers (r)',
  },
  {
    keywords: ['thread pool', 'threadpool', 'worker thread', 'io thread'],
    commands: ['!threadpool', '!threads'],
    reasoning: 'Analysing the CLR thread pool state (!threadpool) and all threads (!threads)',
  },
];

const DEFAULT_ROUTE: Route = {
  keywords: [],
  commands: ['!analyze -v', 'kb'],
  reasoning: 'Default analysis: automated crash report and faulting stack trace',
};

/**
 * Translates a natural-language question into a sequence of WinDbg commands.
 */
export class CommandRouter {
  static route(question: string): CommandRouteResult {
    const lower = question.toLowerCase();

    let bestRoute: Route = DEFAULT_ROUTE;
    let bestScore = 0;

    for (const route of ROUTES) {
      const score = route.keywords.filter((kw) => lower.includes(kw)).length;
      if (score > bestScore) {
        bestScore = score;
        bestRoute = route;
      }
    }

    return {
      question,
      commands: bestRoute.commands,
      reasoning: bestRoute.reasoning,
    };
  }
}
