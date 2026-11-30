# BrewLab - コーヒーレシピ開発ノート (PWA)

ハンドドリップコーヒーの抽出レシピを保存・改善（PDCA）するためのモバイルファースト・オフライン対応PWAです。

- **公開URL**: https://tomo-mar.github.io/brewlab/
- **データ保存**: IndexedDB + Persistent Storage API + `localStorage` フォールバック + JSONバックアップ
- **クラウド同期（任意）**: Private GitHub Gist を用いた完全無料・サーバーレスの端末間双方向同期

---

## 主な機能

1. **直感的タイムテーブル**: 時間帯・目標累計湯量（g）・注湯量（+g）・進捗バーを縦型タイムラインで視認性高く表示
2. **抽出コメントログ**: 日付・実測完了タイム・味わいの気づきをレシピごとに時系列管理
3. **Gemini相談用ワンボタンコピー & AIレシピ取り込み**: レシピ条件＋タイムテーブル＋最新ログを整形コピーでき、Geminiが生成したJSONを編集画面へワンタップで流し込んで確認後に保存可能
4. **画面常時点灯トグル**: Android Chrome の Screen Wake Lock API により抽出中の画面消灯を防止
5. **オフライン対応 PWA**: Service Worker と事前ビルド済み CSS により、電波のない環境でも高速起動
6. **データ永続化 & クラウド同期**:
   - 端末内の IndexedDB に自動保存（`navigator.storage.persist()` でブラウザによる自動削除を抑止）
   - 任意で Private GitHub Gist と連携し、複数端末間でレシピとログを自動マージ同期

---

## Gemini AIレシピ取り込み（編集画面確認フロー）

Gemini で作成したレシピや改善案を、手入力なしで BrewLab に取り込めます。

1. アプリ内の **「✨ AI取り込み」** ボタン（または [gemini_gem_instructions.md](./gemini_gem_instructions.md)）から **Gemini Gem 用指示文** をコピーし、Gemini の Gem に登録しておくと便利です（通常チャット用の簡易プロンプトもアプリからコピーできます）。
2. Gemini にレシピを作らせたら回答をコピーし、BrewLab の **「✨ AI取り込み」→「クリップボードから貼り付けて編集画面へ」** をタップします。
3. 編集画面に全パラメータとタイムテーブルが自動入力されるので、内容を確認・微調整してから **「保存」** を押してください。

---

## Android Chrome へのインストール手順（PWA）

1. Android スマートフォンの Chrome で https://tomo-mar.github.io/brewlab/ を開く
2. 画面右上のメニュー（⋮）から **「ホーム画面に追加」**（またはアプリ内の設定モーダルにあるインストールボタン）をタップ
3. **「インストール」** を選択すると、ホーム画面に BrewLab アイコンが追加され、スタンドアロンアプリとして起動できます

---

## Private GitHub Gist クラウド同期のセットアップ（任意・無料）

1. [GitHub Personal Access Tokens (classic)](https://github.com/settings/tokens/new?scopes=gist&description=BrewLab%20Sync) を開く
2. **Note** に `BrewLab Sync`、**Scopes** は `gist` のみにチェックを入れてトークンを生成する
3. BrewLab 右上の歯車アイコン（データ管理・クラウド同期）を開き、生成したトークンを貼り付けて **「設定を保存して接続テスト」** をタップ
4. 初回は自動で非公開（Secret）Gist が作成され、以降の編集・ログ記録時に自動同期されます
5. 2台目の端末でも同じトークンを入力するだけで既存の `brewlab_recipes.json` Gist を自動検出して同期します

> ※ トークンは端末の `localStorage` にのみ保存され、JSONエクスポートファイルやリポジトリには一切含まれません。

---

## ローカル開発・CSS再ビルド

```bash
npm.cmd install
npm.cmd run build:css
```

- `storage.js`: IndexedDB / `localStorage` 永続化・マイグレーション・JSON入出力
- `gist-sync.js`: Private GitHub Gist 連携・双方向マージロジック
- `app.js`: UIレンダリング・CRUD・Wake Lock・PWA登録・自動同期
- `sw.js`: 同一オリジン専用オフラインキャッシュ（`api.github.com` は非キャッシュ）
