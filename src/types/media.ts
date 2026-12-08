/** メディア種別 */
export type MediaKind = 'audio' | 'video';

/** Google Drive のフォルダ情報 */
export interface DriveFolder {
  id: string;
  name: string;
  modifiedTime?: string;
}

/** 再生対象メディアアイテム */
export interface MediaItem {
  id: string;
  name: string;
  title: string;
  mimeType: string;
  kind: MediaKind;
  size: number;
  modifiedTime?: string;
  folderId: string;
  folderName: string;
  durationMillis?: number;
  thumbnailLink?: string;
  coverFileId?: string;
}

/** フォルダ内の読み込み結果 */
export interface FolderContents {
  folder: DriveFolder;
  subfolders: DriveFolder[];
  mediaItems: MediaItem[];
  coverFileId?: string;
}

/** 保存済みブックマークフォルダ */
export interface FolderBookmark {
  id: string;
  name: string;
  addedAt: number;
}

/** パンくずリスト要素 */
export interface BreadcrumbItem {
  id: string;
  name: string;
}

/** ログイン中ユーザー情報 */
export interface DriveUser {
  displayName: string;
  emailAddress: string;
  photoLink?: string;
}

/** OAuth アクセストークン */
export interface AuthToken {
  accessToken: string;
  expiresAt: number;
}

export type RepeatMode = 'off' | 'all' | 'one';
export type MediaFilter = 'all' | 'audio' | 'video';
export type SortKey = 'name' | 'modifiedTime' | 'size';
export type SortOrder = 'asc' | 'desc';
