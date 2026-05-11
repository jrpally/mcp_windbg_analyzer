# WinDbg Copilot Agent — Repository Instructions

This repository contains an AI-powered Windows crash dump analysis platform.
GitHub Copilot is configured as a WinDbg debugging specialist for this codebase.

## Architecture Principles

- **Evidence-first reasoning**: The AI must NEVER reason directly over raw dump bytes.
  The workflow is always: `.dmp → CDB/WinDbg → structured parsers → AI reasoning`.
- **Read-only enforcement**: All WinDbg commands pass through `CommandValidator`.
  Execution-control commands (`g`, `p`, `t`, `.kill`, etc.) are always blocked.
- **Structured types over strings**: All parser output is strongly-typed TypeScript.
  Never pass raw CDB output strings directly to AI — always parse first.
- **Separation of concerns**:
  - `src/windbg/` — CDB process management and command execution
  - `src/parsers/` — output parsing into typed models
  - `src/sessions/` — session lifecycle management
  - `src/tools/` — MCP tool implementations (one file per tool)
  - `src/repo/` — repository correlation using ripgrep
  - `src/prompts/` — command routing and AI reasoning prompt templates
  - `src/reports/` — full report orchestration

## When Suggesting Code Changes

- All new WinDbg commands must be added to the allowlist in `command-validator.ts`
- New parsers must produce types defined in `src/types/index.ts`
- New MCP tools must be registered in `src/mcp-server.ts` TOOLS array
- Maintain `ToolResponse<T>` return shape from all tool functions
- Session state must be managed only through `SessionManager`

## Testing

- Unit tests in `tests/` use Jest with ts-jest
- Parser tests use sample WinDbg output strings — no CDB required
- Integration tests that need CDB are guarded with conditional skips
- Run: `npm test`

## Building

```bash
npm run build   # TypeScript compilation → dist/
npm start       # Start MCP server (stdio transport)
npm run dev     # ts-node dev mode
```

## CI/CD Dump Analysis

```bash
node dist/ci-analyze.js <dump.dmp> --output report.json --repo /path/to/repo
```

Use `--format markdown` for human-readable output suitable for PR comments.
Use `--exit-on-crash` to fail the CI step when an exception is found.

## MCP Tool Naming Convention

Tool names use `snake_case`. Input schema properties use `snake_case`.
Session IDs are UUIDs returned by `open_dump`.

## Security

- Never log or expose symbol server credentials
- Input dump paths are validated for existence before spawning CDB
- CDB is spawned with `windowsHide: true` and no shell elevation
- ripgrep searches are scoped to the provided `repo_root`
