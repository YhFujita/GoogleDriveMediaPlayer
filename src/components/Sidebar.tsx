import { useState } from 'react';
import {
  Bookmark,
  FolderOpen,
  HardDrive,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { FolderBookmark } from '../types/media';
import { extractFolderId } from '../services/driveApi';

interface SidebarProps {
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  bookmarks: FolderBookmark[];
  activeRootFolderId: string | null;
  onOpenFolderId: (folderId: string, resetRoot?: boolean) => void;
  onRemoveBookmark: (folderId: string) => void;
}

export function Sidebar({
  isMobileOpen,
  onCloseMobile,
  bookmarks,
  activeRootFolderId,
  onOpenFolderId,
  onRemoveBookmark,
}: SidebarProps) {
  const [folderInput, setFolderInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);

  const handleOpenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractFolderId(folderInput);
    if (!id) {
      setInputError('有効な Google ドライブのフォルダ URL またはフォルダ ID を入力してください。');
      return;
    }
    setInputError(null);
    setFolderInput('');
    onOpenFolderId(id, true);
    onCloseMobile();
  };

  return (
    <>
      {isMobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar ${isMobileOpen ? 'open' : ''}`} aria-label="フォルダナビゲーション">
        <div className="sidebar-top">
          <div className="brand">
            <img src="./icon.svg" alt="" className="brand-icon" />
            <div>
              <div className="brand-name">Drive Player</div>
              <div className="brand-sub">Music &amp; Video</div>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn mobile-only"
            onClick={onCloseMobile}
            aria-label="メニューを閉じる"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleOpenSubmit} className="folder-open-form">
          <label className="section-label" htmlFor="folder-url-input">
            フォルダ URL / ID を開く
          </label>
          <div className="folder-input-row">
            <input
              id="folder-url-input"
              type="text"
              className="text-input text-input-sm"
              placeholder="URL または ID を貼り付け"
              value={folderInput}
              onChange={(e) => {
                setFolderInput(e.target.value);
                if (inputError) setInputError(null);
              }}
            />
            <button type="submit" className="btn btn-primary btn-icon" aria-label="フォルダを開く">
              <Plus size={16} />
            </button>
          </div>
          {inputError && <p className="field-error">{inputError}</p>}
        </form>

        <div className="sidebar-section">
          <div className="section-label">クイックアクセス</div>
          <button
            type="button"
            className={`nav-item ${activeRootFolderId === 'root' ? 'active' : ''}`}
            onClick={() => {
              onOpenFolderId('root', true);
              onCloseMobile();
            }}
          >
            <HardDrive size={16} />
            <span className="nav-item-text">マイドライブ（ルート）</span>
          </button>
        </div>

        <div className="sidebar-section sidebar-bookmarks">
          <div className="section-label">
            <Bookmark size={13} /> ブックマークフォルダ
          </div>
          {bookmarks.length === 0 ? (
            <p className="empty-hint">
              フォルダを開いて「ブックマーク」を押すと、ここに保存されます。
            </p>
          ) : (
            <ul className="bookmark-list">
              {bookmarks.map((bm) => (
                <li key={bm.id} className="bookmark-row">
                  <button
                    type="button"
                    className={`nav-item ${activeRootFolderId === bm.id ? 'active' : ''}`}
                    onClick={() => {
                      onOpenFolderId(bm.id, true);
                      onCloseMobile();
                    }}
                  >
                    <FolderOpen size={16} />
                    <span className="nav-item-text">{bm.name}</span>
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    onClick={() => onRemoveBookmark(bm.id)}
                    aria-label={`${bm.name} をブックマークから削除`}
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </>
  );
}
