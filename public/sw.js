// Google Drive API 透過認証プロキシ Service Worker
// <audio> / <video> の Range リクエストに Bearer トークンを付与してストリーミング配信する

const DB_NAME = 'drive-media-player-db';
const DB_VERSION = 1;
const STORE_NAME = 'auth';
const TOKEN_KEY = 'token';

/** メモリキャッシュ（SW スリープ時は IndexedDB から自動復元） */
let cachedToken = null;

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SET_TOKEN') {
    cachedToken = data.token || null;
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({ ok: true });
    }
    return;
  }

  if (data.type === 'CLEAR_TOKEN') {
    cachedToken = null;
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({ ok: true });
    }
    return;
  }

  if (data.type === 'PING') {
    readToken().then((token) => {
      if (event.ports && event.ports[0]) {
        event.ports[0].postMessage({
          ok: true,
          hasToken: Boolean(token && token.accessToken && token.expiresAt > Date.now()),
        });
      }
    });
  }
});

/** IndexedDB からアクセストークンを読み出す */
function readTokenFromDb() {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        try {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const getReq = store.get(TOKEN_KEY);
          getReq.onsuccess = () => {
            db.close();
            resolve(getReq.result || null);
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
        } catch {
          db.close();
          resolve(null);
        }
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** メモリまたは IndexedDB から有効なトークンを取得 */
async function readToken() {
  if (cachedToken && cachedToken.accessToken && cachedToken.expiresAt > Date.now()) {
    return cachedToken;
  }
  const stored = await readTokenFromDb();
  if (stored && stored.accessToken) {
    cachedToken = stored;
    return stored;
  }
  return null;
}

/** 現在の登録スコープ基準のプロキシプレフィックスを算出（GitHub Pages サブパス対応） */
function getProxyPrefix() {
  const scopeUrl = new URL(self.registration.scope);
  return `${scopeUrl.pathname}drive-media/`;
}

self.addEventListener('fetch', (event) => {
  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) {
    return;
  }

  const proxyPrefix = getProxyPrefix();
  if (!reqUrl.pathname.startsWith(proxyPrefix)) {
    return;
  }

  const encodedId = reqUrl.pathname.slice(proxyPrefix.length);
  const fileId = decodeURIComponent(encodedId);
  const fallbackMime = reqUrl.searchParams.get('mime') || '';

  if (!fileId) {
    event.respondWith(new Response('Missing fileId', { status: 400 }));
    return;
  }

  event.respondWith(proxyDriveMedia(event.request, fileId, fallbackMime));
});

/** Google Drive API へ認証ヘッダと Range ヘッダを透過転送する */
async function proxyDriveMedia(request, fileId, fallbackMime) {
  const token = await readToken();
  if (!token || !token.accessToken || token.expiresAt <= Date.now()) {
    return new Response('Unauthorized: token missing or expired', {
      status: 401,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  const driveUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    fileId
  )}?alt=media&supportsAllDrives=true`;

  const upstreamHeaders = new Headers();
  upstreamHeaders.set('Authorization', `Bearer ${token.accessToken}`);

  const rangeHeader = request.headers.get('Range');
  if (rangeHeader) {
    upstreamHeaders.set('Range', rangeHeader);
  }

  try {
    const upstreamResponse = await fetch(driveUrl, {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: upstreamHeaders,
      mode: 'cors',
      cache: 'no-store',
    });

    const responseHeaders = new Headers();
    const copyHeaders = [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
      'etag',
      'last-modified',
    ];
    for (const key of copyHeaders) {
      const value = upstreamResponse.headers.get(key);
      if (value) {
        responseHeaders.set(key, value);
      }
    }

    // iOS Safari でのシーク対応を確実にするため Accept-Ranges を補完
    if (!responseHeaders.has('accept-ranges') && (upstreamResponse.status === 200 || upstreamResponse.status === 206)) {
      responseHeaders.set('Accept-Ranges', 'bytes');
    }

    // Drive API が application/octet-stream を返した場合に既知の MIME で補完
    const currentType = responseHeaders.get('content-type') || '';
    if ((!currentType || currentType.includes('octet-stream')) && fallbackMime) {
      responseHeaders.set('Content-Type', fallbackMime);
    }

    responseHeaders.set('Cache-Control', 'private, no-store');

    return new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders,
    });
  } catch (err) {
    return new Response(`Drive proxy error: ${err instanceof Error ? err.message : String(err)}`, {
      status: 502,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}
