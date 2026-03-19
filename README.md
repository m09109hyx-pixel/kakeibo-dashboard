# 家計簿ダッシュボード

レシート・Amazon・Suicaのデータを統合して分析する家計簿アプリです。

## 機能
- 📋 月別・カテゴリ別の支出グラフ
- 🔄 前月との比較
- 📈 年間トレンドの可視化
- 🎯 予算設定と達成率
- 🤖 AI分析（Claude API）
- 📂 CSVデータの取り込み

## デプロイ方法（Vercel）

### 1. GitHubにリポジトリを作成
1. GitHub (github.com) にログイン
2. 右上の「+」→「New repository」
3. リポジトリ名: `kakeibo-dashboard`
4. 「Create repository」をクリック

### 2. ファイルをアップロード
1. 作成したリポジトリのページで「uploading an existing file」をクリック
2. このフォルダの中身をすべてドラッグ＆ドロップ
3. 「Commit changes」をクリック

### 3. Vercelに接続
1. https://vercel.com にアクセス
2. 「Sign Up」→「Continue with GitHub」でログイン
3. 「Add New...」→「Project」
4. GitHubのリポジトリ一覧から「kakeibo-dashboard」を選択
5. 「Deploy」をクリック
6. 数分待つと完了！URLが発行されます

### 4. AI分析を使う場合
1. https://console.anthropic.com でAPIキーを取得
2. アプリの「🤖 AI分析」タブでAPIキーを入力
3. APIキーはブラウザのlocalStorageに保存されます

## ローカルで開発する場合
```bash
npm install
npm run dev
```

## 技術スタック
- React 18
- Vite
- Recharts
- Claude API (AI分析)
