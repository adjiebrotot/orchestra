/**
 * The Vitest reporter of `pnpm test:paused --base` (`tools/measure/src/test-paused.ts`). The JSON
 * reporter of Vitest gives no unhandled error, such as an unhandled rejection or a crash of a
 * worker, so this reporter writes the file of `--outputFile` with the title path of each failed
 * test, the errors of each test file and suite outside its tests, such as an `afterAll` hook that
 * throws, the unhandled errors, and the reason of the end of the run.
 */
import { writeFileSync } from 'node:fs';
import { relative } from 'node:path';

import type {
  Reporter,
  TestCase,
  TestModule,
  TestRunEndReason,
  TestSuite,
  Vitest,
} from 'vitest/node';

type UnhandledError = Parameters<NonNullable<Reporter['onTestRunEnd']>>[1][number];

export interface PausedReport {
  readonly reason: string;
  readonly failed: readonly (readonly string[])[];
  readonly errors: readonly (readonly string[])[];
  readonly unhandled: readonly string[];
}

export function messageLine(message: string, root: string): string {
  return (message.split('\n')[0] ?? '').replaceAll(root, '<root>').trim();
}

function titlePath(test: TestCase | TestSuite, root: string): string[] {
  const names = [test.name];
  let parent = test.parent;
  while (parent.type === 'suite') {
    names.unshift(parent.name);
    parent = parent.parent;
  }
  return [relative(root, test.module.moduleId), ...names];
}

function moduleErrors(module: TestModule, root: string): string[][] {
  const file = relative(root, module.moduleId);
  const errors = module
    .errors()
    .map((error) => [file, '(error of the file)', messageLine(error.message, root)]);
  for (const suite of module.children.allSuites()) {
    const path = titlePath(suite, root);
    for (const error of suite.errors()) {
      errors.push(path.concat('(error of the suite)', messageLine(error.message, root)));
    }
  }
  return errors;
}

function pausedReport(
  modules: readonly TestModule[],
  unhandled: readonly UnhandledError[],
  reason: TestRunEndReason,
  root: string,
): PausedReport {
  return {
    reason,
    failed: modules.flatMap((module) =>
      [...module.children.allTests('failed')].map((test) => titlePath(test, root)),
    ),
    errors: modules.flatMap((module) => moduleErrors(module, root)),
    unhandled: unhandled.map(
      (error) => `${error.name ?? 'Error'}: ${messageLine(error.message ?? '', root)}`,
    ),
  };
}

export default class PausedReporter implements Reporter {
  #vitest: Vitest | null = null;

  onInit(vitest: Vitest): void {
    this.#vitest = vitest;
  }

  onTestRunEnd(
    modules: readonly TestModule[],
    unhandled: readonly UnhandledError[],
    reason: TestRunEndReason,
  ): void {
    const config = this.#vitest?.config;
    const file = config?.outputFile;
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- the config of Vitest is an I/O boundary.
    if (!config || typeof file !== 'string') {
      throw new Error('The paused reporter needs --outputFile=<file>.');
    }
    writeFileSync(file, JSON.stringify(pausedReport(modules, unhandled, reason, config.root)));
  }
}
