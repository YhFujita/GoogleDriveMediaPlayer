import type {
  DriveFolder,
  DriveUser,
  FolderContents,
  MediaItem,
  MediaKind,
} from '../types/media';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
export const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';

const AUDIO_EXTENSIONS = new Set([
  'mp3',
  'wav',
  'm4a',
  'aac',
  'flac',
  'ogg',
  'oga',
  'opus',
  'weba',
  'aiff',
  'aif',
]);

const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'm4v',
  'webm',
  'mov',
  'ogv',
  'mkv',
]);

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);

const COVER_NAME_PATTERN = /^(cover|folder|album|front|artwork|thumb)\./i;

export class DriveApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

/** ファイル名から小文字拡張子を取得 */
export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx <= 0 || idx === filename.length - 1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

/** 拡張子を除いた表示用タイトルを取得 */
export function stripExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx <= 0) return filename;
  return filename.slice(0, idx);
}

/**
 * Google Drive のフォルダ URL またはフォルダ ID 文字列からフォルダ ID を抽出する
 */
export function extractFolderId(rawInput: string): string | null {
  const input = rawInput.trim();
  if (!input) return null;

  // URL 形式の解析
  if (input.includes('://') || input.includes('drive.google.com')) {
    try {
      const normalized = input.startsWith('http') ? input : `https://${input}`;
      const url = new URL(normalized);

      // /drive/folders/{id} または /drive/u/0/folders/{id}
      const folderMatch = url.pathname.match(/\/folders\/([a-zA-Z0-9_-]+)/);
      if (folderMatch && folderMatch[1]) {
        return folderMatch[1];
      }

      // ?id={id}
      const idParam = url.searchParams.get('id');
      if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) {
        return idParam;
      }
    } catch {
      return null;
    }
    return null;
  }

  // 直接フォルダ ID が入力された場合（root や通常の Drive ID）
  if (input === 'root' || /^[a-zA-Z0-9_-]{10,}$/.test(input)) {
    return input;
  }

  return null;
}

/** ファイル名と MIME タイプから音声・動画を分類する（対象外は null） */
export function classifyMediaFile(name: string, mimeType: string): MediaKind | null {
  const lowerMime = (mimeType || '').toLowerCase();
  const ext = getExtension(name);

  if (lowerMime.startsWith('audio/')) return 'audio';
  if (lowerMime.startsWith('video/')) return 'video';

  if (AUDIO_EXTENSIONS.has(ext)) return 'audio';
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';

  return null;
}

/** 拡張子からフォールバック MIME タイプを推定する */
export function inferMimeType(name: string, mimeType: string): string {
  if (mimeType && !mimeType.includes('octet-stream')) {
    return mimeType;
  }
  const ext = getExtension(name);
  const map: Record<string, string> = {
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    flac: 'audio/flac',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    opus: 'audio/opus',
    weba: 'audio/webm',
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    ogv: 'video/ogg',
  };
  return map[ext] || mimeType || 'application/octet-stream';
}

/** 画像ファイルかどうかを判定 */
export function isImageFile(name: string, mimeType: string): boolean {
  if ((mimeType || '').toLowerCase().startsWith('image/')) return true;
  return IMAGE_EXTENSIONS.has(getExtension(name));
}

/** フォルダ内の画像一覧からカバー画像に最適なファイル ID を選択 */
export function pickCoverFileId(files: Array<{ id: string; name: string; mimeType: string }>): string | undefined {
  const images = files.filter((f) => isImageFile(f.name, f.mimeType));
  if (images.length === 0) return undefined;
  const preferred = images.find((f) => COVER_NAME_PATTERN.test(f.name));
  return (preferred ?? images[0]).id;
}

/** 共通の Drive API GET リクエスト */
async function driveFetchJson<T>(
  accessToken: string,
  path: string,
  params: Record<string, string>,
  signal?: AbortSignal
): Promise<T> {
  const url = new URL(`${DRIVE_API_BASE}${path}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }

  const res = await fetch(url.href, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    signal,
  });

  if (!res.ok) {
    let message = `Google Drive API エラー (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: { message?: string } };
      if (errBody?.error?.message) {
        message = errBody.error.message;
      }
    } catch {
      // ignore json parse error
    }
    throw new DriveApiError(message, res.status);
  }

  return (await res.json()) as T;
}

/** ログイン中の Google ユーザー情報を取得（追加スコープ不要） */
export async function fetchDriveUser(accessToken: string): Promise<DriveUser | null> {
  try {
    const data = await driveFetchJson<{ user?: DriveUser }>(accessToken, '/about', {
      fields: 'user(displayName,emailAddress,photoLink)',
    });
    return data.user ?? null;
  } catch {
    return null;
  }
}

/** 指定フォルダのメタデータ（名前等）を取得 */
export async function fetchFolderMetadata(
  accessToken: string,
  folderId: string,
  signal?: AbortSignal
): Promise<DriveFolder> {
  const data = await driveFetchJson<{ id: string; name: string; modifiedTime?: string }>(
    accessToken,
    `/files/${encodeURIComponent(folderId)}`,
    {
      fields: 'id,name,mimeType,modifiedTime',
      supportsAllDrives: 'true',
    },
    signal
  );

  return {
    id: data.id,
    name: data.name,
    modifiedTime: data.modifiedTime,
  };
}

interface DriveRawFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  thumbnailLink?: string;
  videoMediaMetadata?: {
    durationMillis?: string;
  };
}

interface DriveFilesListResponse {
  files?: DriveRawFile[];
  nextPageToken?: string;
}

/** 指定フォルダ直下のサブフォルダ・メディアファイル・カバー画像を取得 */
export async function fetchFolderContents(
  accessToken: string,
  folderId: string,
  knownFolderName?: string,
  signal?: AbortSignal
): Promise<FolderContents> {
  const folder: DriveFolder = knownFolderName
    ? { id: folderId, name: knownFolderName }
    : await fetchFolderMetadata(accessToken, folderId, signal);

  const allFiles: DriveRawFile[] = [];
  let pageToken: string | undefined;

  const escapedId = folder.id.replace(/'/g, "\\'");
  const query = `'${escapedId}' in parents and trashed = false`;

  do {
    const params: Record<string, string> = {
      q: query,
      fields:
        'nextPageToken,files(id,name,mimeType,size,modifiedTime,thumbnailLink,videoMediaMetadata/durationMillis)',
      orderBy: 'folder,name_natural',
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    };
    if (pageToken) {
      params.pageToken = pageToken;
    }

    const res = await driveFetchJson<DriveFilesListResponse>(
      accessToken,
      '/files',
      params,
      signal
    );

    if (res.files) {
      allFiles.push(...res.files);
    }
    pageToken = res.nextPageToken;
  } while (pageToken);

  const coverFileId = pickCoverFileId(allFiles);
  const subfolders: DriveFolder[] = [];
  const mediaItems: MediaItem[] = [];

  for (const file of allFiles) {
    if (file.mimeType === FOLDER_MIME_TYPE) {
      subfolders.push({
        id: file.id,
        name: file.name,
        modifiedTime: file.modifiedTime,
      });
      continue;
    }

    const kind = classifyMediaFile(file.name, file.mimeType);
    if (!kind) continue;

    mediaItems.push({
      id: file.id,
      name: file.name,
      title: stripExtension(file.name),
      mimeType: inferMimeType(file.name, file.mimeType),
      kind,
      size: Number(file.size ?? 0),
      modifiedTime: file.modifiedTime,
      folderId: folder.id,
      folderName: folder.name,
      durationMillis: file.videoMediaMetadata?.durationMillis
        ? Number(file.videoMediaMetadata.durationMillis)
        : undefined,
      thumbnailLink: file.thumbnailLink,
      coverFileId,
    });
  }

  return {
    folder,
    subfolders,
    mediaItems,
    coverFileId,
  };
}

/** サブフォルダを再帰的にスキャンして配下の全メディアファイルを収集する */
export async function fetchRecursiveMedia(
  accessToken: string,
  rootFolderId: string,
  rootFolderName?: string,
  options: {
    maxDepth?: number;
    onProgress?: (scannedFolders: number, foundTracks: number) => void;
    signal?: AbortSignal;
  } = {}
): Promise<MediaItem[]> {
  const maxDepth = options.maxDepth ?? 5;
  const collected: MediaItem[] = [];
  let scannedFolders = 0;

  async function walk(folderId: string, folderName: string | undefined, depth: number) {
    if (options.signal?.aborted) return;
    const contents = await fetchFolderContents(accessToken, folderId, folderName, options.signal);
    scannedFolders += 1;
    collected.push(...contents.mediaItems);
    options.onProgress?.(scannedFolders, collected.length);

    if (depth >= maxDepth) return;
    for (const sub of contents.subfolders) {
      if (options.signal?.aborted) return;
      await walk(sub.id, sub.name, depth + 1);
    }
  }

  await walk(rootFolderId, rootFolderName, 0);
  return collected;
}

/** ファイルを Blob URL として取得（カバー画像表示＆SW 非対応時フォールバック用） */
export async function fetchFileAsBlobUrl(
  accessToken: string,
  fileId: string,
  fallbackMimeType?: string,
  signal?: AbortSignal
): Promise<string> {
  const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    signal,
  });

  if (!res.ok) {
    throw new DriveApiError(`メディア読み込みに失敗しました (${res.status})`, res.status);
  }

  const rawBlob = await res.blob();
  const blob =
    fallbackMimeType && (!rawBlob.type || rawBlob.type.includes('octet-stream'))
      ? new Blob([rawBlob], { type: fallbackMimeType })
      : rawBlob;

  return URL.createObjectURL(blob);
}
