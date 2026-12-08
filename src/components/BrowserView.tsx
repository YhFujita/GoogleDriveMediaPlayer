import { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronRight,
  Disc3,
  Film,
  Folder,
  FolderSearch,
  ListMusic,
  Music,
  Play,
  RefreshCw,
  Search,
  Share2,
  Shuffle,
} from 'lucide-react';
import type {
  BreadcrumbItem,
  DriveFolder,
  FolderContents,
  MediaFilter,
  MediaItem,
  SortKey,
  SortOrder,
} from '../types/media';
import { filterAndSortMedia } from '../utils/playlist';
import { formatFileSize, formatTime } from '../utils/format';

interface BrowserViewProps {
  contents: FolderContents | null;
  breadcrumbs: BreadcrumbItem[];
  isLoading: boolean;
  isScanningRecursive: boolean;
  recursiveProgress: { folders: number; tracks: number } | null;
  error: string | null;
  isBookmarked: boolean;
  currentTrackId: string | null;
  isPlaying: boolean;
  onNavigateBreadcrumb: (index: number) => void;
  onOpenSubfolder: (folder: DriveFolder) => void;
  onRefresh: () => void;
  onToggleBookmark: () => void;
  onPlayMediaList: (items: MediaItem[], startIndex: number, forceShuffle?: boolean) => void;
  onPlayRecursiveAll: (shuffle: boolean) => void;
}

export function BrowserView({
  contents,
  breadcrumbs,
  isLoading,
  isScanningRecursive,
  recursiveProgress,
  error,
  isBookmarked,
  currentTrackId,
  isPlaying,
  onNavigateBreadcrumb,
  onOpenSubfolder,
  onRefresh,
  onToggleBookmark,
  onPlayMediaList,
  onPlayRecursiveAll,
}: BrowserViewProps) {
  const [filter, setFilter] = useState<MediaFilter>('all');
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');
  const [copiedLink, setCopiedLink] = useState(false);

  const displayedItems = useMemo(() => {
    if (!contents) return [];
    return filterAndSortMedia(contents.mediaItems, filter, query, sortKey, sortOrder);
  }, [contents, filter, query, sortKey, sortOrder]);

  const counts = useMemo(() => {
    const items = contents?.mediaItems ?? [];
    const audio = items.filter((i) => i.kind === 'audio').length;
    const video = items.filter((i) => i.kind === 'video').length;
    return { all: items.length, audio, video };
  }, [contents]);

  const handleCopyShareUrl = async () => {
    if (!contents || typeof window === 'undefined') return;
    const url = `${window.location.origin}${window.location.pathname}?folder=${encodeURIComponent(
      contents.folder.id
    )}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  if (error) {
    return (
      <div className="state-card state-error">
        <p>{error}</p>
        <button type="button" className="btn btn-secondary" onClick={onRefresh}>
          <RefreshCw size={15} />
          再読み込み
        </button>
      </div>
    );
  }

  if (isLoading && !contents) {
    return (
      <div className="state-card">
        <div className="spinner" />
        <p>フォルダを読み込んでいます...</p>
      </div>
    );
  }

  if (!contents) {
    return (
      <div className="state-card">
        <FolderSearch size={42} className="muted-icon" />
        <h3>フォルダを選択してください</h3>
        <p className="muted-text">
          左のメニューから Google ドライブのフォルダ URL・ID を貼り付けるか、「マイドライブ」を開いて音楽・動画フォルダを選択してください。
        </p>
      </div>
    );
  }

  return (
    <div className="browser-view">
      {/* パンくずリスト */}
      <nav className="breadcrumbs" aria-label="フォルダ階層">
        {breadcrumbs.map((crumb, idx) => {
          const isLast = idx === breadcrumbs.length - 1;
          return (
            <span key={crumb.id} className="breadcrumb-item">
              {idx > 0 && <ChevronRight size={14} className="breadcrumb-sep" />}
              <button
                type="button"
                className={`breadcrumb-btn ${isLast ? 'current' : ''}`}
                onClick={() => onNavigateBreadcrumb(idx)}
                disabled={isLast}
              >
                {crumb.name}
              </button>
            </span>
          );
        })}
      </nav>

      {/* フォルダヘッダー＆アクション */}
      <div className="folder-hero">
        <div className="folder-hero-info">
          <h1 className="folder-title">{contents.folder.name}</h1>
          <div className="folder-stats">
            <span>フォルダ {contents.subfolders.length}</span>
            <span>•</span>
            <span>音楽 {counts.audio}</span>
            <span>•</span>
            <span>動画 {counts.video}</span>
          </div>
        </div>

        <div className="folder-actions">
          {displayedItems.length > 0 && (
            <>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onPlayMediaList(displayedItems, 0, false)}
              >
                <Play size={16} fill="currentColor" />
                すべて再生
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onPlayMediaList(displayedItems, 0, true)}
              >
                <Shuffle size={16} />
                シャッフル
              </button>
            </>
          )}

          {contents.subfolders.length > 0 && (
            <button
              type="button"
              className="btn btn-accent-outline"
              onClick={() => onPlayRecursiveAll(false)}
              disabled={isScanningRecursive}
            >
              <ListMusic size={16} />
              {isScanningRecursive
                ? `探索中 (${recursiveProgress?.folders ?? 0}フォルダ / ${
                    recursiveProgress?.tracks ?? 0
                  }曲)...`
                : 'サブフォルダも含めて全再生'}
            </button>
          )}

          <button
            type="button"
            className={`btn btn-ghost ${isBookmarked ? 'active-bookmark' : ''}`}
            onClick={onToggleBookmark}
            title={isBookmarked ? 'ブックマーク解除' : 'ブックマークに追加'}
          >
            {isBookmarked ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
            <span className="hide-xs">{isBookmarked ? '登録済み' : 'ブックマーク'}</span>
          </button>

          <button
            type="button"
            className="btn btn-ghost"
            onClick={handleCopyShareUrl}
            title="このフォルダを開く共有リンクをコピー"
          >
            {copiedLink ? <Check size={16} /> : <Share2 size={16} />}
            <span className="hide-xs">{copiedLink ? 'コピー済み' : '共有リンク'}</span>
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={onRefresh}
            disabled={isLoading}
            aria-label="再読み込み"
            title="再読み込み"
          >
            <RefreshCw size={16} className={isLoading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      {/* サブフォルダ（アルバム）一覧 */}
      {contents.subfolders.length > 0 && (
        <section className="section-block" aria-label="サブフォルダ一覧">
          <h2 className="block-heading">アルバム / サブフォルダ ({contents.subfolders.length})</h2>
          <div className="folder-grid">
            {contents.subfolders.map((sub) => (
              <button
                key={sub.id}
                type="button"
                className="folder-card"
                onClick={() => onOpenSubfolder(sub)}
              >
                <div className="folder-card-icon">
                  <Folder size={22} />
                </div>
                <span className="folder-card-name">{sub.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* フィルタ・検索・並び替えバー */}
      {contents.mediaItems.length > 0 && (
        <section className="section-block" aria-label="プレイリスト">
          <div className="toolbar">
            <div className="filter-pills" role="tablist" aria-label="メディア種別フィルタ">
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'all'}
                className={`pill ${filter === 'all' ? 'active' : ''}`}
                onClick={() => setFilter('all')}
              >
                すべて ({counts.all})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'audio'}
                className={`pill ${filter === 'audio' ? 'active' : ''}`}
                onClick={() => setFilter('audio')}
              >
                <Music size={13} /> 音楽 ({counts.audio})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'video'}
                className={`pill ${filter === 'video' ? 'active' : ''}`}
                onClick={() => setFilter('video')}
              >
                <Film size={13} /> 動画 ({counts.video})
              </button>
            </div>

            <div className="toolbar-right">
              <div className="search-box">
                <Search size={14} className="search-icon" />
                <input
                  type="search"
                  className="search-input"
                  placeholder="タイトルを検索..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              <div className="sort-group">
                <select
                  aria-label="並び替え項目"
                  className="select-input"
                  value={sortKey}
                  onChange={(e) => setSortKey(e.target.value as SortKey)}
                >
                  <option value="name">名前順</option>
                  <option value="modifiedTime">更新日順</option>
                  <option value="size">サイズ順</option>
                </select>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'))}
                  title={sortOrder === 'asc' ? '昇順' : '降順'}
                  aria-label="昇順・降順を切り替え"
                >
                  <ArrowDownUp size={15} />
                </button>
              </div>
            </div>
          </div>

          {displayedItems.length === 0 ? (
            <div className="empty-list">条件に一致するファイルが見つかりません。</div>
          ) : (
            <div className="track-list" role="list">
              {displayedItems.map((item, idx) => {
                const active = item.id === currentTrackId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="listitem"
                    className={`track-row ${active ? 'active' : ''}`}
                    onClick={() => onPlayMediaList(displayedItems, idx)}
                  >
                    <div className="track-index">
                      {active ? (
                        <Disc3 size={17} className={isPlaying ? 'spin-slow accent-text' : 'accent-text'} />
                      ) : (
                        <span>{idx + 1}</span>
                      )}
                    </div>
                    <div className="track-kind-badge" title={item.mimeType}>
                      {item.kind === 'video' ? <Film size={15} /> : <Music size={15} />}
                    </div>
                    <div className="track-main">
                      <div className="track-title">{item.title}</div>
                      <div className="track-meta">
                        <span className="ext-tag">
                          {item.name.split('.').pop()?.toUpperCase()}
                        </span>
                        <span>{formatFileSize(item.size)}</span>
                        {item.durationMillis ? (
                          <span>{formatTime(item.durationMillis / 1000)}</span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {contents.subfolders.length === 0 && contents.mediaItems.length === 0 && (
        <div className="state-card">
          <Music size={36} className="muted-icon" />
          <p className="muted-text">
            このフォルダには再生可能な音楽・動画ファイルやサブフォルダがありません。
          </p>
        </div>
      )}
    </div>
  );
}
