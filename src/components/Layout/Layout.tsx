import { NavLink, Outlet } from 'react-router'
import { modKeyLabel } from '../../hooks/useHotkeys'
import { useCardDialog } from '../CardDialog/context'
import styles from './Layout.module.css'

const NAV = [
  { to: '/', label: '学習', end: true },
  { to: '/cards', label: '単語一覧' },
  { to: '/data', label: 'データ' },
  { to: '/settings', label: '設定' },
]

export function Layout() {
  const { openAdd } = useCardDialog()
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.inner}>
          <NavLink to="/" className={styles.brand}>
            <span className={styles.logo} aria-hidden="true">T</span>
            <span className={styles.brandText}>TOEIC単語帳</span>
          </NavLink>
          <nav className={styles.nav} aria-label="メインメニュー">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <button type="button" className={`btn btn-primary ${styles.add}`} onClick={() => openAdd()} aria-label="単語を追加">
            <span aria-hidden="true">＋</span>
            <span className={styles.addText}>単語を追加</span>
            <kbd className={`pc-only ${styles.addKbd}`}>{modKeyLabel}+K</kbd>
          </button>
        </div>
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  )
}
