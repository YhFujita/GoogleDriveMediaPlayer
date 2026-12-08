import type { AuthToken } from '../types/media';

// Service Worker (public/sw.js) と共通の IndexedDB 定数
export const TOKEN_DB_NAME = 'drive-media-player-db';
export const TOKEN_DB_VERSION = 1;
export const TOKEN_STORE_NAME = 'auth';
export const TOKEN_KEY = 'token';

function openTokenDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const request = indexedDB.open(TOKEN_DB_NAME, TOKEN_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(TOKEN_STORE_NAME)) {
        db.createObjectStore(TOKEN_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

/** アクセストークンを IndexedDB に永続化する（SW 再起動時の復元用） */
export async function saveTokenToDb(token: AuthToken): Promise<void> {
  const db = await openTokenDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TOKEN_STORE_NAME, 'readwrite');
    tx.objectStore(TOKEN_STORE_NAME).put(token, TOKEN_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save token'));
    };
  });
}

/** IndexedDB からアクセストークンを読み出す */
export async function loadTokenFromDb(): Promise<AuthToken | null> {
  try {
    const db = await openTokenDb();
    return await new Promise<AuthToken | null>((resolve) => {
      const tx = db.transaction(TOKEN_STORE_NAME, 'readonly');
      const req = tx.objectStore(TOKEN_STORE_NAME).get(TOKEN_KEY);
      req.onsuccess = () => {
        db.close();
        const result = req.result as AuthToken | undefined;
        resolve(result && typeof result.accessToken === 'string' ? result : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

/** IndexedDB のアクセストークンを削除する */
export async function clearTokenFromDb(): Promise<void> {
  try {
    const db = await openTokenDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(TOKEN_STORE_NAME, 'readwrite');
      tx.objectStore(TOKEN_STORE_NAME).delete(TOKEN_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // IndexedDB 非対応環境では無視
  }
}
