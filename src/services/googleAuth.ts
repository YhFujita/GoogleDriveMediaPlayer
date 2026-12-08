import type { AuthToken } from '../types/media';

export const DRIVE_READONLY_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const CLIENT_ID_STORAGE_KEY = 'gdmp_google_client_id';

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: '' | 'consent' | 'select_account' }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: TokenResponse) => void;
            error_callback?: (error: { type?: string; message?: string }) => void;
          }) => TokenClient;
          revoke: (accessToken: string, done?: () => void) => void;
        };
      };
    };
  }
}

/** ビルド時環境変数のクライアント ID を取得 */
export function getEnvClientId(): string {
  return (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim();
}

/** ビルド時環境変数のデフォルトフォルダ ID を取得 */
export function getEnvDefaultFolderId(): string {
  return (import.meta.env.VITE_DEFAULT_FOLDER_ID ?? '').trim();
}

/** 有効な OAuth クライアント ID を取得（手動保存値 > 環境変数） */
export function getEffectiveClientId(): string {
  try {
    const saved = localStorage.getItem(CLIENT_ID_STORAGE_KEY)?.trim();
    if (saved) return saved;
  } catch {
    // localStorage 無効時は環境変数へフォールバック
  }
  return getEnvClientId();
}

/** 画面から入力されたクライアント ID を保存（空文字でリセット） */
export function saveCustomClientId(clientId: string): void {
  const trimmed = clientId.trim();
  try {
    if (trimmed) {
      localStorage.setItem(CLIENT_ID_STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(CLIENT_ID_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

/** Google Identity Services スクリプトの読み込み完了を待つ */
export async function waitForGisLoaded(timeoutMs = 10000): Promise<void> {
  if (window.google?.accounts?.oauth2) {
    return;
  }

  const startedAt = Date.now();
  await new Promise<void>((resolve, reject) => {
    const interval = window.setInterval(() => {
      if (window.google?.accounts?.oauth2) {
        window.clearInterval(interval);
        resolve();
      } else if (Date.now() - startedAt > timeoutMs) {
        window.clearInterval(interval);
        reject(new Error('Google 認証ライブラリの読み込みがタイムアウトしました。通信環境をご確認ください。'));
      }
    }, 100);
  });
}

/** Google OAuth 2.0 アクセストークンをリクエストする */
export async function requestGoogleAccessToken(
  clientId: string,
  options: { prompt?: '' | 'consent' | 'select_account' } = {}
): Promise<AuthToken> {
  const trimmedClientId = clientId.trim();
  if (!trimmedClientId) {
    throw new Error('Google OAuth クライアント ID が設定されていません。');
  }

  await waitForGisLoaded();

  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google OAuth 2.0 API が利用できません。');
  }

  return new Promise<AuthToken>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: trimmedClientId,
      scope: DRIVE_READONLY_SCOPE,
      callback: (response: TokenResponse) => {
        if (response.error || !response.access_token) {
          reject(
            new Error(
              response.error_description ||
                response.error ||
                'Google ログインに失敗しました。'
            )
          );
          return;
        }
        // 安全マージンとして 60 秒短く有効期限を見積もる
        const expiresInSec = Math.max(60, Number(response.expires_in ?? 3600) - 60);
        resolve({
          accessToken: response.access_token,
          expiresAt: Date.now() + expiresInSec * 1000,
        });
      },
      error_callback: (err) => {
        if (err.type === 'popup_closed') {
          reject(new Error('ログイン画面が閉じられました。'));
        } else if (err.type === 'popup_failed_to_open') {
          reject(new Error('ポップアップがブロックされました。ブラウザのポップアップ許可をご確認ください。'));
        } else {
          reject(new Error(err.message || 'Google 認証でエラーが発生しました。'));
        }
      },
    });

    client.requestAccessToken({ prompt: options.prompt });
  });
}

/** 現在のアクセストークンを失効させる */
export function revokeGoogleAccessToken(accessToken: string): Promise<void> {
  return new Promise((resolve) => {
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2 || !accessToken) {
      resolve();
      return;
    }
    try {
      oauth2.revoke(accessToken, () => resolve());
    } catch {
      resolve();
    }
  });
}
