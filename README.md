# TOEIC単語帳（TOEIC Flashcards）

TOEIC の学習中に出会った分からない単語をその場で登録し、フラッシュカードと間隔反復（SRS / FSRS）で覚えるための個人用 Web アプリです。

- **AI補完**: 英単語を入れて Enter を押すと、Google Gemini が訳・品詞・発音記号・TOEIC 頻出のビジネス場面の例文・コロケーション・類義語（ニュアンスの違い付き）を入力します。活用形は原形に直ります（negotiated → negotiate）。
- **間隔反復**: [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs)（FSRS アルゴリズム）で、次に出題する日を計算します。英→日と日→英は別々に管理します。
- **ローカル完結**: データはブラウザの IndexedDB に保存し、サーバーは使いません。PWA なのでスマホのホーム画面に追加でき、オフラインでも復習できます（AI補完だけはオンラインが必要です）。
- PC のキーボード操作を優先した設計で、スマホ幅にも対応しています。ダークモードにも対応しています。

## 使い方

| 操作 | キー |
| --- | --- |
| 単語を追加（どの画面からでも） | `Ctrl` + `K`（Mac は `⌘` + `K`） |
| 追加ダイアログでAI補完 / 保存 | `Enter` / `Ctrl`(`⌘`) + `Enter` |
| カードをめくる・学習を開始 | `Space` |
| Again / Hard / Good / Easy | `1` / `2` / `3` / `4` |
| 発音を聞く / 編集 / 直前の評価を取り消す | `P` / `E` / `Z` |
| 単語一覧で検索欄へ | `/` |

スマホでは、カードをタップしてめくり、画面下の大きなボタンで評価します。

### 学習の仕組み

- 出題の順番は「今日が期限の復習 → 学習中 → 新規」です。新規は 1 日の上限（設定で変更可、初期値 20）まで出します。
- 「1 日」の区切りは初期値で午前 4 時です（深夜の学習は前日分として数えます）。設定で変更できます。
- Again を押したカードは、FSRS の学習ステップにしたがって同じセッション中にもう一度出ます。
- 「日→英カードも出題する」をオンにすると、英→日を一度学習したカードから、日→英も出題します。新規の上限は両方向の合計で数えます。

## 開発環境での起動

Node.js 20 以上（22 推奨）が必要です。

```bash
npm install
```

```bash
npm run dev
```

ブラウザで表示された URL（通常は http://localhost:5173/ ）を開きます。

その他のコマンド:

```bash
npm test          # ユニットテスト（Vitest）
npm run lint      # Lint（oxlint）
npm run build     # 型チェック + 本番ビルド（dist/ に出力）
npm run preview   # ビルド結果をローカルで確認（PWA の動作確認はこちらで）
```

## Gemini APIキーの取得（Google AI Studio）

1. [Google AI Studio](https://aistudio.google.com/) に Google アカウントでログインします。
2. 左メニューの **Get API key**（または https://aistudio.google.com/apikey ）を開きます。
3. **Create API key** を押してキーを作成し、コピーします。
4. アプリの **設定** 画面の「Gemini APIキー」に貼り付けます。
5. **モデル一覧を取得** を押し、使うモデルを選びます。応答が速い「Flash」系がおすすめです。

補足:

- 無料枠には、1 分あたり・1 日あたりのリクエスト数の上限があります。上限に達すると「レート制限」と表示されるので、少し待つか、そのまま手入力で登録してください。
- キーはこのブラウザの localStorage にだけ保存され、Gemini API（`generativelanguage.googleapis.com`）以外には送られません。リポジトリやビルド結果、JSON バックアップにも含まれません。
- ブラウザから直接 API を呼ぶ仕組みのため、共用の PC では使わないでください。心配な場合は、AI Studio でキーの利用状況を確認したり、キーを削除・再発行したりできます。

## データのバックアップと移行

**データ** 画面から、次の形式で書き出し・読み込みができます。

- **JSON（完全バックアップ）**: カード・SRS の状態・学習履歴をすべて含みます。PC とスマホの間でデータを移すときにも使います。読み込み時は「追加・統合」か「すべて置き換え」を選べます。
- **CSV（Anki などへの移行用）**: 1 行目は `word, meaningJa, partOfSpeech, pronunciation, example, exampleJa, collocations, synonyms, tags, note, source, backHtml` です。Anki では `word` を表面、`backHtml` を裏面に割り当て、「HTMLを許可」をオンにして読み込んでください。

データはブラウザごとに別々に保存されます（PC の Chrome とスマホの Safari では共有されません）。ブラウザのデータを消去すると失われるので、定期的に JSON でバックアップしてください。

## GitHub Pages へのデプロイ

`vite.config.ts` で `base: './'`（相対パス）にしてあり、URL はハッシュ（`#/cards`）で管理しているため、リポジトリ名に関係なくそのまま動きます。

1. GitHub にリポジトリを作り、このプロジェクトを `main` ブランチに push します。
2. リポジトリの **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選びます。
3. `main` に push するたびに `.github/workflows/deploy.yml` が実行され、テスト → ビルド → デプロイが行われます（**Actions** タブから手動で実行することもできます）。
4. `https://<ユーザー名>.github.io/<リポジトリ名>/` で公開されます。

スマホでは、公開された URL を開き、Safari の「共有 → ホーム画面に追加」（Android の Chrome では「アプリをインストール」）でホーム画面に追加できます。

> 公開 URL を知っている人は誰でもアプリを開けますが、データと API キーは開いた人のブラウザの中にしか保存されないため、他の人からあなたのデータが見えることはありません。

## ディレクトリ構成

```
src/
├─ types.ts                 # Card / ReviewLog / Settings の型
├─ db/                      # Dexie（IndexedDB）のスキーマと CRUD・重複チェック
├─ lib/
│  ├─ gemini.ts             # ★ Gemini のプロンプト・responseSchema・API 呼び出し・models.list
│  ├─ aiParse.ts            # AI 出力（JSON）の検証と整形（zod）
│  ├─ srs.ts                # ts-fsrs のラッパー
│  ├─ queue.ts              # 今日の出題キューとセッション中の出題順
│  ├─ dayBoundary.ts        # 「学習日」の境界
│  ├─ speech.ts             # 読み上げ（Web Speech API）
│  ├─ settings.ts           # 設定（localStorage）
│  └─ io/                   # JSON バックアップ・CSV
├─ hooks/                   # 設定・キーボード・学習セッションなど
├─ components/              # 追加/編集ダイアログ、カード表示、レイアウト、トースト
└─ pages/                   # 学習・単語一覧・データ・設定
```

AI の出力を調整したいときは `src/lib/gemini.ts` の `SYSTEM_INSTRUCTION`（プロンプト）と `RESPONSE_SCHEMA` を編集してください。

## テスト

`npm test` で、次の項目のユニットテストを実行します。

- SRS の計算（評価ごとの次回出題日、状態の遷移、シリアライズ）
- 出題キュー（期限・新規の上限・日→英・学習日の境界・取り消し）
- AI 出力の JSON パースとバリデーション（壊れた JSON、欠けたフィールド、型の違い、上限超え）
- Gemini クライアント（リクエストの形、429・認証エラー・通信エラーの扱い。fetch はモック）
- 重複チェック・カードの保存・評価の記録と取り消し（fake-indexeddb を使用）
- JSON・CSV の書き出し → 読み込みの往復
