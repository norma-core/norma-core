import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
// Initialize the shared connection before mounting the app.
import './api/websocket.ts'
import { applyTheme, resolveTheme, ThemeProvider } from './hooks/useTheme'

applyTheme(resolveTheme());

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <App />
  </ThemeProvider>
)
