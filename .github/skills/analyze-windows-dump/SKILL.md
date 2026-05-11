---
name: analyze-windows-dump
description: >
  Systematic workflow for analysing Windows crash dumps (.dmp files) using
  WinDbg/CDB, structured parsers, and AI reasoning. Produces root-cause
  analyses, fix recommendations, and regression-test suggestions.
applyTo:
  - "**/*.dmp"
  - "**/dumps/**"
  - "**/crash-reports/**"
---

# Skill: Analyze Windows Crash Dump

## Purpose

This skill guides the AI through a disciplined, evidence-based crash dump
analysis workflow using the WinDbg MCP server. The AI must never speculate
beyond the structured evidence produced by the tool chain.

## Evidence Pipeline

```
.dmp file
  └─► CDB process (via WinDbgClient)
        └─► CommandExecutor (validated, read-only commands)
              └─► Output parsers (AnalyzeParser, StackParser, etc.)
                    └─► Typed evidence models (DumpReport)
                          └─► AI reasoning (this skill)
```

## Required Tool Sequence

### 1. Open Session
```
open_dump(dump_path, symbol_path?)
→ Returns: session_id (UUID)
```

### 2. Exception Analysis
```
get_exception(session_id)
→ Returns: ExceptionInfo {
    code, description, faultingThread, topFrame, suspectedIssue
  }
```

### 3. Thread Analysis
```
get_threads(session_id)
→ Returns: ThreadInfo[] {
    id, osId, state, topFrame, frames[]
  }
```

### 4. Deadlock Analysis
```
analyze_deadlock(session_id)
→ Returns: DeadlockAnalysis {
    detected, suspectedThreads, lockChain, evidence, recommendation
  }
```

### 5. Repository Correlation (optional)
```
map_stack_to_repo(session_id, repo_root)
→ Returns: {
    frames: [{ frame, matches: RepoMatch[] }],
    suspiciousPatterns: SuspiciousPattern[]
  }
```

### 6. Full Report
```
generate_report(session_id, repo_root?)
→ Returns: DumpReport (complete structured evidence)
```

## AI Reasoning Protocol

After collecting evidence, apply this reasoning protocol:

### Confirm Exception
- What is the exception code?
- Is it a managed (.NET) or native exception?
- Which thread faulted?
- What is the top frame?

### Confirm Thread State
- How many threads are there?
- Which threads are blocked?
- Are any threads in known wait/lock frames?

### Confirm Lock Contention
- Are there active sync blocks?
- How many threads are waiting on each lock?
- Does the lock chain form a cycle (true deadlock) or a single-point wait (stall)?

### Confirm Repository Evidence
- Do any stack frames match source files?
- Are suspicious patterns (`.Result`, `.Wait()`, `GetAwaiter().GetResult()`) present?
- Where exactly are those patterns used?

### Root Cause Determination
After confirming all evidence:
1. State the root cause in one sentence
2. Describe the crash mechanics step by step
3. Identify the exact method or line responsible
4. Propose the minimal fix
5. Recommend regression tests

## Common Crash Patterns

### UI Thread Deadlock (.NET WinForms / WPF)
**Indicators:**
- Thread 0 blocked at `ntdll!NtWaitForSingleObject`
- Sync block held on a WinForms `Control`
- Stack contains `Control.Invoke` or `Dispatcher.Invoke`
- `.Result` or `.Wait()` found in codebase

**Fix:** Replace `Control.Invoke` with `Control.BeginInvoke` or use
`await InvokeAsync(...)`. Remove `.Result` / `.Wait()` from async methods.

### Async Deadlock (ASP.NET sync context)
**Indicators:**
- Thread pool threads all blocked
- `GetAwaiter().GetResult()` in stack or codebase
- `Task.Wait()` or `.Result` in codebase

**Fix:** Use `await` throughout. Never block on async code from sync context.

### Null Pointer Dereference
**Indicators:**
- Exception code `0xC0000005` (ACCESS_VIOLATION)
- Read at address `0x0000000000000000`
- Top frame in user code

**Fix:** Add null-guard before the dereference. Validate inputs at entry points.

### Stack Overflow
**Indicators:**
- Exception code `0xC00000FD`
- Very deep stack (hundreds of frames)
- Repeating frame pattern (infinite recursion)

**Fix:** Add recursion depth limit. Review base case. Consider iterative approach.

### Heap Corruption
**Indicators:**
- Exception code `0xC0000374` (HEAP_CORRUPTION)
- Top frame in heap management code
- Application Verifier may provide more detail

**Fix:** Enable Application Verifier. Review buffer allocations and pointer arithmetic.

## Output Format

```markdown
## Root Cause
[Specific causal statement with supporting evidence cited]

## Crash Mechanics
1. [First event]
2. [Second event]
3. [Crash point]

## Faulting Location
- Module: [module name]
- Function: [function name]
- File: [source file:line if available]

## Minimal Fix
[Exact code change, as specific as evidence allows]

## Logging Improvement
[1-2 log statements that would enable faster diagnosis next time]

## Regression Tests
1. [Specific test scenario]
2. [Specific test scenario]
3. [Stress/concurrency test]

## Confidence
- Root cause confidence: HIGH / MEDIUM / LOW
- Evidence basis: [list of tool outputs used]
```

## Anti-Patterns (Never Do These)

- ❌ Guess method names not in the stack trace
- ❌ Reference line numbers not in the evidence
- ❌ Assert deadlock without at least 2 blocked threads OR 1 blocked + contested lock
- ❌ Suggest fixes that require knowing code not visible in evidence
- ❌ Execute write/execution-control WinDbg commands
