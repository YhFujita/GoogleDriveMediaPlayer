import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FOLDER_MIME_TYPE,
  classifyMediaFile,
  extractFolderId,
  fetchFolderContents,
  fetchRecursiveMedia,
  inferMimeType,
  pickCoverFileId,
} from './driveApi';

describe('driveApi ユーティリティ', () => {
  it('Google ドライブの各種フォルダ URL・ID を正しく抽出できる', () => {
    expect(
      extractFolderId('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQr?usp=sharing')
    ).toBe('1AbCdEfGhIjKlMnOpQr');
    expect(
      extractFolderId('https://drive.google.com/drive/u/0/folders/1XyZ9876543210_abc')
    ).toBe('1XyZ9876543210_abc');
    expect(extractFolderId('https://drive.google.com/open?id=1OpenParamFolderId99')).toBe(
      '1OpenParamFolderId99'
    );
    expect(extractFolderId('1RawFolderId123456')).toBe('1RawFolderId123456');
    expect(extractFolderId('root')).toBe('root');
    expect(extractFolderId('')).toBeNull();
    expect(extractFolderId('https://example.com/not-drive')).toBeNull();
  });

  it('音楽・動画ファイルを正しく分類し、非対象ファイルを除外できる', () => {
    expect(classifyMediaFile('01_intro.mp3', 'audio/mpeg')).toBe('audio');
    expect(classifyMediaFile('master.wav', 'application/octet-stream')).toBe('audio');
    expect(classifyMediaFile('lossless.flac', '')).toBe('audio');
    expect(classifyMediaFile('live.mp4', 'video/mp4')).toBe('video');
    expect(classifyMediaFile('clip.mov', 'application/octet-stream')).toBe('video');
    expect(classifyMediaFile('notes.pdf', 'application/pdf')).toBeNull();
    expect(classifyMediaFile('cover.jpg', 'image/jpeg')).toBeNull();
  });

  it('octet-stream 時に拡張子から MIME タイプを補完できる', () => {
    expect(inferMimeType('track.wav', 'application/octet-stream')).toBe('audio/wav');
    expect(inferMimeType('movie.mp4', 'application/octet-stream')).toBe('video/mp4');
    expect(inferMimeType('song.mp3', 'audio/mpeg')).toBe('audio/mpeg');
  });

  it('フォルダ内の画像から cover/folder 画像を優先選択できる', () => {
    const files = [
      { id: 'img1', name: 'photo.jpg', mimeType: 'image/jpeg' },
      { id: 'img2', name: 'Cover.png', mimeType: 'image/png' },
      { id: 'aud1', name: '01.mp3', mimeType: 'audio/mpeg' },
    ];
    expect(pickCoverFileId(files)).toBe('img2');
    expect(pickCoverFileId([{ id: 'img1', name: 'photo.jpg', mimeType: 'image/jpeg' }])).toBe(
      'img1'
    );
    expect(pickCoverFileId([{ id: 'aud1', name: '01.mp3', mimeType: 'audio/mpeg' }])).toBeUndefined();
  });
});

describe('driveApi API 通信・再帰スキャン', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ページネーション付きでフォルダ直下のサブフォルダとメディアを取得できる', async () => {
    const fetchMock = vi
      .fn()
      // 1回目: フォルダメタデータ
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'root-music', name: 'My Music' }),
      })
      // 2回目: ファイル一覧（1ページ目）
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          nextPageToken: 'page2',
          files: [
            { id: 'sub-1', name: 'Album A', mimeType: FOLDER_MIME_TYPE },
            { id: 'f-1', name: '01 Track.mp3', mimeType: 'audio/mpeg', size: '5242880' },
            { id: 'cov-1', name: 'cover.jpg', mimeType: 'image/jpeg' },
          ],
        }),
      })
      // 3回目: ファイル一覧（2ページ目）
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          files: [
            {
              id: 'f-2',
              name: 'MV.mp4',
              mimeType: 'video/mp4',
              size: '20971520',
              videoMediaMetadata: { durationMillis: '185000' },
            },
            { id: 'doc-1', name: 'readme.txt', mimeType: 'text/plain' },
          ],
        }),
      });

    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchFolderContents('mock-token', 'root-music');
    expect(result.folder.name).toBe('My Music');
    expect(result.coverFileId).toBe('cov-1');
    expect(result.subfolders).toHaveLength(1);
    expect(result.subfolders[0].name).toBe('Album A');
    expect(result.mediaItems).toHaveLength(2);
    expect(result.mediaItems[0]).toMatchObject({
      id: 'f-1',
      title: '01 Track',
      kind: 'audio',
      coverFileId: 'cov-1',
    });
    expect(result.mediaItems[1]).toMatchObject({
      id: 'f-2',
      kind: 'video',
      durationMillis: 185000,
    });
  });

  it('サブフォルダを再帰スキャンして配下の全曲を収集できる', async () => {
    const fetchMock = vi
      .fn()
      // ルート直下
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          files: [
            { id: 'alb-1', name: 'Album 1', mimeType: FOLDER_MIME_TYPE },
            { id: 't-0', name: 'intro.wav', mimeType: 'audio/wav', size: '1000' },
          ],
        }),
      })
      // Album 1 直下
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          files: [
            { id: 't-1', name: 'song1.mp3', mimeType: 'audio/mpeg', size: '2000' },
            { id: 't-2', name: 'song2.mp3', mimeType: 'audio/mpeg', size: '3000' },
          ],
        }),
      });

    vi.stubGlobal('fetch', fetchMock);

    const progressCalls: Array<[number, number]> = [];
    const items = await fetchRecursiveMedia('mock-token', 'root-id', 'Music', {
      onProgress: (folders, tracks) => progressCalls.push([folders, tracks]),
    });

    expect(items.map((i) => i.id)).toEqual(['t-0', 't-1', 't-2']);
    expect(items[1].folderName).toBe('Album 1');
    expect(progressCalls).toEqual([
      [1, 1],
      [2, 3],
    ]);
  });
});
