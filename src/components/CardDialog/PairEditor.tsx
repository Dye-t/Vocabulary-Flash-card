import styles from './CardDialog.module.css'

interface Props {
  label: string
  items: [string, string][]
  placeholders: [string, string]
  onChange: (items: [string, string][]) => void
}

/** 「英語 / 日本語」の組を行ごとに編集する */
export function PairEditor({ label, items, placeholders, onChange }: Props) {
  const update = (i: number, j: 0 | 1, value: string) => {
    const next = items.map((p) => [...p] as [string, string])
    next[i][j] = value
    onChange(next)
  }
  return (
    <fieldset className={`field ${styles.pairs}`}>
      <legend className="field-label">{label}</legend>
      {items.map(([a, b], i) => (
        <div key={i} className={styles.pairRow}>
          <input
            className="input en"
            value={a}
            placeholder={placeholders[0]}
            aria-label={`${label} ${i + 1} 英語`}
            onChange={(e) => update(i, 0, e.target.value)}
          />
          <input
            className="input"
            value={b}
            placeholder={placeholders[1]}
            aria-label={`${label} ${i + 1} 日本語`}
            onChange={(e) => update(i, 1, e.target.value)}
          />
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label={`${label} ${i + 1} を削除`}
            onClick={() => onChange(items.filter((_, k) => k !== i))}
          >
            ✕
          </button>
        </div>
      ))}
      <div>
        <button type="button" className="btn btn-sm" onClick={() => onChange([...items, ['', '']])}>
          ＋ 行を追加
        </button>
      </div>
    </fieldset>
  )
}
