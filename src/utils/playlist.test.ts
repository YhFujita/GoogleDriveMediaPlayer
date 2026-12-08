import { describe, expect, it } from 'vitest';
import type { MediaItem } from '../types/media';
import {
  buildPlaybackOrder,
  cycleRepeatMode,
  filterAndSortMedia,
  getNextOrderPosition,
  getPrevOrderPosition,
} from './playlist';
import { formatFileSize, formatTime } from './format';

const sampleItems: MediaItem[] = [
  {
    id: '10',
    name: 'Track 10.mp3',
    title: 'Track 10',
    mimeType: 'audio/mpeg',
    kind: 'audio',
    size: 5000,
    modifiedTime: '2026-01-10T00:00:00Z',
    folderId: 'f1',
    folderName: 'Album',
  },
  {
    id: '2',
    name: 'Track 2.wav',
    title: 'Track 2',
    mimeType: 'audio/wav',
    kind: 'audio',
    size: 20000,
    modifiedTime: '2026-01-02T00:00:00Z',
    folderId: 'f1',
    folderName: 'Album',
  },
  {
    id: 'v1',
    name: 'Live Clip.mp4',
    title: 'Live Clip',
    mimeType: 'video/mp4',
    kind: 'video',
    size: 90000,
    modifiedTime: '2026-01-15T00:00:00Z',
    folderId: 'f1',
    folderName: 'Album',
  },
];

describe('playlist ユーティリティ', () => {
  it('自然順ソート・種別フィルタ・キーワード検索が正しく機能する', () => {
    const natural = filterAndSortMedia(sampleItems, 'audio', '', 'name', 'asc');
    expect(natural.map((i) => i.id)).toEqual(['2', '10']);

    const videos = filterAndSortMedia(sampleItems, 'video', '', 'name', 'asc');
    expect(videos.map((i) => i.id)).toEqual(['v1']);

    const searched = filterAndSortMedia(sampleItems, 'all', 'live', 'name', 'asc');
    expect(searched.map((i) => i.id)).toEqual(['v1']);

    const bySizeDesc = filterAndSortMedia(sampleItems, 'all', '', 'size', 'desc');
    expect(bySizeDesc.map((i) => i.id)).toEqual(['v1', '2', '10']);
  });

  it('シャッフル再生時は開始曲を先頭に固定し全要素を網羅する', () => {
    const order = buildPlaybackOrder(5, 2, true, () => 0.3);
    expect(order[0]).toBe(2);
    expect([...order].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);

    expect(buildPlaybackOrder(4, 1, false)).toEqual([0, 1, 2, 3]);
  });

  it('リピートモードに応じて次の曲・前の曲インデックスを正しく計算する', () => {
    expect(getNextOrderPosition(2, 3, 'off', false)).toBeNull();
    expect(getNextOrderPosition(2, 3, 'all', false)).toBe(0);
    expect(getNextOrderPosition(1, 3, 'one', false)).toBe(1);
    expect(getNextOrderPosition(1, 3, 'one', true)).toBe(2);

    expect(getPrevOrderPosition(0, 3, 'all')).toBe(2);
    expect(getPrevOrderPosition(0, 3, 'off')).toBe(0);
    expect(getPrevOrderPosition(2, 3, 'off')).toBe(1);

    expect(cycleRepeatMode('off')).toBe('all');
    expect(cycleRepeatMode('all')).toBe('one');
    expect(cycleRepeatMode('one')).toBe('off');
  });
});

describe('format ユーティリティ', () => {
  it('時間とファイルサイズを読みやすく整形する', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(65)).toBe('1:05');
    expect(formatTime(3661)).toBe('1:01:01');
    expect(formatFileSize(0)).toBe('-');
    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(12 * 1024 * 1024)).toBe('12 MB');
  });
});
