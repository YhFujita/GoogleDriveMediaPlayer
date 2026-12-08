import type { MediaFilter, MediaItem, RepeatMode, SortKey, SortOrder } from '../types/media';

const naturalCollator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });

/** フィルタ・検索・並び替えを適用したメディア配列を返す */
export function filterAndSortMedia(
  items: MediaItem[],
  filter: MediaFilter,
  query: string,
  sortKey: SortKey,
  sortOrder: SortOrder
): MediaItem[] {
  const normalizedQuery = query.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (filter !== 'all' && item.kind !== filter) return false;
    if (normalizedQuery) {
      const hay = `${item.title} ${item.name} ${item.folderName}`.toLowerCase();
      if (!hay.includes(normalizedQuery)) return false;
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    let diff = 0;
    if (sortKey === 'name') {
      diff = naturalCollator.compare(a.name, b.name);
    } else if (sortKey === 'size') {
      diff = a.size - b.size;
    } else if (sortKey === 'modifiedTime') {
      const ta = a.modifiedTime ? Date.parse(a.modifiedTime) : 0;
      const tb = b.modifiedTime ? Date.parse(b.modifiedTime) : 0;
      diff = ta - tb;
    }
    return sortOrder === 'asc' ? diff : -diff;
  });

  return sorted;
}

/** 再生順インデックス配列を生成する（シャッフル時は startIndex を先頭に固定） */
export function buildPlaybackOrder(
  length: number,
  startIndex: number,
  shuffle: boolean,
  randomFn: () => number = Math.random
): number[] {
  if (length <= 0) return [];
  const safeStart = Math.max(0, Math.min(length - 1, startIndex));

  if (!shuffle) {
    return Array.from({ length }, (_, i) => i);
  }

  const rest: number[] = [];
  for (let i = 0; i < length; i += 1) {
    if (i !== safeStart) rest.push(i);
  }

  // Fisher-Yates シャッフル
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(randomFn() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }

  return [safeStart, ...rest];
}

/** 次の再生順序位置を返す（終端で停止する場合は null） */
export function getNextOrderPosition(
  currentPos: number,
  orderLength: number,
  repeatMode: RepeatMode,
  isManualSkip: boolean
): number | null {
  if (orderLength <= 0) return null;
  if (!isManualSkip && repeatMode === 'one') {
    return currentPos;
  }
  if (currentPos + 1 < orderLength) {
    return currentPos + 1;
  }
  if (repeatMode === 'all' || (isManualSkip && repeatMode === 'one')) {
    return 0;
  }
  return null;
}

/** 前の再生順序位置を返す */
export function getPrevOrderPosition(
  currentPos: number,
  orderLength: number,
  repeatMode: RepeatMode
): number | null {
  if (orderLength <= 0) return null;
  if (currentPos > 0) {
    return currentPos - 1;
  }
  if (repeatMode === 'all') {
    return orderLength - 1;
  }
  return 0;
}

/** リピートモードを循環切替する */
export function cycleRepeatMode(mode: RepeatMode): RepeatMode {
  if (mode === 'off') return 'all';
  if (mode === 'all') return 'one';
  return 'off';
}
