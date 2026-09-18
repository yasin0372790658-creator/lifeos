import { useEffect, useRef, useState } from 'react'

// Loads initial state from localStorage (falling back to `initial`), then
// persists every change — so page data actually survives reloads and can be
// captured by the sync snapshot (src/lib/sync.ts).
export function usePersistedState<T>(key: string, initial: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [state, setState] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      if (raw != null) return JSON.parse(raw) as T
    } catch { /* ignore */ }
    return initial
  })

  // Skip the very first write (we just loaded from storage)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    try {
      localStorage.setItem(key, JSON.stringify(state))
    } catch { /* ignore */ }
  }, [key, state])

  return [state, setState]
}
