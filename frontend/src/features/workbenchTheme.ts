import { useState } from 'react'

export function useWorkbenchTheme() {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('repobrain.theme') === 'dark' ? 'dark' : 'light' } catch { return 'light' }
  })
  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    try { localStorage.setItem('repobrain.theme', next) } catch { /* optional preference */ }
  }
  return { theme, toggleTheme }
}
