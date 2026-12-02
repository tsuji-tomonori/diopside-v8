import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { readCanonicalVideos } from '../scripts/canonical-store.ts';
import {
  channelPersonMappingsSchema,
  collaborationProfilesSchema,
  gameCatalogSchema,
  songPerformanceCatalogSchema,
  tagAliasesSchema,
  tagTaxonomySchema,
} from '../src/domain/content.ts';
import { buildEntityProjection } from '../src/domain/entities.ts';
import { applySearch, normalizeTagAlias } from '../src/domain/search.ts';
import { resolveWatchedTitle } from '../src/domain/watched-title-preflight.ts';

const read = (name: string): unknown =>
  JSON.parse(
    readFileSync(path.join(process.cwd(), 'content', name), 'utf8'),
  );
const taxonomy = tagTaxonomySchema.parse(read('taxonomy/tag-taxonomy.json'));
const aliases = tagAliasesSchema.parse(read('taxonomy/tag-aliases.json'));
const axis = taxonomy.categories
  .find((category) => category.categoryId === 'works')!
  .subcategories.find(
    (subcategory) => subcategory.subcategoryId === 'watchedTitle',
  )!;
const dayz = axis.tags.find((tag) => tag.canonicalName === 'DayZ')!;
const dictionary = { tags: axis.tags, aliases: aliases.aliases };
const resolve = (title: string) =>
  resolveWatchedTitle(title, dictionary, normalizeTagAlias);

describe('同時視聴作品の事前検知', () => {
  it('DayZの表記揺れを同じ有効タグに解決する', () => {
    expect(dayz.active).toBe(true);
    for (const name of ['DayZ', 'dayz', 'ＤａｙＺ']) {
      expect(resolve(name)).toEqual({
        status: 'resolved',
        tagId: dayz.tagId,
      });
    }
  });

  it('未登録・未確認・旧タグは公開可能と判定しない', () => {
    expect(resolve('架空の未登録作品ABC987').status).toBe('unregistered');
    expect(resolve('  ').status).toBe('unconfirmed');
    expect(resolve('#フルトイ').status).toBe('inactive');
  });

  it('同名の別分類の別名を転用しない', () => {
    expect(
      resolveWatchedTitle(
        'OnlyGame',
        {
          tags: axis.tags,
          aliases: [
            {
              normalizedAlias: 'onlygame',
              tagId: 'tag-works-gameTitle-000000000000',
            },
          ],
        },
        normalizeTagAlias,
      ).status,
    ).toBe('unregistered');
  });

  it('正規化後の衝突は曖昧として返す', () => {
    const tags = [
      ...axis.tags,
      {
        ...dayz,
        tagId: 'tag-works-watchedTitle-000000000000',
        canonicalName: 'dayz',
      },
    ];
    expect(
      resolveWatchedTitle(
        'DayZ',
        { tags, aliases: [] },
        normalizeTagAlias,
      ).status,
    ).toBe('ambiguous');
  });

  it('辞書追加後の再照合で解消する', () => {
    expect(
      resolveWatchedTitle(
        'DayZ',
        {
          tags: axis.tags.filter((tag) => tag.tagId !== dayz.tagId),
          aliases: [],
        },
        normalizeTagAlias,
      ).status,
    ).toBe('unregistered');
    expect(resolve('DayZ').status).toBe('resolved');
  });
});

describe('DayZの作品参照と検索', () => {
  it('watchesのみを投影し双方向参照とタグ検索を維持する', () => {
    const videos = readCanonicalVideos(process.cwd());
    const template = videos.find((video) => video.tagAssignments.length > 0)!;
    // Synthetic projection fixture only; never written to canonical content.
    const target = {
      ...template,
      videoId: 'rw-qe1QF1RE',
      tagAssignments: [
        { ...template.tagAssignments[0]!, tagId: dayz.tagId },
      ],
    };
    const projection = buildEntityProjection({
      releaseId: 'release-0000000000000000',
      updatedAt: '2026-12-02T00:00:00Z',
      taxonomy,
      gameCatalog: gameCatalogSchema.parse(read('works/game-catalog.json')),
      songPerformances: songPerformanceCatalogSchema.parse(
        read('songs/song-performances.json'),
      ),
      collaborationProfiles: collaborationProfilesSchema.parse(
        read('people/collaboration-profiles.json'),
      ),
      channelPersonMappings: channelPersonMappingsSchema.parse(
        read('people/channel-person-mappings.json'),
      ),
      videos: [...videos.filter((video) => video.videoId !== target.videoId), target],
      normalizeReading: normalizeTagAlias,
    });
    const entityId = projection.entityIdByLegacyTagId.get(dayz.tagId)!;
    const entity = projection.index.entities.find(
      (item) => item.entityId === entityId,
    )!;
    expect(entity.entityType).toBe('work');
    expect(entity.canonicalName).toBe('DayZ');
    expect(entity.videoRelations).toEqual([
      { role: 'watches', videoIds: [target.videoId] },
    ]);
    expect(projection.entityRefsByVideoId.get(target.videoId)).toContainEqual({
      entityId,
      roles: ['watches'],
    });
    const searchVideos = [
      {
        videoId: target.videoId,
        normalizedTitle: 'にじonelife 同時視聴',
        normalizedReading: 'にじonelife 同時視聴',
        publishedAt: target.publishedAt,
        durationSeconds: 3600,
        tagIds: [dayz.tagId],
        entityIds: [entityId],
      },
      {
        videoId: 'abcdefghijk',
        normalizedTitle: 'dayz',
        normalizedReading: 'dayz',
        publishedAt: target.publishedAt,
        durationSeconds: 3600,
        tagIds: [],
        entityIds: [],
      },
    ];
    expect(
      applySearch(searchVideos, {
        query: '',
        tagIds: [dayz.tagId],
      }).map((video) => video.videoId),
    ).toEqual([target.videoId]);
    expect(
      applySearch(searchVideos, {
        query: '',
        tagIds: [],
        excludedTagIds: [dayz.tagId],
      }).map((video) => video.videoId),
    ).toEqual(['abcdefghijk']);
  });
});
