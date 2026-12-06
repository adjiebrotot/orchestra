import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { defineRule } from '@oxlint/plugins';
import type { ESTree } from '@oxlint/plugins';

/** The package root of each folder that a lint run saw: the nearest folder with a package.json. */
const roots = new Map<string, string>();

/**
 * Gives the root of the package that holds a folder: the folder itself or its nearest parent with
 * a `package.json`. The result is the top folder when no folder has a `package.json`.
 *
 * @param folder An absolute folder.
 * @returns The absolute root folder of the package.
 */
export function packageRoot(folder: string): string {
  const known = roots.get(folder);
  if (known !== undefined) {
    return known;
  }

  const parent = dirname(folder);
  const root =
    parent === folder || existsSync(join(folder, 'package.json')) ? folder : packageRoot(parent);
  roots.set(folder, root);
  return root;
}

/** A path of a script module: a TypeScript or JavaScript file. */
const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx)$/u;

/**
 * Gives the root of the package of the target of a relative import, if it differs from the root
 * of the package of the importer. Only a script module counts: an import of a content file, such
 * as a sound of `assets/` with `?url`, can go across a root.
 *
 * @param file The absolute path of the importer.
 * @param specifier The text of the import, such as `../core/src/score/score.ts`.
 * @returns The root of the package of the target, or `null` for an import that is not relative,
 *   that stays in its package, or that is no script module.
 */
export function crossedRoot(file: string, specifier: string): string | null {
  const path = specifier.split('?')[0] ?? specifier;
  if ((!path.startsWith('./') && !path.startsWith('../')) || !SCRIPT.test(path)) {
    return null;
  }

  const target = resolve(dirname(file), path);
  const own = packageRoot(dirname(file));
  const other = packageRoot(dirname(target));
  return own === other ? null : other;
}

/**
 * Refuses a relative import that crosses the root of a package of the workspace (design 10.12).
 * Import a file of another package by the package name and the file name, such as
 * `@pawchestra/core/score/score.ts`.
 */
export const noRelativeImportAcrossPackagesRule = defineRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'Refuse a relative import that crosses the root of a package.',
    },
    messages: {
      crossed:
        'This relative import goes into the package at {{root}}. Import the file by the package name, such as @pawchestra/core/score/score.ts.',
    },
  },
  createOnce(context) {
    /**
     * Reports the source of an import when it crosses the root of a package.
     *
     * @param source The source node of the import.
     */
    function check(source: ESTree.Expression | null): void {
      if (source?.type !== 'Literal') {
        return;
      }

      // A literal that is not a string gives a text that does not start with `./` or `../`.
      const root = crossedRoot(context.filename, String(source.value));
      if (root !== null) {
        context.report({ node: source, messageId: 'crossed', data: { root } });
      }
    }

    return {
      ImportDeclaration(node) {
        check(node.source);
      },
      ExportNamedDeclaration(node) {
        check(node.source);
      },
      ExportAllDeclaration(node) {
        check(node.source);
      },
      ImportExpression(node) {
        check(node.source);
      },
    };
  },
});
