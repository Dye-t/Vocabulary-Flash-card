import { useState } from 'react'
import { useSettings } from '../hooks/useSettings'
import { GeminiError, listModels, type GeminiModel } from '../lib/gemini'
import { isSpeechSupported, speak } from '../lib/speech'
import type { ThemeSetting } from '../types'
import styles from './Page.module.css'

export function SettingsPage() {
  const [settings, save] = useSettings()
  const [showKey, setShowKey] = useState(false)
  const [models, setModels] = useState<GeminiModel[] | null>(null)
  const [modelStatus, setModelStatus] = useState<{ loading: boolean; error?: string; ok?: string }>({
    loading: false,
  })

  const fetchModels = async () => {
    setModelStatus({ loading: true })
    try {
      const list = await listModels({ apiKey: settings.apiKey })
      setModels(list)
      setModelStatus({
        loading: false,
        ok: list.length ? `APIキーは有効です。${list.length} 個のモデルが使えます。` : '使えるモデルが見つかりませんでした。',
      })
    } catch (e) {
      setModelStatus({ loading: false, error: e instanceof GeminiError ? e.message : String(e) })
    }
  }

  const selectedInList = models?.some((m) => m.name === settings.model)

  return (
    <div className={styles.page}>
      <h1>設定</h1>

      <section className={`panel ${styles.section}`}>
        <h2>AI補完（Google Gemini）</h2>

        <div className="field">
          <label htmlFor="s-key">Gemini APIキー</label>
          <div className="row">
            <input
              id="s-key"
              className={`input en ${styles.grow}`}
              type={showKey ? 'text' : 'password'}
              value={settings.apiKey}
              autoComplete="off"
              spellCheck={false}
              placeholder="AIza..."
              onChange={(e) => {
                save({ apiKey: e.target.value })
                setModels(null)
                setModelStatus({ loading: false })
              }}
            />
            <button type="button" className="btn" onClick={() => setShowKey((v) => !v)}>
              {showKey ? '隠す' : '表示'}
            </button>
          </div>
          <span className="field-hint">
            <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
              Google AI Studio
            </a>{' '}
            で無料で発行できます。キーはこのブラウザ（localStorage）にだけ保存され、Google の API 以外には送信されません。
            共用のPCでは使わないでください。
          </span>
        </div>

        <div className="field">
          <label htmlFor="s-model">使用するモデル</label>
          <div className="row">
            {models && models.length > 0 ? (
              <select
                id="s-model"
                className={`select ${styles.grow}`}
                value={selectedInList ? settings.model : ''}
                onChange={(e) => save({ model: e.target.value })}
              >
                <option value="" disabled>
                  モデルを選んでください
                </option>
                {models.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.displayName}（{m.name.replace(/^models\//, '')}）
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="s-model"
                className={`input en ${styles.grow}`}
                value={settings.model}
                placeholder="「モデル一覧を取得」で選ぶか、モデル名を入力"
                onChange={(e) => save({ model: e.target.value })}
              />
            )}
            <button type="button" className="btn" onClick={() => void fetchModels()} disabled={!settings.apiKey || modelStatus.loading}>
              {modelStatus.loading && <span className="spinner" />} モデル一覧を取得
            </button>
          </div>
          {settings.model && <span className="field-hint">現在: <span className="en">{settings.model}</span></span>}
          {modelStatus.error && <div className="alert alert-error">{modelStatus.error}</div>}
          {modelStatus.ok && <div className="alert alert-info">{modelStatus.ok}</div>}
          <span className="field-hint">
            応答の速い「Flash」系のモデルがおすすめです。無料枠には1分あたり・1日あたりの回数制限があります。
          </span>
        </div>
      </section>

      <section className={`panel ${styles.section}`}>
        <h2>学習</h2>
        <div className="field">
          <label htmlFor="s-new">1日の新規カード数</label>
          <input
            id="s-new"
            className={`input ${styles.narrow}`}
            type="number"
            min={0}
            max={9999}
            value={settings.newCardsPerDay}
            onChange={(e) => save({ newCardsPerDay: Number(e.target.value) })}
          />
          <span className="field-hint">日→英を有効にした場合は、両方向の合計で数えます。</span>
        </div>

        <label className="checkbox field">
          <input type="checkbox" checked={settings.enableJaEn} onChange={(e) => save({ enableJaEn: e.target.checked })} />
          日→英カードも出題する
        </label>
        <p className={`field-hint ${styles.indent}`}>
          英→日を一度学習したカードから、日本語を見て英語を思い出すカードも出題します（めくる形式）。
        </p>

        <div className="field">
          <label htmlFor="s-day">1日の区切り</label>
          <select
            id="s-day"
            className="select"
            value={settings.dayStartHour}
            onChange={(e) => save({ dayStartHour: Number(e.target.value) })}
          >
            {[0, 1, 2, 3, 4, 5, 6].map((h) => (
              <option key={h} value={h}>
                午前{h}時
              </option>
            ))}
          </select>
          <span className="field-hint">この時刻より前の学習は前日の分として数えます。</span>
        </div>
      </section>

      <section className={`panel ${styles.section}`}>
        <h2>読み上げ</h2>
        {!isSpeechSupported() && <div className="alert alert-warn">このブラウザは読み上げ（Web Speech API）に対応していません。</div>}
        <div className="field">
          <label htmlFor="s-rate">読み上げ速度: {settings.speechRate.toFixed(1)}倍</label>
          <div className="row">
            <input
              id="s-rate"
              className={styles.grow}
              type="range"
              min={0.5}
              max={1.5}
              step={0.1}
              value={settings.speechRate}
              onChange={(e) => save({ speechRate: Number(e.target.value) })}
            />
            <button
              type="button"
              className="btn"
              onClick={() => speak('The quarterly budget meeting has been postponed until next Monday.', settings.speechRate)}
            >
              試聴
            </button>
          </div>
        </div>
        <label className="checkbox field">
          <input type="checkbox" checked={settings.autoSpeak} onChange={(e) => save({ autoSpeak: e.target.checked })} />
          カードの表示時に自動で読み上げる
        </label>
      </section>

      <section className={`panel ${styles.section}`}>
        <h2>表示</h2>
        <div className="field">
          <span className="field-label">テーマ</span>
          <div className={styles.segmented} role="radiogroup" aria-label="テーマ">
            {(
              [
                ['system', 'OSに合わせる'],
                ['light', 'ライト'],
                ['dark', 'ダーク'],
              ] as [ThemeSetting, string][]
            ).map(([v, label]) => (
              <label key={v} className={settings.theme === v ? styles.segActive : ''}>
                <input type="radio" name="theme" value={v} checked={settings.theme === v} onChange={() => save({ theme: v })} />
                {label}
              </label>
            ))}
          </div>
        </div>
      </section>

      <section className={`panel ${styles.section}`}>
        <h2>キーボードショートカット</h2>
        <table className={styles.keys}>
          <tbody>
            <tr><td><kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd></td><td>単語を追加（どの画面からでも）</td></tr>
            <tr><td><kbd>Enter</kbd></td><td>追加ダイアログでAI補完</td></tr>
            <tr><td><kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Enter</kbd></td><td>追加ダイアログで保存</td></tr>
            <tr><td><kbd>Space</kbd></td><td>カードをめくる・学習を開始</td></tr>
            <tr><td><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd></td><td>Again / Hard / Good / Easy</td></tr>
            <tr><td><kbd>P</kbd></td><td>発音を聞く</td></tr>
            <tr><td><kbd>E</kbd></td><td>表示中のカードを編集</td></tr>
            <tr><td><kbd>Z</kbd></td><td>直前の評価を取り消す</td></tr>
            <tr><td><kbd>/</kbd></td><td>単語一覧で検索欄へ移動</td></tr>
          </tbody>
        </table>
      </section>
    </div>
  )
}
