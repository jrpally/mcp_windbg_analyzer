#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';

import { SessionManager } from './sessions/session-manager.js';
import { openDump } from './tools/open-dump.js';
import { runCommand } from './tools/run-command.js';
import { askDump } from './tools/ask-dump.js';
import { getThreads } from './tools/get-threads.js';
import { getException } from './tools/get-exception.js';
import { analyzeDeadlock } from './tools/analyze-deadlock.js';
import { mapStackToRepo } from './tools/map-stack-to-repo.js';
import { generateReport } from './tools/generate-report.js';

// ─── Server Bootstrap ─────────────────────────────────────────────────────────

const sessionManager = new SessionManager();

const server = new Server(
  { name: 'windbg-copilot-agent', version: '1.0.0' },
  { capabilities: { tools: {} } },
);

// ─── Tool Manifest ────────────────────────────────────────────────────────────

const TOOLS: Tool[] = [
  {
    name: 'open_dump',
    description:
      'Open a Windows crash dump (.dmp) file for analysis. Returns a session ID for subsequent calls.',
    inputSchema: {
      type: 'object',
      properties: {
        dump_path: {
          type: 'string',
          description: 'Absolute path to the .dmp file on the Windows machine running the MCP server.',
        },
        symbol_path: {
          type: 'string',
          description:
            'Optional symbol server path. Defaults to srv*C:\\Symbols*https://msdl.microsoft.com/download/symbols',
        },
      },
      required: ['dump_path'],
    },
  },
  {
    name: 'run_command',
    description:
      'Execute a single safe read-only WinDbg command in an active dump session. Only allowed analysis commands are accepted.',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', description: 'Session ID returned by open_dump.' },
        command: {
          type: 'string',
          description:
            'WinDbg command (e.g. "!analyze -v", "kb", "~* kb", "!syncblk", "!dumpheap -stat").',
        },
      },
      required: ['session_id', 'command'],
    },
  },
  {
    name: 'ask_dump',
    description:
      'Ask a natural-language question about the crash dump. The tool automatically routes to the correct WinDbg commands and returns structured evidence.',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', description: 'Session ID returned by open_dump.' },
        question: {
          type: 'string',
          description:
            'Natural language question, e.g. "why did it crash?", "is there a deadlock?", "show suspicious threads".',
        },
      },
      required: ['session_id', 'question'],
    },
  },
  {
    name: 'get_threads',
    description: 'Return all threads with their full stack traces from the dump.',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', description: 'Session ID returned by open_dump.' },
      },
      required: ['session_id'],
    },
  },
  {
    name: 'get_exception',
    description:
      'Extract structured exception information: exception code, type, faulting thread, top frame, and suspected issue.',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', description: 'Session ID returned by open_dump.' },
      },
      required: ['session_id'],
    },
  },
  {
    name: 'analyze_deadlock',
    description:
      'Analyse the dump for deadlocks, blocked threads, and lock contention using thread stacks and sync blocks.',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', description: 'Session ID returned by open_dump.' },
      },
      required: ['session_id'],
    },
  },
  {
    name: 'map_stack_to_repo',
    description:
      'Map faulting stack frames to source files in the repository using ripgrep. Identifies suspicious concurrency patterns.',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', description: 'Session ID returned by open_dump.' },
        repo_root: {
          type: 'string',
          description: 'Absolute path to the repository root to search.',
        },
      },
      required: ['session_id', 'repo_root'],
    },
  },
  {
    name: 'generate_report',
    description:
      'Generate a comprehensive structured dump analysis report including exception, threads, modules, heap, sync blocks, and AI-ready root cause hypothesis.',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', description: 'Session ID returned by open_dump.' },
        repo_root: {
          type: 'string',
          description: 'Optional repository root for source-code correlation.',
        },
      },
      required: ['session_id'],
    },
  },
];

// ─── Request Handlers ─────────────────────────────────────────────────────────

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;

  try {
    let result: unknown;

    switch (name) {
      case 'open_dump':
        result = await openDump(
          sessionManager,
          args['dump_path'] as string,
          args['symbol_path'] as string | undefined,
        );
        break;

      case 'run_command':
        result = await runCommand(
          sessionManager,
          args['session_id'] as string,
          args['command'] as string,
        );
        break;

      case 'ask_dump':
        result = await askDump(
          sessionManager,
          args['session_id'] as string,
          args['question'] as string,
        );
        break;

      case 'get_threads':
        result = await getThreads(sessionManager, args['session_id'] as string);
        break;

      case 'get_exception':
        result = await getException(sessionManager, args['session_id'] as string);
        break;

      case 'analyze_deadlock':
        result = await analyzeDeadlock(sessionManager, args['session_id'] as string);
        break;

      case 'map_stack_to_repo':
        result = await mapStackToRepo(
          sessionManager,
          args['session_id'] as string,
          args['repo_root'] as string,
        );
        break;

      case 'generate_report':
        result = await generateReport(
          sessionManager,
          args['session_id'] as string,
          args['repo_root'] as string | undefined,
        );
        break;

      default:
        return {
          content: [{ type: 'text' as const, text: `Unknown tool: ${name}` }],
          isError: true,
        };
    }

    return {
      content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: 'text' as const, text: `Internal error: ${msg}` }],
      isError: true,
    };
  }
});

// ─── Entry Point ──────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);

  const shutdown = async () => {
    await sessionManager.shutdown();
    await server.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err: unknown) => {
  console.error('Fatal MCP server error:', err);
  process.exit(1);
});
