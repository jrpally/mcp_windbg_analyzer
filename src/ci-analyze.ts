#!/usr/bin/env node
/**
 * ci-analyze.ts — Batch dump analysis entry point for CI/CD pipelines.
 *
 * Usage:
 *   node dist/ci-analyze.js <pattern> [options]
 *
 * <pattern> can be:
 *   - A single dump file:           crash.dmp
 *   - A glob pattern:               "C:\dumps\*.dmp"
 *   - A directory (scans *.dmp):    C:\dumps\
 *   - Recursive glob:               "C:\dumps\**\*.dmp"
 *
 * Options:
 *   --output <dir>    Write reports to this directory (stdout if omitted)
 *   --repo   <path>   Repository root for source-code correlation
 *   --format markdown Output Markdown instead of JSON
 *   --exit-on-crash   Exit with code 1 if any exception was found (CI gate)
 *   --ai              Use AI agent loop (requires GITHUB_TOKEN or OPENAI_API_KEY)
 *   --max-calls <n>   Max WinDbg commands the AI may run per dump (default: 12)
 */
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'fs';
import { basename, extname, join, resolve } from 'path';
import { SessionManager } from './sessions/session-manager.js';
import { ReportGenerator } from './reports/report-generator.js';
import { CIAgentLoop, isLLMConfigured, AgentStep } from './ci-agent-loop.js';
import { DumpReport } from './types/index.js';

// ─── CLI argument parsing (no external deps) ─────────────────────────────────

function parseArgs(argv: string[]): {
  pattern: string;
  outputDir?: string;
  repoRoot?: string;
  format: 'json' | 'markdown';
  exitOnCrash: boolean;
  useAI: boolean;
  maxCalls: number;
} {
  const args = argv.slice(2);
  const pattern = args[0];

  const outputIdx = args.indexOf('--output');
  const repoIdx = args.indexOf('--repo');
  const maxCallsIdx = args.indexOf('--max-calls');

  return {
    pattern,
    outputDir: outputIdx !== -1 ? args[outputIdx + 1] : undefined,
    repoRoot: repoIdx !== -1 ? args[repoIdx + 1] : process.cwd(),
    format: args.includes('--format') && args[args.indexOf('--format') + 1] === 'markdown'
      ? 'markdown'
      : 'json',
    exitOnCrash: args.includes('--exit-on-crash'),
    useAI: args.includes('--ai'),
    maxCalls: maxCallsIdx !== -1 ? Number(args[maxCallsIdx + 1]) || 12 : 12,
  };
}

// ─── Glob resolver (no external deps) ────────────────────────────────────────

/**
 * Resolve a pattern to a list of absolute .dmp file paths.
 * Supports:
 *   - Exact file path
 *   - Directory  → all *.dmp files directly inside
 *   - Glob with * wildcard (single directory level)
 *   - Glob with ** wildcard (recursive)
 */
function resolveDumps(pattern: string): string[] {
  const abs = resolve(pattern);

  // Exact file
  if (existsSync(abs) && statSync(abs).isFile()) {
    return [abs];
  }

  // Directory → all *.dmp inside (non-recursive)
  if (existsSync(abs) && statSync(abs).isDirectory()) {
    return readdirSync(abs)
      .filter((f) => extname(f).toLowerCase() === '.dmp')
      .map((f) => join(abs, f));
  }

  // Glob pattern — split into dir part and file part
  const sep = Math.max(pattern.lastIndexOf('/'), pattern.lastIndexOf('\\'));
  const dirPart = sep >= 0 ? pattern.slice(0, sep) : '.';
  const filePart = sep >= 0 ? pattern.slice(sep + 1) : pattern;

  const recursive = filePart.includes('**') || pattern.includes('**');

  const baseDir = resolve(dirPart.replace(/\*\*/g, '').replace(/\/\//g, '/'));

  const matchFile = buildMatcher(filePart.replace('**/', '').replace('**\\', ''));

  return walkDir(baseDir, matchFile, recursive);
}

function buildMatcher(filePattern: string): (name: string) => boolean {
  // Convert simple glob (* and ?) to regex
  const regex = new RegExp(
    '^' +
      filePattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&') // escape regex chars except * ?
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.') +
      '$',
    'i',
  );
  return (name) => regex.test(name);
}

function walkDir(dir: string, match: (name: string) => boolean, recursive: boolean): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    try {
      const stat = statSync(full);
      if (stat.isDirectory() && recursive) {
        results.push(...walkDir(full, match, true));
      } else if (stat.isFile() && match(entry)) {
        results.push(full);
      }
    } catch {
      // skip unreadable entries
    }
  }
  return results;
}

// ─── Markdown formatter ───────────────────────────────────────────────────────

function toMarkdown(report: DumpReport): string {
  const lines: string[] = [
    `# Crash Dump Analysis`,
    ``,
    `**Dump:** \`${report.dumpPath}\``,
    `**Generated:** ${report.generatedAt.toISOString()}`,
    ``,
    `## Exception`,
  ];

  if (report.exception) {
    lines.push(
      `| Field | Value |`,
      `|---|---|`,
      `| Code | \`${report.exception.code}\` |`,
      `| Type | ${report.exception.description} |`,
      `| Faulting Thread | ${report.exception.faultingThread} |`,
      `| Top Frame | \`${report.exception.topFrame}\` |`,
      `| Suspected Issue | ${report.exception.suspectedIssue} |`,
      ``,
    );
  }

  lines.push(`## Root Cause`, ``, report.rootCauseHypothesis, ``);
  lines.push(`## Suggested Fix`, ``, report.suggestedFix, ``);

  if (report.regressionTests.length > 0) {
    lines.push(`## Regression Tests`);
    report.regressionTests.forEach((t, i) => lines.push(`${i + 1}. ${t}`));
    lines.push(``);
  }

  if (report.syncBlocks.length > 0) {
    lines.push(`## Active Sync Blocks (${report.syncBlocks.length})`);
    lines.push(`| Index | Owner Thread | Waiters | Type |`);
    lines.push(`|---|---|---|---|`);
    report.syncBlocks.forEach((sb) =>
      lines.push(`| ${sb.index} | ${sb.ownerThread} | ${sb.waiters} | ${sb.typeName} |`),
    );
    lines.push(``);
  }

  if (report.suspiciousPatterns.length > 0) {
    lines.push(`## Suspicious Code Patterns`);
    report.suspiciousPatterns.forEach((p) =>
      lines.push(`- **[${p.severity.toUpperCase()}]** ${p.description} — ${p.matches.length} match(es)`),
    );
    lines.push(``);
  }

  if (report.threads.length > 0) {
    lines.push(`## Thread Summary (${report.threads.length} threads)`);
    lines.push(`| ID | OS ID | Top Frame |`);
    lines.push(`|---|---|---|`);
    report.threads.slice(0, 10).forEach((t) =>
      lines.push(`| ${t.id} | ${t.osId} | \`${t.topFrame}\` |`),
    );
    lines.push(``);
  }

  return lines.join('\n');
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const opts = parseArgs(process.argv);

  if (!opts.pattern) {
    console.error(
      'Usage: ci-analyze <pattern> [--output dir] [--repo path] [--format markdown] [--exit-on-crash] [--ai] [--max-calls 12]\n' +
      '\n' +
      'Pattern examples:\n' +
      '  crash.dmp                 single file\n' +
      '  C:\\dumps\\                 all *.dmp in directory\n' +
      '  "C:\\dumps\\*.dmp"          glob (quote on Windows)\n' +
      '  "C:\\dumps\\**\\*.dmp"       recursive glob',
    );
    process.exit(2);
  }

  // Resolve all matching dump files
  const dumpFiles = resolveDumps(opts.pattern);

  if (dumpFiles.length === 0) {
    console.error(`[ci-analyze] No .dmp files found matching: ${opts.pattern}`);
    process.exit(2);
  }

  console.error(`[ci-analyze] Found ${dumpFiles.length} dump(s) to analyse`);
  dumpFiles.forEach((f, i) => console.error(`  ${i + 1}. ${f}`));

  // Validate AI config early
  if (opts.useAI) {
    if (!isLLMConfigured()) {
      console.error(
        '[ci-analyze] --ai requires an API key or token.\n' +
        '  GitHub Actions : GITHUB_TOKEN is set automatically\n' +
        '  OpenAI         : set OPENAI_API_KEY\n' +
        '  Azure OpenAI   : set AZURE_OPENAI_API_KEY + AZURE_OPENAI_ENDPOINT + AZURE_OPENAI_DEPLOYMENT',
      );
      process.exit(2);
    }
    const model = process.env['GITHUB_MODEL'] ?? process.env['OPENAI_MODEL'] ?? process.env['AZURE_OPENAI_DEPLOYMENT'] ?? 'gpt-4.1';
    console.error(`[ci-analyze] AI mode (Copilot SDK) — model: ${model}, max commands: ${opts.maxCalls}`);
  }

  // Create output directory once if needed
  if (opts.outputDir) {
    mkdirSync(opts.outputDir, { recursive: true });
  }

  const manager = new SessionManager();
  let anyCrash = false;
  let anyFailure = false;

  for (const dumpPath of dumpFiles) {
    console.error(`\n[ci-analyze] ── ${dumpPath} ──`);

    try {
      const session = await manager.openSession(dumpPath, {
        symbolPath: process.env['WINDBG_SYMBOL_PATH'],
      });

      let report: DumpReport;

      if (opts.useAI) {
        const loop = new CIAgentLoop(session, {
          maxCommandCalls: opts.maxCalls,
          onProgress: (step: AgentStep) => {
            if (step.type === 'command') {
              console.error(`  [ai] > ${step.command}  — ${step.reason}`);
              if (step.output) {
                const preview = step.output.split('\n').slice(0, 3).join('\n  [ai]   ');
                console.error(`  [ai]   ${preview}`);
              }
            } else if (step.type === 'finish') {
              console.error('  [ai] Finishing analysis …');
            } else if (step.type === 'thought' && step.message) {
              console.error(`  [ai] ${step.message.slice(0, 120)}`);
            }
          },
        });
        report = await loop.run();
      } else {
        const generator = new ReportGenerator(session, opts.repoRoot);
        report = await generator.generate();
      }

      // ── Write output ───────────────────────────────────────────────────────
      const ext = opts.format === 'markdown' ? 'md' : 'json';
      const content = opts.format === 'markdown' ? toMarkdown(report) : JSON.stringify(report, null, 2);

      if (opts.outputDir) {
        const outName = `${basename(dumpPath, '.dmp')}.${ext}`;
        const outPath = join(opts.outputDir, outName);
        writeFileSync(outPath, content, 'utf8');
        console.error(`[ci-analyze] Report → ${outPath}`);
      } else if (dumpFiles.length === 1) {
        process.stdout.write(content + '\n');
      } else {
        // Multiple dumps to stdout: separate with a clear divider
        process.stdout.write(`\n${'─'.repeat(60)}\n# ${dumpPath}\n${'─'.repeat(60)}\n${content}\n`);
      }

      // ── Per-dump summary ───────────────────────────────────────────────────
      console.error(`  Exception : ${report.exception?.code ?? 'none'} — ${report.exception?.description ?? ''}`);
      console.error(`  Top Frame : ${report.exception?.topFrame ?? 'n/a'}`);
      console.error(`  Root Cause: ${report.rootCauseHypothesis.slice(0, 100)}`);

      if (report.exception) anyCrash = true;

      await session.close();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[ci-analyze] FAILED: ${msg}`);
      anyFailure = true;
    }
  }

  await manager.shutdown();

  console.error(`\n[ci-analyze] Done. ${dumpFiles.length} dump(s) processed.`);

  if (anyFailure) process.exit(2);
  if (opts.exitOnCrash && anyCrash) process.exit(1);
  process.exit(0);
}

main();
