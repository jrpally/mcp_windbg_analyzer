import { DumpReport, ExceptionInfo, SuspiciousPattern, ThreadInfo, SyncBlock } from '../types/index.js';

/**
 * Produces structured prompts for AI reasoning over dump evidence.
 * The AI must reason ONLY over provided evidence — never speculate.
 */
export class ReasoningPrompts {
  /**
   * Full root-cause analysis prompt based on a complete DumpReport.
   */
  static rootCausePrompt(report: Partial<DumpReport>): string {
    const sections: string[] = [
      '# Crash Dump Evidence\n',
      '> Analyse ONLY the evidence below. Do not speculate beyond what is shown.\n',
    ];

    if (report.exception) {
      sections.push(buildExceptionSection(report.exception));
    }

    if (report.threads && report.threads.length > 0) {
      sections.push(buildThreadSection(report.threads));
    }

    if (report.syncBlocks && report.syncBlocks.length > 0) {
      sections.push(buildSyncBlockSection(report.syncBlocks));
    }

    if (report.suspiciousPatterns && report.suspiciousPatterns.length > 0) {
      sections.push(buildPatternSection(report.suspiciousPatterns));
    }

    if (report.repoMatches && report.repoMatches.length > 0) {
      sections.push(
        `## Repository Matches\n${report.repoMatches
          .slice(0, 5)
          .map((m) => `- \`${m.file}:${m.line}\` — ${m.matchText.trim()}`)
          .join('\n')}\n`,
      );
    }

    sections.push(ANALYSIS_INSTRUCTIONS);

    return sections.join('\n');
  }

  /**
   * Focused prompt for generating a minimal fix suggestion.
   */
  static fixSuggestionPrompt(
    exception: ExceptionInfo,
    topFrames: string[],
    patterns: SuspiciousPattern[],
  ): string {
    const highSeverity = patterns.filter((p) => p.severity === 'high');

    return `# Fix Suggestion Request

## Exception
- Code: ${exception.code}
- Type: ${exception.description}
- Faulting thread: ${exception.faultingThread}
- Suspected issue: ${exception.suspectedIssue}

## Top Stack Frames
${topFrames
  .slice(0, 6)
  .map((f, i) => `  ${i}. ${f}`)
  .join('\n')}

## High-Severity Patterns in Codebase
${
  highSeverity.length > 0
    ? highSeverity
        .map((p) => `  - ${p.description} (${p.matches.length} occurrence(s))`)
        .join('\n')
    : '  None detected'
}

## Instructions
1. Identify the specific method/line most likely causing the crash
2. Propose the minimal code change to fix the root cause
3. Flag if async/await refactoring is required
4. Note whether this is a regression-prone area requiring additional tests
`;
  }

  /**
   * Prompt for CI/CD automated PR comment generation.
   */
  static prCommentPrompt(report: DumpReport): string {
    return `# Automated Crash Analysis for PR Comment

## Summary
- Dump: ${report.dumpPath}
- Exception: ${report.exception?.code} — ${report.exception?.description}
- Faulting thread: ${report.exception?.faultingThread}
- Top frame: ${report.exception?.topFrame}

## Root Cause
${report.rootCauseHypothesis}

## Suggested Fix
${report.suggestedFix}

## Regression Tests Recommended
${report.regressionTests.map((t, i) => `${i + 1}. ${t}`).join('\n')}

Write a concise, developer-friendly GitHub PR comment (Markdown) summarising:
1. What crashed and why
2. The exact change recommended
3. Which tests to add
Keep it under 400 words.
`;
  }
}

// ─── Section builders ─────────────────────────────────────────────────────────

function buildExceptionSection(ex: ExceptionInfo): string {
  return `## Exception
| Field | Value |
|---|---|
| Code | \`${ex.code}\` |
| Type | ${ex.description} |
| Faulting Thread | ${ex.faultingThread} |
| Top Frame | \`${ex.topFrame}\` |
| Suspected Issue | ${ex.suspectedIssue} |
`;
}

function buildThreadSection(threads: ThreadInfo[]): string {
  const rows = threads
    .slice(0, 8)
    .map((t) => `| ${t.id} | ${t.osId} | \`${t.topFrame}\` |`)
    .join('\n');
  return `## Threads (${threads.length} total — top 8 shown)
| ID | OS ID | Top Frame |
|---|---|---|
${rows}
`;
}

function buildSyncBlockSection(blocks: SyncBlock[]): string {
  const rows = blocks
    .map((s) => `| ${s.index} | \`${s.ownerThread}\` | ${s.waiters} | ${s.typeName} |`)
    .join('\n');
  return `## Active Sync Blocks (${blocks.length})
| Index | Owner Thread | Waiters | Type |
|---|---|---|---|
${rows}
`;
}

function buildPatternSection(patterns: SuspiciousPattern[]): string {
  const high = patterns.filter((p) => p.severity === 'high');
  const medium = patterns.filter((p) => p.severity === 'medium');
  const lines = [
    ...high.map((p) => `  🔴 HIGH: ${p.description} — ${p.matches.length} match(es)`),
    ...medium.map((p) => `  🟡 MEDIUM: ${p.description} — ${p.matches.length} match(es)`),
  ];
  return `## Suspicious Code Patterns\n${lines.join('\n')}\n`;
}

const ANALYSIS_INSTRUCTIONS = `## Required Analysis

Based **solely** on the evidence above:

1. **Root Cause** — State the most probable root cause in one paragraph
2. **Crash Mechanics** — Explain the sequence of events that led to the crash
3. **Minimal Fix** — Describe the smallest code change that would prevent this crash
4. **Logging Improvements** — Suggest 1–2 log statements that would aid future diagnosis
5. **Regression Tests** — Recommend 2–3 specific test scenarios

⚠️ Do NOT hallucinate method names, line numbers, or details not present in the evidence.
`;
