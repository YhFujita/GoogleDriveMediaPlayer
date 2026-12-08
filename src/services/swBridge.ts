import type { AuthToken } from '../types/media';
import { clearTokenFromDb, saveTokenToDb } from './tokenStore';

let activeScope: string | null = null;

/** Service Worker を登録し、プロキシ準備状態を確認する */
export async function registerMediaServiceWorker(): Promise<boolean> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }

  try {
    const registration = await navigator.serviceWorker.register('./sw.js', {
      scope: './',
    });
    activeScope = registration.scope;

    await navigator.serviceWorker.ready;

    // 初回登録直後に controller がまだ切り替わっていない場合を少し待機
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        const timeout = window.setTimeout(resolve, 1500);
        const onChange = () => {
          window.clearTimeout(timeout);
          navigator.serviceWorker.removeEventListener('controllerchange', onChange);
          resolve();
        };
        navigator.serviceWorker.addEventListener('controllerchange', onChange);
      });
    }

    return Boolean(navigator.serviceWorker.controller);
  } catch {
    return false;
  }
}

/** アクティブな Service Worker へメッセージを送信して応答を待つ */
function postMessageToSw<T = unknown>(payload: Record<string, unknown>): Promise<T | null> {
  return new Promise((resolve) => {
    const controller = typeof navigator !== 'undefined' ? navigator.serviceWorker?.controller : null;
    if (!controller) {
      resolve(null);
      return;
    }

    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve(null), 1500);
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer);
      resolve(event.data as T);
    };

    try {
      controller.postMessage(payload, [channel.port2]);
    } catch {
      window.clearTimeout(timer);
      resolve(null);
    }
  });
}

/** トークンを IndexedDB と Service Worker の両方へ同期する */
export async function syncTokenToServiceWorker(token: AuthToken): Promise<void> {
  await saveTokenToDb(token);
  await postMessageToSw({ type: 'SET_TOKEN', token });
}

/** IndexedDB と Service Worker からトークンを削除する */
export async function clearTokenFromServiceWorker(): Promise<void> {
  await clearTokenFromDb();
  await postMessageToSw({ type: 'CLEAR_TOKEN' });
}

/** Service Worker プロキシが現在有効かどうかを判定する */
export function isServiceWorkerControlling(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller);
}

/**
 * Service Worker 経由のストリーミング URL を生成する
 * GitHub Pages 等のサブパス環境でも確実にスコープ内の URL になるよう解決する
 */
export function buildProxyMediaUrl(fileId: string, mimeType?: string): string {
  const baseHref =
    activeScope ||
    (typeof window !== 'undefined'
      ? new URL('./', window.location.href).href
      : 'http://localhost/');
  const url = new URL(`drive-media/${encodeURIComponent(fileId)}`, baseHref);
  if (mimeType) {
    url.searchParams.set('mime', mimeType);
  }
  return url.href;
}
