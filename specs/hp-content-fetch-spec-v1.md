# SPEC_V1: HPコンテンツ事前取得による回答精度向上

## ゴール
Firestore 同期時にクライアントの HP コンテンツを取得・保存し、Gemini API 呼び出し時にプロンプトへ含めることで、HP 情報に基づいた正確な回答を実現する。

## 詳細要件

| REQ ID | Requirement | AC IDs | Priority |
|--------|-------------|--------|----------|
| REQ-01 | syncAllToFirestore 実行時に各クライアントの hpUrl から HTML を取得し、テキストを抽出して hpContent として Firestore に保存 | AC-01, AC-04, AC-05 | Must |
| REQ-02 | HTML から script, style タグの内容を除去し、テキストのみ抽出 | AC-02 | Must |
| REQ-03 | hpContent は最大5000文字に切り詰め | AC-03 | Must |
| REQ-04 | hpUrl 未設定・取得失敗時は hpContent を空文字列で保存し同期を中断しない | AC-04, AC-05, AC-07 | Must |
| REQ-05 | callGemini のプロンプトに hpContent を参考情報として含める | AC-06 | Must |
| REQ-06 | hpContent が空の場合、既存動作を維持 | AC-07 | Should |
| REQ-07 | HP 取得時のタイムアウトを10秒に設定 | AC-05 | Should |

## 受け入れ基準

| AC ID | 基準 |
|-------|------|
| AC-01 | Firestore 同期後、configs/{clientId} に hpContent フィールドが存在しHP内容が格納されている |
| AC-02 | hpContent に script, style のコード内容が含まれていない |
| AC-03 | hpContent が5000文字以下である |
| AC-04 | HP URL 未設定のクライアントでも同期が正常完了する |
| AC-05 | HP 取得失敗時でも他クライアントの同期が継続する |
| AC-06 | FAQ にヒットしない質問時、Gemini の回答が HP 内容を踏まえたものになる |
| AC-07 | hpContent が空の場合、既存の動作と変わらない |
