/**
 * Reads the JSON report of the Vitest run of `tools/measure/break-test.sh`, and prints the tests
 * that fail: `node tools/measure/src/break-test.ts <report.json> [<root>]`. It exits with 0 when a
 * test fails, with 1 when no test fails, and with 2 when no test ran.
 */
import { readFile } from 'node:fs/promises';
import { relative } from 'node:path';

interface VitestAssertion {
  readonly ancestorTitles: readonly string[];
  readonly title: string;
  readonly status: string;
}

export interface VitestFileResult {
  readonly name: string;
  readonly status: string;
  readonly message: string;
  readonly assertionResults: readonly VitestAssertion[];
}

interface VitestReport {
  readonly testResults: readonly VitestFileResult[];
}

interface BreakVerdict {
  readonly lines: readonly string[];
  readonly exitCode: 0 | 1 | 2;
}

/** A file that does not load counts as a failure, because the break can stop the import. */
export function breakVerdict(report: VitestReport, root: string): BreakVerdict {
  const files = report.testResults;
  const tests = files.reduce((sum, file) => sum + file.assertionResults.length, 0);
  const lines: string[] = [];
  for (const file of files) {
    const path = relative(root, file.name);
    const failed = file.assertionResults.filter((test) => test.status === 'failed');
    for (const test of failed) {
      lines.push([path, ...test.ancestorTitles, test.title].join(' > '));
    }
    if (file.status === 'failed' && failed.length === 0) {
      const cause = file.message.split('\n')[0] ?? '';
      lines.push(`${path}: the file fails before its tests: ${cause}`);
    }
  }

  if (lines.length > 0) {
    return { lines: [`Tests that fail (${lines.length}):`, ...lines], exitCode: 0 };
  }
  if (tests === 0) {
    return { lines: ['No test ran. Check the paths of the test files.'], exitCode: 2 };
  }
  return { lines: [`No test fails (${tests} tests in ${files.length} files).`], exitCode: 1 };
}

async function main(): Promise<void> {
  const [file, root = process.cwd()] = process.argv.slice(2);
  if (!file) {
    console.error('Usage: node tools/measure/src/break-test.ts <report.json> [<root>]');
    process.exitCode = 2;
    return;
  }

  // SAFETY: Vitest writes this file with its JSON reporter, which has the fields of VitestReport.
  const report = JSON.parse(await readFile(file, 'utf8')) as VitestReport;
  const verdict = breakVerdict(report, root);
  console.log(verdict.lines.join('\n'));
  process.exitCode = verdict.exitCode;
}

if (import.meta.main) {
  await main();
}
