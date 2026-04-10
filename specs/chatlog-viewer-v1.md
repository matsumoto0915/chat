# SPEC_V1: チャットログ閲覧ページ

## ゴール
クライアントが自社のチャットログをブラウザで安全に閲覧・分析できるページを提供する。

## スコープ
UUID+パスワード保護されたGAS Web Appページで、月別ログ閲覧、キーワード検索、FAQ未ヒット抽出、CSVエクスポート、日別グラフを提供する。

## 要件一覧

| REQ ID | 要件 | AC IDs | Priority |
|--------|------|--------|----------|
| REQ-01 | UUID URLアクセス | AC-01, AC-04 | Must |
| REQ-02 | パスワード認証（SHA-256ハッシュ） | AC-02, AC-03 | Must |
| REQ-03 | チャット回数表示（総数/当月） | AC-05 | Must |
| REQ-04 | 月別切り替え | AC-06 | Must |
| REQ-05 | ログ一覧表示（質問・回答・日時） | AC-06 | Must |
| REQ-06 | キーワード検索 | AC-07 | Must |
| REQ-07 | FAQ未ヒット抽出（source="gemini"） | AC-08, AC-09 | Must |
| REQ-08 | CSVエクスポート | AC-10, AC-11 | Must |
| REQ-09 | 日別チャット数棒グラフ | AC-12 | Must |
| REQ-10 | XSS防止（textContent使用） | AC-13 | Must |
| REQ-11 | saveChatLogにsourceフィールド追加 | AC-08, AC-09 | Must |
| REQ-12 | 既存ログ互換性（source未設定は「不明」） | AC-09 | Must |
| REQ-13 | 管理者によるクレデンシャル生成 | AC-14 | Must |
| REQ-14 | 取得件数制限（最大500件） | - | Should |

## データスキーマ追加

- `configs/{clientId}`: logPageToken, logPagePassword
- `logTokens/{token}`: clientId（逆引き用）
- `chatlogs/{clientId}/items/{logId}`: source フィールド追加

## スコープ外
- 満足度ボタン、リアルタイム更新、ログ編集/削除、横断ダッシュボード
