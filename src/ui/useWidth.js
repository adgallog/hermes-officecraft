import { useLayoutEffect, useState } from 'react'

/** Content width of an element, measured; 0 until the first measure. No timer: a ResizeObserver, disconnected on unmount. */
export function useWidth(ref) {
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver !== 'function') return undefined
    const ro = new ResizeObserver(entries => {
      const r = entries[0]?.contentRect
      if (r) setW(prev => (prev === Math.floor(r.width) ? prev : Math.floor(r.width)))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return w
}
