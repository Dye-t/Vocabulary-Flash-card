import type { CardContent } from '../../types'
import { SpeakButton } from '../SpeakButton'
import styles from './CardView.module.css'

interface Props {
  card: CardContent
  /** 例文の読み上げボタンなどを出すか（プレビューでも出す） */
  showMeta?: boolean
  /** 発音ボタンのショートカット表示 */
  speakHint?: string
}

/** カードの「裏面」相当の表示。追加ダイアログのプレビューと学習画面で共用する */
export function CardView({ card, showMeta = true, speakHint }: Props) {
  const empty = !card.word && card.meaningJa.length === 0
  if (empty) {
    return <div className={styles.placeholder}>英単語を入力して「AIで補完」を押すか、各項目を手で入力すると、ここにカードのプレビューが表示されます。</div>
  }
  return (
    <article className={styles.card}>
      <header className={styles.header}>
        <div className={styles.wordRow}>
          <h2 className={`${styles.word} en`} lang="en">
            {card.word || <span className="muted">（見出し語）</span>}
          </h2>
          <SpeakButton text={card.word} hint={speakHint} />
        </div>
        <div className={styles.sub}>
          {card.pronunciation && <span className={`${styles.ipa} en`}>{card.pronunciation}</span>}
          {card.partOfSpeech && <span className={styles.pos}>{card.partOfSpeech}</span>}
        </div>
      </header>

      {card.meaningJa.length > 0 && (
        <ol className={styles.meanings}>
          {card.meaningJa.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ol>
      )}

      {(card.example || card.exampleJa) && (
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>例文</h3>
          <div className={styles.example}>
            <div className={styles.exampleEn}>
              <p className="en" lang="en">
                <HighlightWord text={card.example} word={card.word} />
              </p>
              <SpeakButton text={card.example} label="例文を聞く" />
            </div>
            {card.exampleJa && <p className={styles.exampleJa}>{card.exampleJa}</p>}
          </div>
        </section>
      )}

      {card.collocations.length > 0 && (
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>コロケーション</h3>
          <ul className={styles.pairs}>
            {card.collocations.map((c, i) => (
              <li key={i}>
                <span className="en" lang="en">
                  {c.phrase}
                </span>
                <span className="muted">{c.meaningJa}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {card.synonyms.length > 0 && (
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>類義語</h3>
          <ul className={styles.pairs}>
            {card.synonyms.map((s, i) => (
              <li key={i}>
                <span className="en" lang="en">
                  ≒ {s.word}
                </span>
                <span className="muted">{s.nuanceJa}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {card.note && (
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>メモ</h3>
          <p className={styles.note}>{card.note}</p>
        </section>
      )}

      {showMeta && (card.tags.length > 0 || card.source) && (
        <footer className={styles.meta}>
          {card.tags.map((t) => (
            <span key={t} className="tag">
              #{t}
            </span>
          ))}
          {card.source && <span className="muted small">出典: {card.source}</span>}
        </footer>
      )}
    </article>
  )
}

/** 例文中の見出し語（活用形を含むおおまかな一致）を強調する */
function HighlightWord({ text, word }: { text: string; word: string }) {
  const w = word.trim()
  if (!w || w.includes(' ')) return <>{text}</>
  // 語尾の e / y を落とした語幹で前方一致させる（negotiate → negotiated, company → companies）
  const stem = w.length > 4 ? w.replace(/(e|y)$/i, '') : w
  const re = new RegExp(`\\b(${escapeRe(stem)}[a-z]*)`, 'gi')
  const parts = text.split(re)
  return (
    <>
      {parts.map((p, i) => (i % 2 === 1 ? <mark key={i}>{p}</mark> : p))}
    </>
  )
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
