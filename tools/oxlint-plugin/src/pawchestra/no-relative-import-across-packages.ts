import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { defineRule } from '@oxlint/plugins';
import type { ESTree } from '@oxlint/plugins';

const roots = new Map<string, string>();

/** The result is the top folder when no folder has a `package.json`. */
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

const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx)$/u;

/**
 * Only a script module counts: an import of a content file, such as a sound of `assets/` with
 * `?url`, can go across a root. The result is `null` for an import that is not relative, that
 * stays in its package, or that is no script module.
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
    function check(source: ESTree.Expression | null): void {
      if (source?.type !== 'Literal') {
        return;
      }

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
