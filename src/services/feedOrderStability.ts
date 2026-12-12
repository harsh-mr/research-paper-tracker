/**
 * Preserves the exact visual order of items already shown to the reader when
 * lazy-loaded archive pages or background deck hydrations append new items.
 *
 * - Previously committed IDs stay in their original relative order (using the
 *   fresh object from `nextItems` so newly attached `.deck` data updates in place).
 * - Newly added items matching `isPinnedTop` (e.g. a paper just imported by the user)
 *   prepend to the top.
 * - All other newly added items (from infinite scroll / archive pagination) strictly
 *   append at the bottom in their ranked order from `nextItems`, preventing scroll
 *   jumps in Feed or card snaps in Briefs.
 */
export function stabilizeAppendOrder<T>(
  committedIds: readonly string[],
  nextItems: readonly T[],
  getId: (item: T) => string,
  isPinnedTop?: (item: T) => boolean,
): { items: T[]; ids: string[] } {
  if (committedIds.length === 0 || nextItems.length === 0) {
    const items = [...nextItems];
    return { items, ids: items.map(getId) };
  }

  const nextById = new Map<string, T>();
  for (const item of nextItems) {
    const id = getId(item);
    if (id && !nextById.has(id)) {
      nextById.set(id, item);
    }
  }

  const preserved: T[] = [];
  const seen = new Set<string>();
  for (const id of committedIds) {
    if (seen.has(id)) continue;
    const fresh = nextById.get(id);
    if (!fresh) continue;
    seen.add(id);
    preserved.push(fresh);
  }

  const pinnedNew: T[] = [];
  const appendedNew: T[] = [];
  for (const item of nextItems) {
    const id = getId(item);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (isPinnedTop?.(item)) {
      pinnedNew.push(item);
    } else {
      appendedNew.push(item);
    }
  }

  const items = [...pinnedNew, ...preserved, ...appendedNew];
  return { items, ids: items.map(getId) };
}
