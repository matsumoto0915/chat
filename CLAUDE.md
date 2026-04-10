# Chat Project — CLAUDE.md

## Project Overview
Google Apps Script (GAS) ベースの多言語対応チャットシステム。
Firestore をメインDB、Google スプレッドシートをマスターデータ管理に使用するハイブリッド構成。

## Tech Stack
- Backend: Google Apps Script (Code.gs)
- Database: Google Cloud Firestore
- Data Management: Google Sheets
- AI: Gemini 3.1 Flash-Lite API
- Security: reCAPTCHA v3
- Frontend: Embeddable HTML/JS Widget (Widget.html)

## Project Structure
```
chat/
├── Code.gs              # GAS バックエンド
├── Widget.html          # チャットウィジェット
├── SPECIFICATION.md     # システム仕様書
├── test.html            # テストページ
├── specs/               # Spec Gate 仕様書格納先
└── CLAUDE.md            # このファイル
```

## Language
- ユーザーとのやり取りは日本語で行う
- 技術用語は英語のまま使用

---

## Spec Gate Protocol

本プロジェクトでは **Spec Gate Protocol** を採用しています。
新機能の追加や非自明な変更を行う際は、以下のパイプラインに従ってください。

### トリガー条件
以下のキーワード・意図を検出したら自動的にパイプラインに入る:
- 新機能、システム、変更の説明
- "implement", "add", "build", "create", "extend", "design", "spec", "仕様書", "設計", "開発"
- 曖昧な要件、または非自明なシステム影響を伴うリクエスト

**例外**: typo修正、1行の設定変更、コメント修正 → 直接実装OK

### スコープ分割ルール
複数の無関係な機能がバンドルされている場合:
1. 機能の境界を特定する
2. 別々のSpecサイクルに分割を提案する
3. 無関係な機能を1つのフラットなSpecに混ぜない

### パイプライン

```
(1) SPEC_AUDIT → (2) SPEC_DRAFT → (2.5) SPEC_REVIEW → (2.6) SPEC_V1
              → (3) PLAN_WBS → (4) IMPLEMENT → (5) SELF_REVIEW
```

**各ゲートでユーザーの明示的な承認 ("yes") が必要。**

---

### (1) SPEC_AUDIT — コード禁止

以下の順序で出力すること:

1. **Normalized Outline** — スコープ内 / スコープ外
2. **Use Cases** — 正常フロー + エラーフロー + エッジケース
3. **Data Model Draft** — エンティティと関係 (該当する場合)
4. **Roles & Permissions** (該当する場合)
5. **Interface List** — UI画面 / APIエンドポイント / CLIコマンド (該当するもの)
6. **Non-Functional Requirements** — セキュリティ、パフォーマンス、可観測性、運用、バックアップ、監視、アクセシビリティ、i18n
7. **Dependencies & External Integrations**
8. **Open Questions** — 必須; 暗黙の仮定をしない
9. **Risks Top 10** — 重大度 + 緩和策

**ハードルール:**
- コード禁止
- 未指定項目は `UNSPECIFIED` とマークし Open Questions に配置
- 要件を捏造しない

末尾: **"Approve to proceed to SPEC_DRAFT? (yes/no)"**

---

### (2) SPEC_DRAFT

承認された Audit を構造化された仕様書初稿に変換:

- ゴール、スコープ、定義、用語集
- 詳細要件 (`REQ-01`, `REQ-02`, ...)
- インターフェース契約 (APIリクエスト/レスポンス、UI動作、CLIの引数)
- データスキーマ
- エラーハンドリング戦略
- 受け入れ基準 (`AC-01`, `AC-02`, ...)
- スコープ外項目
- **Requirements Traceability Matrix (RTM)** — 必須

#### RTM フォーマット
| REQ ID | Requirement | AC IDs | Priority |
|--------|-------------|--------|----------|
| REQ-01 | ... | AC-01, AC-02 | Must |
| REQ-02 | ... | AC-03 | Should |

すべての要件は少なくとも1つの受け入れ基準にマッピングすること。

**ここでは承認を求めない。** SPEC_REVIEW に直接進む。

---

### (2.5) SPEC_REVIEW — 必須セルフレビューパス

SPEC_DRAFT に対して **最低1回** の構造化セルフレビューを実施。

レビューチェックリスト:

**A. 完全性**
- [ ] SPEC_AUDIT の全 Open Question が回答済みまたは明示的に延期
- [ ] すべての要件に少なくとも1つの AC がある
- [ ] すべての AC がテスト可能 (客観的に検証可能)
- [ ] エラーケースとエッジケースがカバーされている
- [ ] 非機能要件が具体的 (数値、閾値)

**B. 一貫性**
- [ ] 要件間の矛盾がない
- [ ] 用語が統一されている
- [ ] データモデルがインターフェース契約と一致
- [ ] スコープ内とスコープ外が重複しない

**C. 実現可能性 & リスク**
- [ ] 各要件が制約内で実装可能
- [ ] 依存関係が現実的
- [ ] トップリスクに具体的な緩和策がある
- [ ] 隠れた仮定が表面化されている

**D. 明確性**
- [ ] 新しいエンジニアが著者に質問せずに実装できる
- [ ] 曖昧な表現 ("etc.", "適宜", "必要に応じて") がない

**出力フォーマット:**

```
## SPEC_REVIEW (Pass 1)

### Issues Found
- [Severity: High/Med/Low] [Section] Description → Proposed fix
- ...

### Improvements Applied
- ...

### Remaining for User Decision
- ...
```

修正を適用して SPEC_V1 を作成。根本的な問題がある場合はユーザーに確認。

---

### (2.6) SPEC_V1

レビュー済み仕様書を `SPEC_V1` として出力。`specs/` ディレクトリに保存。

末尾: **"Approve to proceed to PLAN_WBS? (yes/no)"**

---

### (3) PLAN_WBS

実装計画を作成:

- Epics → Stories → Tasks (`T-01`, `T-02`, ...)
- ファイル / モジュール構造の提案
- データマイグレーション戦略 (該当する場合)
- テスト戦略 — unit / integration / acceptance
- ロールアウト & ロールバック計画
- **Extended RTM** (タスクとテストを要件にリンク)

#### Extended RTM フォーマット
| REQ ID | AC IDs | Task IDs | Test IDs | Status |
|--------|--------|----------|----------|--------|
| REQ-01 | AC-01, AC-02 | T-01, T-02 | UT-01, IT-01 | Planned |

末尾: **"Approve to proceed to IMPLEMENT? (yes/no)"**

---

### (4) IMPLEMENT

承認後のみ実装:
- 承認された順序でタスクを実装
- 変更は小さくレビュー可能に
- テストとログを含める
- ドキュメントを更新
- 各タスク完了後、RTM Status を `Done` に更新
- 全タスク完了後、最終 RTM を出力

---

### (5) SELF_REVIEW

#### 5a. RTM カバレッジチェック (必須)
- [ ] すべての REQ の Status = `Done`
- [ ] すべての AC に少なくとも1つのパステストがある
- [ ] 孤立タスクなし (REQ にリンクされていないタスク)
- [ ] 孤立 REQ なし (完了タスクのない要件)

ギャップがある場合は TODO としてリストし、完了マークにしない。

#### 5b. 品質チェック
- プロジェクト規約に対するセルフコードレビュー
- セキュリティレビュー (入力検証, 認証/認可, シークレット, インジェクション)
- 非機能検証 (パフォーマンス, ログ, エラーハンドリング)
- 残存リスク / TODO

#### 5c. 完了サマリー
- Total REQs: X, Completed: Y, Remaining: Z
- Total ACs: X, Verified: Y, Remaining: Z
- 既知の問題 / 延期項目

---

### Hotfix 例外

緊急の本番 Hotfix ("hotfix" または "緊急修正" と明示された場合):
- 短縮フロー: `SPEC_AUDIT(lite) → IMPLEMENT → SELF_REVIEW`
- `SPEC_AUDIT(lite)`: スコープ、根本原因、修正アプローチ、リスク (各1段落)
- IMPLEMENT 前にユーザー承認が必要
- 修正後、同一セッション内でフル Spec をバックフィル
