/**
 * The parts that `pnpm body-probe` and `pnpm camera-probe` share: the JSON of `--out`, the probe of
 * a commit, and the compare modes `--base <ref>` and `--compare <base.json> <new.json>`.
 * `camera-probe.ts` copies this file into the tree of each commit that it probes, so this file
 * imports only exports that old commits have.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  checkFormat,
  formatVersion,
  runChild,
  toolPath,
  withProbeTree,
} from '@pawchestra/site/ref-tree.ts';

export interface ProbeComparison {
  readonly counts: readonly string[];
  readonly differences: readonly string[];
}

interface ProbeFile<P> {
  readonly probe: P;
  readonly version: number;
}

/** The JSON of the same code is the same, byte for byte. */
export function probeJson<P extends object>(version: number, probe: P): string {
  return `${JSON.stringify({ version, ...probe }, null, 1)}\n`;
}

async function readProbe<P>(file: string): Promise<ProbeFile<P>> {
  const text = await readFile(file, 'utf8');
  // SAFETY: the file is the output of the probe tool of the caller, which writes a P as JSON.
  return { probe: JSON.parse(text) as P, version: formatVersion(text) };
}

interface CommitProbe {
  readonly script: string;
  readonly args: readonly string[];
  readonly format: number;
  readonly parent: string;
  readonly prefix: string;
  readonly scripts: readonly string[];
}

/**
 * The script runs in a child process, so that the caller can probe the working tree at the same
 * time.
 */
export function probeCommit<P>(ref: string, probe: CommitProbe): Promise<P> {
  return withProbeTree(
    ref,
    async (dir) => {
      const out = join(dir, 'probe.json');
      await runChild(
        process.execPath,
        [toolPath(dir, probe.script), '--out', out, ...probe.args],
        dir,
      );
      const { probe: result, version } = await readProbe<P>(out);
      checkFormat(probe.script, ref, version, probe.format);
      return result;
    },
    { parent: probe.parent, prefix: probe.prefix, scripts: probe.scripts },
  );
}

function printComparison(title: string | null, comparison: ProbeComparison): never {
  const lines = [...comparison.counts, ...comparison.differences];
  console.log((title ? [title, ...lines] : lines).join('\n'));
  process.exit(comparison.differences.length > 0 ? 1 : 0);
}

interface CompareTool<P> {
  readonly name: string;
  readonly probeRef: (ref: string) => Promise<P>;
  readonly runProbe: () => Promise<P>;
  readonly compare: (base: P, next: P) => ProbeComparison;
}

/**
 * `--base <ref>` probes the commit and the working tree at the same time. `--compare <base.json>
 * <new.json>` compares two files of `--out`. With neither option, it returns.
 */
export async function runCompareModes<P>(
  args: readonly string[],
  tool: CompareTool<P>,
): Promise<void> {
  const baseAt = args.indexOf('--base');
  if (baseAt >= 0) {
    const ref = args[baseAt + 1];
    if (!ref || ref.startsWith('--')) {
      throw new Error(`Usage: pnpm ${tool.name} --base <ref>`);
    }
    const [base, next] = await Promise.allSettled([tool.probeRef(ref), tool.runProbe()]);
    if (base.status === 'rejected') {
      throw base.reason;
    }
    if (next.status === 'rejected') {
      throw next.reason;
    }
    printComparison(`base ${ref}, new: the working tree`, tool.compare(base.value, next.value));
  }

  const compare = args.indexOf('--compare');
  if (compare >= 0) {
    const [baseFile, nextFile] = [args[compare + 1], args[compare + 2]];
    if (!baseFile || !nextFile) {
      throw new Error(`Usage: pnpm ${tool.name} --compare <base.json> <new.json>`);
    }
    const [base, next] = [await readProbe<P>(baseFile), await readProbe<P>(nextFile)];
    if (base.version !== next.version) {
      throw new Error(
        `The probe file ${baseFile} has the format version ${base.version}, and ${nextFile} has the format version ${next.version}. A compare of two formats gives false differences.`,
      );
    }
    printComparison(null, tool.compare(base.probe, next.probe));
  }
}
