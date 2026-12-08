import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  LogIn,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  AuthToken,
  BreadcrumbItem,
  DriveFolder,
  DriveUser,
  FolderBookmark,
  FolderContents,
  MediaItem,
} from './types/media';
import {
  DriveApiError,
  extractFolderId,
  fetchDriveUser,
  fetchFolderContents,
  fetchRecursiveMedia,
} from './services/driveApi';
import {
  getEffectiveClientId,
  getEnvDefaultFolderId,
  requestGoogleAccessToken,
  revokeGoogleAccessToken,
  saveCustomClientId,
} from './services/googleAuth';
import {
  clearTokenFromServiceWorker,
  registerMediaServiceWorker,
  syncTokenToServiceWorker,
} from './services/swBridge';
import { loadTokenFromDb } from './services/tokenStore';
import { useMediaPlayer } from './hooks/useMediaPlayer';
import { Sidebar } from './components/Sidebar';
import { BrowserView } from './components/BrowserView';
import { PlayerBar } from './components/PlayerBar';
import { FullPlayerModal } from './components/FullPlayerModal';
import { SetupModal } from './components/SetupModal';

const BOOKMARKS_KEY = 'gdmp_bookmarks_v1';
const LAST_FOLDER_KEY = 'gdmp_last_folder_v1';

function loadBookmarks(): FolderBookmark[] {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getInitialFolderId(): string {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const paramFolder = params.get('folder');
    if (paramFolder) {
      const extracted = extractFolderId(paramFolder);
      if (extracted) return extracted;
    }
  }
  try {
    const saved = localStorage.getItem(LAST_FOLDER_KEY);
    if (saved) return saved;
  } catch {
    // ignore
  }
  const envDefault = getEnvDefaultFolderId();
  if (envDefault) {
    return extractFolderId(envDefault) || 'root';
  }
  return 'root';
}

export function App() {
  const [clientId, setClientId] = useState<string>(() => getEffectiveClientId());
  const [token, setToken] = useState<AuthToken | null>(null);
  const [user, setUser] = useState<DriveUser | null>(null);
  const [swReady, setSwReady] = useState(false);

  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionExpiredBanner, setSessionExpiredBanner] = useState(false);

  const [bookmarks, setBookmarks] = useState<FolderBookmark[]>(() => loadBookmarks());
  const [activeRootFolderId, setActiveRootFolderId] = useState<string>(() => getInitialFolderId());
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([]);
  const [folderContents, setFolderContents] = useState<FolderContents | null>(null);
  const [folderLoading, setFolderLoading] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);

  const [isScanningRecursive, setIsScanningRecursive] = useState(false);
  const [recursiveProgress, setRecursiveProgress] = useState<{
    folders: number;
    tracks: number;
  } | null>(null);

  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isFullPlayerOpen, setIsFullPlayerOpen] = useState(false);
  const [isSetupOpen, setIsSetupOpen] = useState(false);

  const folderAbortRef = useRef<AbortController | null>(null);
  const recursiveAbortRef = useRef<AbortController | null>(null);

  const accessToken = token && token.expiresAt > Date.now() ? token.accessToken : null;

  const player = useMediaPlayer({
    accessToken,
    swReady,
    onAuthExpired: () => setSessionExpiredBanner(true),
  });

  // Service Worker 登録＆保存済みトークンの復元
  useEffect(() => {
    let mounted = true;
    (async () => {
      const ready = await registerMediaServiceWorker();
      if (mounted) setSwReady(ready);

      const stored = await loadTokenFromDb();
      if (mounted && stored && stored.expiresAt > Date.now() + 30_000) {
        setToken(stored);
        await syncTokenToServiceWorker(stored);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // ブックマーク永続化
  useEffect(() => {
    try {
      localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(bookmarks));
    } catch {
      // ignore
    }
  }, [bookmarks]);

  // ログイン中ユーザー情報取得
  useEffect(() => {
    if (!accessToken) {
      setUser(null);
      return;
    }
    let cancelled = false;
    fetchDriveUser(accessToken).then((u) => {
      if (!cancelled) setUser(u);
    });
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  // トークン有効期限切れ前のサイレントリフレッシュ
  useEffect(() => {
    if (!token || !clientId) return;
    const msUntilRefresh = Math.max(5_000, token.expiresAt - Date.now() - 180_000);
    const timer = window.setTimeout(async () => {
      try {
        const refreshed = await requestGoogleAccessToken(clientId, { prompt: '' });
        setToken(refreshed);
        setSessionExpiredBanner(false);
        await syncTokenToServiceWorker(refreshed);
      } catch {
        setSessionExpiredBanner(true);
      }
    }, msUntilRefresh);

    return () => window.clearTimeout(timer);
  }, [clientId, token]);

  /** 指定フォルダを読み込む */
  const loadFolder = useCallback(
    async (
      folderId: string,
      options: { resetBreadcrumbs?: boolean; pushBreadcrumb?: boolean; knownName?: string } = {}
    ) => {
      if (!accessToken) return;
      folderAbortRef.current?.abort();
      const controller = new AbortController();
      folderAbortRef.current = controller;

      setFolderLoading(true);
      setFolderError(null);

      try {
        const contents = await fetchFolderContents(
          accessToken,
          folderId,
          options.knownName,
          controller.signal
        );
        if (controller.signal.aborted) return;

        setFolderContents(contents);
        try {
          localStorage.setItem(LAST_FOLDER_KEY, contents.folder.id);
        } catch {
          // ignore
        }

        if (options.resetBreadcrumbs) {
          setActiveRootFolderId(contents.folder.id);
          setBreadcrumbs([{ id: contents.folder.id, name: contents.folder.name }]);
        } else if (options.pushBreadcrumb) {
          setBreadcrumbs((prev) => [
            ...prev,
            { id: contents.folder.id, name: contents.folder.name },
          ]);
        } else {
          setBreadcrumbs((prev) =>
            prev.length === 0 ? [{ id: contents.folder.id, name: contents.folder.name }] : prev
          );
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof DriveApiError && err.status === 401) {
          setSessionExpiredBanner(true);
          setFolderError('認証セッションの有効期限が切れました。再ログインしてください。');
        } else if (err instanceof DriveApiError && err.status === 404) {
          setFolderError(
            '指定されたフォルダが見つかりません。フォルダ ID または共有権限をご確認ください。'
          );
        } else {
          setFolderError(
            err instanceof Error ? err.message : 'フォルダの読み込みに失敗しました。'
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setFolderLoading(false);
        }
      }
    },
    [accessToken]
  );

  // ログイン直後に初期フォルダを自動読み込み
  const initialLoadedRef = useRef(false);
  useEffect(() => {
    if (accessToken && !initialLoadedRef.current) {
      initialLoadedRef.current = true;
      void loadFolder(activeRootFolderId, { resetBreadcrumbs: true });
    }
    if (!accessToken) {
      initialLoadedRef.current = false;
    }
  }, [accessToken, activeRootFolderId, loadFolder]);

  /** Google ログイン実行 */
  const handleSignIn = async (prompt: '' | 'consent' | 'select_account' = 'select_account') => {
    if (!clientId) {
      setIsSetupOpen(true);
      return;
    }
    setAuthLoading(true);
    setAuthError(null);
    try {
      const nextToken = await requestGoogleAccessToken(clientId, { prompt });
      setToken(nextToken);
      setSessionExpiredBanner(false);
      await syncTokenToServiceWorker(nextToken);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'ログインに失敗しました。');
    } finally {
      setAuthLoading(false);
    }
  };

  /** ログアウト */
  const handleSignOut = async () => {
    const currentAccess = token?.accessToken;
    setToken(null);
    setUser(null);
    setFolderContents(null);
    setBreadcrumbs([]);
    setSessionExpiredBanner(false);
    await clearTokenFromServiceWorker();
    if (currentAccess) {
      await revokeGoogleAccessToken(currentAccess);
    }
  };

  /** クライアント ID 保存 */
  const handleSaveClientId = (nextId: string) => {
    saveCustomClientId(nextId);
    setClientId(getEffectiveClientId());
  };

  /** パンくずナビゲーション */
  const handleNavigateBreadcrumb = (index: number) => {
    const target = breadcrumbs[index];
    if (!target) return;
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
    void loadFolder(target.id, { knownName: target.name });
  };

  /** サブフォルダ（アルバム）を開く */
  const handleOpenSubfolder = (folder: DriveFolder) => {
    void loadFolder(folder.id, { pushBreadcrumb: true, knownName: folder.name });
  };

  /** 再生リスト開始（動画かつ映像モードならシアターを自動で開く） */
  const handlePlayMediaList = (items: MediaItem[], startIndex: number, forceShuffle?: boolean) => {
    player.playList(items, startIndex, forceShuffle);
    const target = items[startIndex];
    if (target && target.kind === 'video' && !player.audioOnlyForVideo) {
      setIsFullPlayerOpen(true);
    }
  };

  /** 配下のサブフォルダを再帰スキャンしてまとめて再生 */
  const handlePlayRecursiveAll = async (shuffle: boolean) => {
    if (!accessToken || !folderContents) return;
    recursiveAbortRef.current?.abort();
    const controller = new AbortController();
    recursiveAbortRef.current = controller;

    setIsScanningRecursive(true);
    setRecursiveProgress({ folders: 0, tracks: 0 });
    try {
      const allTracks = await fetchRecursiveMedia(
        accessToken,
        folderContents.folder.id,
        folderContents.folder.name,
        {
          onProgress: (folders, tracks) => setRecursiveProgress({ folders, tracks }),
          signal: controller.signal,
        }
      );
      if (controller.signal.aborted) return;
      if (allTracks.length === 0) {
        setFolderError('サブフォルダ配下にも再生可能なファイルが見つかりませんでした。');
        return;
      }
      handlePlayMediaList(allTracks, 0, shuffle);
    } catch (err) {
      if (!controller.signal.aborted) {
        setFolderError(
          err instanceof Error ? err.message : 'サブフォルダ探索中にエラーが発生しました。'
        );
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsScanningRecursive(false);
        setRecursiveProgress(null);
      }
    }
  };

  const currentFolderId = folderContents?.folder.id ?? null;
  const isCurrentBookmarked = Boolean(
    currentFolderId && bookmarks.some((b) => b.id === currentFolderId)
  );

  const handleToggleBookmark = () => {
    if (!folderContents) return;
    const { id, name } = folderContents.folder;
    setBookmarks((prev) => {
      if (prev.some((b) => b.id === id)) {
        return prev.filter((b) => b.id !== id);
      }
      return [{ id, name, addedAt: Date.now() }, ...prev];
    });
  };

  const handleRemoveBookmark = (folderId: string) => {
    setBookmarks((prev) => prev.filter((b) => b.id !== folderId));
  };

  return (
    <div className={`app-shell ${player.currentTrack ? 'has-player' : ''}`}>
      {/* 単一の <audio> 要素を DOM に常駐させ、iOS バックグラウンド連続再生を維持 */}
      <audio ref={player.audioRef} preload="auto" style={{ display: 'none' }} />

      {accessToken ? (
        <>
          <Sidebar
            isMobileOpen={isMobileSidebarOpen}
            onCloseMobile={() => setIsMobileSidebarOpen(false)}
            bookmarks={bookmarks}
            activeRootFolderId={activeRootFolderId}
            onOpenFolderId={(id, resetRoot) =>
              void loadFolder(id, { resetBreadcrumbs: resetRoot })
            }
            onRemoveBookmark={handleRemoveBookmark}
          />

          <div className="main-area">
            <header className="top-header">
              <div className="top-header-left">
                <button
                  type="button"
                  className="icon-btn mobile-only"
                  onClick={() => setIsMobileSidebarOpen(true)}
                  aria-label="メニューを開く"
                >
                  <Menu size={22} />
                </button>
                <span className="header-status-pill" title={swReady ? '高速ストリーミング有効' : 'フォールバック再生モード'}>
                  <ShieldCheck size={14} />
                  {swReady ? 'ストリーミング対応' : '標準再生モード'}
                </span>
              </div>

              <div className="top-header-right">
                {user && (
                  <div className="user-chip" title={user.emailAddress}>
                    {user.photoLink && <img src={user.photoLink} alt="" className="user-avatar" />}
                    <span className="user-name hide-xs">{user.displayName}</span>
                  </div>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setIsSetupOpen(true)}
                  aria-label="設定を開く"
                  title="設定・共有"
                >
                  <Settings size={18} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={handleSignOut}
                  aria-label="ログアウト"
                  title="ログアウト"
                >
                  <LogOut size={18} />
                </button>
              </div>
            </header>

            {sessionExpiredBanner && (
              <div className="alert-banner alert-warn" role="alert">
                <AlertCircle size={16} />
                <span>Google セッションの更新が必要です。</span>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleSignIn('')}
                >
                  <RefreshCw size={14} /> 再認証する
                </button>
              </div>
            )}

            {player.playbackError && (
              <div className="alert-banner alert-error" role="alert">
                <AlertCircle size={16} />
                <span>{player.playbackError}</span>
                <button
                  type="button"
                  className="icon-btn icon-btn-sm"
                  onClick={player.clearError}
                  aria-label="エラーを閉じる"
                >
                  <X size={15} />
                </button>
              </div>
            )}

            <main className="content-scroll">
              <BrowserView
                contents={folderContents}
                breadcrumbs={breadcrumbs}
                isLoading={folderLoading}
                isScanningRecursive={isScanningRecursive}
                recursiveProgress={recursiveProgress}
                error={folderError}
                isBookmarked={isCurrentBookmarked}
                currentTrackId={player.currentTrack?.id ?? null}
                isPlaying={player.isPlaying}
                onNavigateBreadcrumb={handleNavigateBreadcrumb}
                onOpenSubfolder={handleOpenSubfolder}
                onRefresh={() =>
                  folderContents &&
                  void loadFolder(folderContents.folder.id, {
                    knownName: folderContents.folder.name,
                  })
                }
                onToggleBookmark={handleToggleBookmark}
                onPlayMediaList={handlePlayMediaList}
                onPlayRecursiveAll={(s) => void handlePlayRecursiveAll(s)}
              />
            </main>
          </div>
        </>
      ) : (
        <main className="welcome-screen">
          <div className="welcome-card">
            <img src="./icon.svg" alt="Drive Media Player" className="welcome-logo" />
            <h1>Drive Media Player</h1>
            <p className="welcome-desc">
              Google ドライブの指定フォルダ内の音楽（MP3 / WAV / FLAC 等）や動画（MP4 等）を、非公開のまま PC・スマホでプレイリスト再生できます。
            </p>

            <ul className="feature-list">
              <li>サブフォルダをアルバムとして階層ブラウズ＆まとめて全再生</li>
              <li>Service Worker 透過ストリーミングで大容量 WAV・動画もシーク対応</li>
              <li>iPhone / スマホのロック画面操作＆バックグラウンド再生に対応</li>
            </ul>

            {authError && (
              <div className="alert-banner alert-error" role="alert">
                <AlertCircle size={16} />
                <span>{authError}</span>
              </div>
            )}

            <div className="welcome-actions">
              {clientId ? (
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={() => void handleSignIn('select_account')}
                  disabled={authLoading}
                >
                  <LogIn size={18} />
                  {authLoading ? '認証中...' : 'Google アカウントでログイン'}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={() => setIsSetupOpen(true)}
                >
                  <Settings size={18} />
                  最初に Google クライアント ID を設定する
                </button>
              )}

              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setIsSetupOpen(true)}
              >
                <Settings size={16} />
                OAuth 設定・セットアップ手順を見る
              </button>
            </div>
          </div>
        </main>
      )}

      <PlayerBar player={player} onOpenFullPlayer={() => setIsFullPlayerOpen(true)} />

      <FullPlayerModal
        isOpen={isFullPlayerOpen}
        player={player}
        onClose={() => setIsFullPlayerOpen(false)}
      />

      <SetupModal
        isOpen={isSetupOpen}
        currentClientId={clientId}
        currentFolderId={currentFolderId}
        onSaveClientId={handleSaveClientId}
        onClose={() => setIsSetupOpen(false)}
      />
    </div>
  );
}
export default App;
