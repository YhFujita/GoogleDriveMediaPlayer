import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';
import { clearTokenFromDb, saveTokenToDb } from './services/tokenStore';
import { FOLDER_MIME_TYPE } from './services/driveApi';

describe('App 統合テスト', () => {
  beforeEach(async () => {
    localStorage.clear();
    await clearTokenFromDb();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('未ログイン時はウェルカム画面が表示され、設定モーダルからクライアント ID を保存できる', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByRole('heading', { name: 'Drive Media Player' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /OAuth 設定・セットアップ手順を見る/i }));
    const input = screen.getByLabelText(/Google OAuth 2.0 クライアント ID/i);
    await user.type(input, '123456-test.apps.googleusercontent.com');
    await user.click(screen.getByRole('button', { name: '保存する' }));

    expect(
      screen.getByRole('button', { name: /Google アカウントでログイン/i })
    ).toBeInTheDocument();
  });

  it('有効なトークンがある場合、フォルダ一覧・サブフォルダ・音楽/動画フィルタ・再生が動作する', async () => {
    const user = userEvent.setup();
    await saveTokenToDb({
      accessToken: 'valid-mock-token',
      expiresAt: Date.now() + 3600_000,
    });

    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/about')) {
        return {
          ok: true,
          json: async () => ({
            user: { displayName: 'Test User', emailAddress: 'test@example.com' },
          }),
        };
      }
      if (url.includes('/files/root?')) {
        return {
          ok: true,
          json: async () => ({ id: 'root', name: 'マイドライブ' }),
        };
      }
      if (url.includes('/files?')) {
        return {
          ok: true,
          json: async () => ({
            files: [
              { id: 'alb-jazz', name: 'Jazz Collection', mimeType: FOLDER_MIME_TYPE },
              { id: 'm1', name: '01 Morning.mp3', mimeType: 'audio/mpeg', size: '4194304' },
              { id: 'v1', name: '02 Concert.mp4', mimeType: 'video/mp4', size: '25165824' },
            ],
          }),
        };
      }
      if (url.includes('alt=media')) {
        return {
          ok: true,
          blob: async () => new Blob(['dummy'], { type: 'audio/mpeg' }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });

    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-audio');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    render(<App />);

    // フォルダとサブフォルダが表示される
    expect(await screen.findByText('Jazz Collection')).toBeInTheDocument();
    expect(screen.getByText('01 Morning')).toBeInTheDocument();
    expect(screen.getByText('02 Concert')).toBeInTheDocument();

    // 動画タブでフィルタできる
    await user.click(screen.getByRole('tab', { name: /動画 \(1\)/ }));
    expect(screen.queryByText('01 Morning')).not.toBeInTheDocument();
    expect(screen.getByText('02 Concert')).toBeInTheDocument();

    // 音楽タブに戻してトラック再生
    await user.click(screen.getByRole('tab', { name: /音楽 \(1\)/ }));
    await user.click(screen.getByText('01 Morning'));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'プレイヤー画面を開く' })).toBeInTheDocument();
    });

    // ブックマーク登録
    await user.click(screen.getByRole('button', { name: /ブックマーク/ }));
    expect(screen.getByRole('button', { name: /登録済み/ })).toBeInTheDocument();
  });
});
