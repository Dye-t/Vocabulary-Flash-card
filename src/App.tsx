import { HashRouter, Navigate, Route, Routes } from 'react-router'
import { CardDialogProvider } from './components/CardDialog/CardDialogProvider'
import { Layout } from './components/Layout/Layout'
import { ToastProvider } from './components/Toast/Toast'
import { useSettings } from './hooks/useSettings'
import { useApplyTheme } from './hooks/useTheme'
import { DataPage } from './pages/DataPage'
import { ListPage } from './pages/ListPage'
import { SettingsPage } from './pages/SettingsPage'
import { StudyPage } from './pages/StudyPage'

export default function App() {
  const [settings] = useSettings()
  useApplyTheme(settings.theme)

  return (
    // GitHub Pages は SPA の直リンクに対応しないので、URL は #/cards のようにハッシュで持つ
    <HashRouter>
      <ToastProvider>
        <CardDialogProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<StudyPage />} />
              <Route path="cards" element={<ListPage />} />
              <Route path="data" element={<DataPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </CardDialogProvider>
      </ToastProvider>
    </HashRouter>
  )
}
