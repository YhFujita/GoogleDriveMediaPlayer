import { describe, expect, it } from 'vitest';
import { clearTokenFromDb, loadTokenFromDb, saveTokenToDb } from './tokenStore';
import { buildProxyMediaUrl } from './swBridge';

describe('tokenStore (IndexedDB 永続化)', () => {
  it('アクセストークンの保存・取得・削除ができる', async () => {
    await clearTokenFromDb();
    expect(await loadTokenFromDb()).toBeNull();

    const token = { accessToken: 'ya29.test-token', expiresAt: Date.now() + 3600_000 };
    await saveTokenToDb(token);

    const loaded = await loadTokenFromDb();
    expect(loaded).toEqual(token);

    await clearTokenFromDb();
    expect(await loadTokenFromDb()).toBeNull();
  });
});

describe('swBridge プロキシ URL 生成', () => {
  it('fileId と MIME タイプ付きの透過プロキシ URL を生成できる', () => {
    const url = buildProxyMediaUrl('file_123', 'audio/wav');
    expect(url).toContain('drive-media/file_123');
    expect(url).toContain('mime=audio%2Fwav');
  });
});
