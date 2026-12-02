export type WatchedTitleResolution =
  | { status: 'resolved'; tagId: string }
  | {
      status: 'unregistered' | 'inactive' | 'ambiguous' | 'unconfirmed';
      title: string;
    };

export interface WatchedTitleDictionary {
  tags: readonly { tagId: string; canonicalName: string; active: boolean }[];
  aliases: readonly { normalizedAlias: string; tagId: string }[];
}

// Only use a name already confirmed from public evidence. No fuzzy matching or creation.
export function resolveWatchedTitle(
  title: string,
  dictionary: WatchedTitleDictionary,
  normalize: (value: string) => string,
): WatchedTitleResolution {
  const key = normalize(title);
  if (!key) return { status: 'unconfirmed', title };
  const ids = new Set(
    dictionary.aliases
      .filter((entry) => entry.normalizedAlias === key)
      .map((entry) => entry.tagId),
  );
  const matches = dictionary.tags.filter(
    (tag) => normalize(tag.canonicalName) === key || ids.has(tag.tagId),
  );
  const active = matches.filter((tag) => tag.active);
  if (active.length > 1) return { status: 'ambiguous', title };
  if (active.length === 1)
    return { status: 'resolved', tagId: active[0]!.tagId };
  return { status: matches.length ? 'inactive' : 'unregistered', title };
}
