import { useState } from 'react';
import { Check, Copy, ExternalLink, KeyRound, RotateCcw, X } from 'lucide-react';
import { getEnvClientId } from '../services/googleAuth';

interface SetupModalProps {
  isOpen: boolean;
  currentClientId: string;
  currentFolderId: string | null;
  onSaveClientId: (clientId: string) => void;
  onClose: () => void;
}

export function SetupModal({
  isOpen,
  currentClientId,
  currentFolderId,
  onSaveClientId,
  onClose,
}: SetupModalProps) {
  const [draft, setDraft] = useState(currentClientId);
  const [copiedOrigin, setCopiedOrigin] = useState(false);
  const [copiedShareUrl, setCopiedShareUrl] = useState(false);

  if (!isOpen) return null;

  const envClientId = getEnvClientId();
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const shareUrl =
    typeof window !== 'undefined' && currentFolderId
      ? `${window.location.origin}${window.location.pathname}?folder=${encodeURIComponent(
          currentFolderId
        )}`
      : '';

  const copyText = async (text: string, setter: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setter(true);
      window.setTimeout(() => setter(false), 2000);
    } catch {
      // clipboard API 非対応環境では無視
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveClientId(draft.trim());
    onClose();
  };

  const handleReset = () => {
    setDraft(envClientId);
    onSaveClientId('');
  };

  return (
    <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-label="設定">
      <div className="dialog-card">
        <div className="dialog-header">
          <div className="dialog-title-group">
            <KeyRound size={20} />
            <h2>Google 連携・共有設定</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="閉じる">
            <X size={20} />
          </button>
        </div>

        <div className="dialog-body">
          <form onSubmit={handleSubmit} className="settings-form">
            <label className="field-label" htmlFor="oauth-client-id">
              Google OAuth 2.0 クライアント ID
            </label>
            <input
              id="oauth-client-id"
              type="text"
              className="text-input"
              placeholder="1234567890-xxxx.apps.googleusercontent.com"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <p className="field-hint">
              {envClientId
                ? 'ビルド時の環境変数 (VITE_GOOGLE_CLIENT_ID) が設定済みです。ここで別 ID に上書きもできます。'
                : '環境変数が未設定のため、ここに Google Cloud Console で取得したクライアント ID を入力してください（このブラウザに保存されます）。'}
            </p>

            <div className="form-actions">
              <button type="submit" className="btn btn-primary">
                保存する
              </button>
              {envClientId && draft !== envClientId && (
                <button type="button" className="btn btn-ghost" onClick={handleReset}>
                  <RotateCcw size={15} />
                  環境変数の値に戻す
                </button>
              )}
            </div>
          </form>

          {shareUrl && (
            <div className="info-box">
              <div className="info-box-title">現在のフォルダの共有リンク</div>
              <p className="info-box-desc">
                Google ドライブでフォルダを閲覧共有したメンバーにこの URL を送ると、ログイン後すぐ同じフォルダが開きます。
              </p>
              <div className="copy-row">
                <code className="code-pill">{shareUrl}</code>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => copyText(shareUrl, setCopiedShareUrl)}
                >
                  {copiedShareUrl ? <Check size={14} /> : <Copy size={14} />}
                  {copiedShareUrl ? 'コピー済み' : 'コピー'}
                </button>
              </div>
            </div>
          )}

          <div className="info-box">
            <div className="info-box-title">Google Cloud Console の設定手順（無料・審査不要）</div>
            <ol className="guide-list">
              <li>
                <a
                  href="https://console.cloud.google.com/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-link"
                >
                  Google Cloud Console <ExternalLink size={12} />
                </a>
                でプロジェクトを作成し、<strong>Google Drive API</strong> を有効化します。
              </li>
              <li>
                「OAuth 同意画面」を <strong>外部（テストモード）</strong> で作成し、利用するご自身および共有メンバーの Google アカウントを「テストユーザー」に追加します（最大 100 名）。
              </li>
              <li>
                「認証情報」→「OAuth クライアント ID（ウェブ アプリケーション）」を作成し、<strong>承認済みの JavaScript 生成元</strong>に以下を登録します：
              </li>
            </ol>
            <div className="copy-row">
              <code className="code-pill">{origin}</code>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => copyText(origin, setCopiedOrigin)}
              >
                {copiedOrigin ? <Check size={14} /> : <Copy size={14} />}
                {copiedOrigin ? 'コピー済み' : 'コピー'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
