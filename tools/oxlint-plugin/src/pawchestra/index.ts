import { eslintCompatPlugin } from '@oxlint/plugins';

import { noRelativeImportAcrossPackagesRule } from './no-relative-import-across-packages.ts';

/** The Oxlint rules of this repository (design 10.12). */
const pawchestraPlugin = eslintCompatPlugin({
  meta: { name: 'pawchestra' },
  rules: {
    'no-relative-import-across-packages': noRelativeImportAcrossPackagesRule,
  },
});

export default pawchestraPlugin;
