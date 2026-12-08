# Drive Media Player

Google ドライブの指定フォルダ内にある音楽ファイル（MP3 / WAV / M4A / FLAC / OGG 等）および動画ファイル（MP4 / WebM / MOV 等）を、非公開のまま PC・スマートフォン（iPhone 含む）でプレイリスト再生できる静的 Web アプリ（PWA）です。

## 主な特徴

* **完全静的＆無料運用**: バックエンドサーバー不要。GitHub Pages で公開し、音声・動画ストリームはブラウザと Google ドライブ間で直接通信します。
* **大容量 WAV・動画のシーク再生**: Service Worker 透過プロキシで `Authorization` と `Range` リクエストを中継し、`206 Partial Content` ストリーミング再生を実現します。
* **iPhone / スマホのバックグラウンド再生重視**:
  * 単一 `<audio>` 要素の再利用による連続自動再生維持
  * IndexedDB へのトークン永続化（Service Worker スリープ復帰対策）
  * **Media Session API** によるロック画面・コントロールセンター・イヤホン操作対応
  * 動画ファイルを `<audio>` として画面オフ再生できる **「音声のみ(BG)」モード** 搭載
* **柔軟なフォルダ構成**:
  * 特定の 1 フォルダ（URL / ID）指定・ブックマーク保存・URL 共有（`?folder=<フォルダID>`）に対応
  * サブフォルダをアルバムとして階層ブラウズ可能
  * **「サブフォルダも含めて全再生」** により、Music ルート配下の全アルバムをまとめて再生可能

---

## 初期設定（Google Cloud OAuth クライアント ID の取得）

完全無料・Google 審査不要で、ご自身および招待した最大 100 名の Google アカウントで利用できます。

1. [Google Cloud Console](https://console.cloud.google.com/) で新しいプロジェクトを作成します。
2. **「API とサービス」→「ライブラリ」** から **Google Drive API** を検索し、**有効にする** をクリックします。
3. **「API とサービス」→「OAuth 同意画面」** で以下を設定します：
   * User Type: **外部**
   * 公開ステータス: **テスト** のまま（審査不要）
   * スコープ: `https://www.googleapis.com/auth/drive.readonly`（読み取り専用）
   * **テストユーザー**: ご自身の Gmail アドレス（＋共有したいメンバーの Gmail アドレス）を追加
4. **「API とサービス」→「認証情報」→「認証情報を作成」→「OAuth クライアント ID」**：
   * アプリケーションの種類: **ウェブ アプリケーション**
   * **承認済みの JavaScript 生成元** に公開先オリジンを登録します：
     * GitHub Pages 例: `https://<あなたのGitHubユーザー名>.github.io`
     * ローカル開発用（任意）: `http://localhost:5173`
5. 発行された **クライアント ID**（`xxxx.apps.googleusercontent.com`）を控えます。

---

## GitHub Pages への反映（共有メンバーが入力不要で使える設定）

本リポジトリには GitHub Actions 自動デプロイ用ワークフロー（`.github/workflows/deploy.yml`）が含まれています。

1. GitHub リポジトリの **Settings → Pages** で **Build and deployment → Source** を **GitHub Actions** に設定します。
2. **Settings → Secrets and variables → Actions → Variables** タブで、以下を登録します：
   * `VITE_GOOGLE_CLIENT_ID`: 取得した OAuth クライアント ID
   * `VITE_DEFAULT_FOLDER_ID`（任意）: デフォルトで開く Google ドライブのフォルダ ID
3. **Actions** タブから `Deploy to GitHub Pages` ワークフローを再実行（または `main` へ push）すると、クライアント ID が組み込まれた状態で公開されます。

> **補足**: `VITE_GOOGLE_CLIENT_ID` を未登録のままでも、アプリ初回画面の設定ボタンからクライアント ID を入力・保存して利用できます。

---

## 特定の数人で共有する手順

1. Google Cloud Console の「OAuth 同意画面 → テストユーザー」に相手の Google アカウントを追加。
2. Google ドライブで音楽／動画フォルダを相手に「閲覧者」権限で共有。
3. プレイヤーで対象フォルダを開き、「共有リンク」ボタンでコピーした URL（`https://.../?folder=フォルダID`）を相手に送付。

---

## ローカル開発・テスト

```bash
npm install
npm test        # Vitest 自動テスト実行
npm run dev     # ローカル開発サーバー起動 (http://localhost:5173)
npm run build   # TypeScript 型チェック + 本番静的ビルド
```
