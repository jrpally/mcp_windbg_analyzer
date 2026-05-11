# AI-Powered Windows Crash Dump Analysis with GitHub Copilot and WinDbg

## How we turned hours of manual debugging into an automated, agentic pipeline

---

### The Problem

Every Windows application team has lived this scenario: production goes down at 2 AM, a crash dump lands in your inbox at 600 MB, and someone has to open WinDbg, remember the right incantation of obscure commands, and spend the next three hours piecing together a root cause. The knowledge required is deep — CLR internals, native stack unwinding, heap corruption patterns, deadlock detection — and it is locked inside the heads of a handful of senior engineers.

We asked: what if a GitHub Copilot agent could do that job instead?

---

### What We Built

**windbg-copilot-agent** is a TypeScript platform that exposes Windows crash dump analysis through two surfaces. The full source is at [github.com/jrpally/mcp_windbg_analyzer](https://github.com/jrpally/mcp_windbg_analyzer).

1. **An MCP server** — lets you talk to your crash dump in plain English from VS Code Copilot Chat using the `@WinDbg` agent
2. **A CI/CD CLI tool** — runs automatically on every dump artifact in your pipeline and emits structured Markdown or JSON reports

The project uses `@github/copilot-sdk` as its reasoning engine, `cdb.exe` (the command-line WinDbg) as its eyes into the dump, and the Model Context Protocol (MCP) as the glue between them.

---

### Architecture

```
┌─────────────────────────────────────────────────────┐
│  VS Code Copilot Chat  (@WinDbg agent)              │
│  or  ci-analyze.js  (GitHub Actions / CLI)          │
└──────────────────────┬──────────────────────────────┘
                       │ MCP / direct call
┌──────────────────────▼──────────────────────────────┐
│               mcp-server.ts / ci-agent-loop.ts      │
│  • CopilotClient  (@github/copilot-sdk)             │
│  • Tool: run_windbg_command                         │
│  • Tool: finish_analysis                            │
└──────────────────────┬──────────────────────────────┘
                       │ spawns
┌──────────────────────▼──────────────────────────────┐
│           DumpSession  (sessions/dump-session.ts)   │
│  • Spawns  cdb.exe  with the dump loaded            │
│  • CommandValidator — allowlist of safe commands    │
│  • Parsers: exception, threads, modules, heap       │
└─────────────────────────────────────────────────────┘
```

The MCP server registers eight tools the Copilot agent can call:

| Tool | What it does |
|---|---|
| `open_dump` | Loads the .dmp file into a CDB session |
| `get_exception` | Extracts the exception record and faulting thread |
| `get_threads` | Lists all threads with stack summaries |
| `run_command` | Executes any allowed WinDbg command |
| `analyze_deadlock` | Runs syncblock and lock graph analysis |
| `map_stack_to_repo` | Correlates stack frames to local source files via ripgrep |
| `generate_report` | Emits the final structured report |
| `ask_dump` | Free-form natural language question about the dump |

---

### The Agentic Loop

The most interesting part is `ci-agent-loop.ts` — the autonomous analysis engine used in CI/CD mode. When you pass `--ai`, this is what happens:

**1. Initial context gathering**

Before the LLM sees anything, the loop automatically runs four commands — `vertarget`, `.exr -1`, `lm`, and `~` — and packages their output into a structured prompt. The model starts with facts, not guesses.

**2. Tool-driven investigation**

The loop creates a `CopilotClient` session with two tools registered via `defineTool`:

- `run_windbg_command` — the agent calls this to run any of ~25 approved WinDbg commands. Each call goes through a `CommandValidator` allowlist so the agent can never execute destructive or write commands.
- `finish_analysis` — the agent calls this when it has enough evidence, passing a structured result with root cause, suggested fix, exception code, severity, confidence, and a list of regression test scenarios.

The model decides the investigation path. For a typical CLR crash it might call `!analyze -v`, then `!clrstack`, then `!pe`, then `!dumpheap -stat` — adapting based on what each command reveals.

**3. Report generation**

When `finish_analysis` fires, the result is mapped to a `DumpReport` and rendered as Markdown, JSON, or plain text.

```typescript
// The agent's entire reasoning loop, simplified:
const copilotSession = await client.createSession({
  model: 'gpt-4.1',
  systemMessage: { mode: 'replace', content: SYSTEM_PROMPT },
  tools: [runWinDbgCommandTool, finishAnalysisTool],
  onPermissionRequest: approveAll,
});

await copilotSession.sendAndWait({ prompt: initialDumpContext });
```

That's it. The model handles the investigation strategy.

---

### GitHub Actions Integration

Because `GITHUB_TOKEN` is automatically available in every GitHub Actions job, no extra secrets are needed:

```yaml
- name: Analyze crash dumps
  env:
    GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
  run: |
    node dist/ci-analyze.js "artifacts/**/*.dmp" \
      --ai --format markdown \
      --output reports/ \
      --exit-on-crash
```

The `--exit-on-crash` flag sets exit code 1 if any dump contains an unhandled exception, making it a real CI gate.

---

### Interactive Mode in VS Code

With the MCP server configured in `.vscode/mcp.json`, you can drive the analysis conversationally:

```
@WinDbg open C:\dumps\myapp_crash.dmp
@WinDbg why did it crash?
@WinDbg is there a deadlock?
@WinDbg map top stack frames to this repository
@WinDbg suggest the minimal fix
@WinDbg generate the full report
```

The agent maintains session state across turns — you can ask follow-up questions, dig into a specific thread, or ask it to explain a particular stack frame in detail.

---

### Key Technical Decisions

**`@github/copilot-sdk` over raw OpenAI calls**

We started with a direct OpenAI client and replaced it. The SDK gives us proper tool execution lifecycle, session management, and automatic GitHub Token auth — all wired together. No API key management in the repo.

**CDB over WinDbg GUI**

`cdb.exe` is the headless command-line debugger from the same Windows SDK package as WinDbg. It's scriptable, produces clean text output, and runs perfectly in CI. The same commands that work interactively in WinDbg work in CDB.

**Command allowlist**

The `CommandValidator` only permits read-only analysis commands. The agent cannot call `.kill`, `~*n`, `eb`, or any other command that could modify process state or produce side effects. Safe-by-default matters when you're giving an LLM access to a system tool.

**JSON Schema for tool parameters instead of Zod**

The SDK bundles Zod v4; the project uses Zod v3. Rather than fighting version conflicts, tool parameters are described as plain JSON Schema objects — compatible with both, no runtime coupling.

---

### What's Next

- **Automatic symbol download** — integrate the Microsoft public symbol server more tightly so the first `!analyze` always has full symbols
- **Diff analysis** — compare two dumps from the same process to detect regressions between releases
- **GitHub Issues integration** — auto-create a bug report with the Markdown report attached when `--exit-on-crash` fires

---

### Try It

```powershell
git clone https://github.com/jrpally/mcp_windbg_analyzer.git
cd mcp_windbg_analyzer
npm ci && npm run build

$env:GITHUB_TOKEN = "ghp_..."
$env:WINDBG_SYMBOL_PATH = "srv*C:\Symbols*https://msdl.microsoft.com/download/symbols"
node dist/ci-analyze.js "C:\dumps\*.dmp" --ai --format markdown
```

The only prerequisite beyond Node.js is the Windows Debugging Tools from the Windows SDK — a free download. If you're already on GitHub, the token is already in your pocket.

---

*Windows crash analysis has always required rare, expensive expertise. Giving that expertise to a Copilot agent — with a safe tool sandbox and a structured output contract — makes it a solved problem for the rest of the team.*
