import { readFileSync } from 'node:fs';
import path from 'node:path';

import { tagAliasesSchema, tagTaxonomySchema } from '../src/domain/content.ts';
import { normalizeTagAlias } from '../src/domain/search.ts';
import { resolveWatchedTitle } from '../src/domain/watched-title-preflight.ts';

const root = path.resolve(import.meta.dirname, '..');
const taxonomy = tagTaxonomySchema.parse(
  JSON.parse(
    readFileSync(
      path.join(root, 'content/taxonomy/tag-taxonomy.json'),
      'utf8',
    ),
  ),
);
const aliases = tagAliasesSchema.parse(
  JSON.parse(
    readFileSync(
      path.join(root, 'content/taxonomy/tag-aliases.json'),
      'utf8',
    ),
  ),
);
if (taxonomy.aliasVersion !== aliases.aliasVersion) {
  throw new Error('辞書の版が不一致です');
}
const axis = taxonomy.categories
  .find((category) => category.categoryId === 'works')
  ?.subcategories.find(
    (subcategory) => subcategory.subcategoryId === 'watchedTitle',
  );
if (
  !axis ||
  axis.valueKind !== 'entity-reference' ||
  axis.entityType !== 'work' ||
  axis.videoRelation !== 'watches'
) {
  throw new Error('同時視聴作品の定義が不正です');
}
const [videoId, ...titles] = process.argv.slice(2);
if (
  !videoId ||
  !/^[A-Za-z0-9_-]{11}$/u.test(videoId) ||
  titles.length === 0
) {
  throw new Error(
    'Usage: check-watched-title.ts VIDEO_ID CONFIRMED_TITLE [CONFIRMED_TITLE...]',
  );
}
const resolutions = titles.map((title) =>
  resolveWatchedTitle(
    title,
    { tags: axis.tags, aliases: aliases.aliases },
    normalizeTagAlias,
  ),
);
console.log(
  JSON.stringify({
    videoId,
    taxonomyVersion: taxonomy.taxonomyVersion,
    aliasVersion: aliases.aliasVersion,
    resolutions,
  }),
);
// Exit 2 is a recoverable dictionary/evidence dependency; never interpret it as publishable.
if (resolutions.some((result) => result.status !== 'resolved')) {
  process.exitCode = 2;
}
