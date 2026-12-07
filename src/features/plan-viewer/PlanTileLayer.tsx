import { useEffect, useState, type RefObject } from 'react'
import type { PlanTiles } from '../../types/models'

interface Props {
  tiles: PlanTiles
  // Lebar gambar utama (piksel); ubin baru dipakai saat zoom melebihi ketajamannya
  baseWidth: number
  containerRef: RefObject<HTMLDivElement | null>
  viewportRef: RefObject<HTMLElement | null>
  zoomScale: number
}

interface Visible {
  col0: number
  col1: number
  row0: number
  row1: number
}

// Menampilkan ubin resolusi tinggi hanya untuk area yang terlihat, di atas gambar utama.
export default function PlanTileLayer({ tiles, baseWidth, containerRef, viewportRef, zoomScale }: Props) {
  const [visible, setVisible] = useState<Visible | null>(null)
  // Ubin yang pernah dimuat tetap dipasang supaya tidak berkedip saat digeser
  const [loaded, setLoaded] = useState<Set<number>>(() => new Set())

  useEffect(() => {
    setLoaded(new Set())
  }, [tiles])

  useEffect(() => {
    const update = () => {
      const container = containerRef.current
      if (!container) return
      const rect = container.getBoundingClientRect()
      const screenPxPerImagePx = (rect.width * window.devicePixelRatio) / baseWidth
      // Gambar utama masih cukup tajam pada zoom ini
      if (screenPxPerImagePx <= 1.15 || rect.width === 0) {
        setVisible(null)
        return
      }
      const view = viewportRef.current?.getBoundingClientRect() ?? {
        left: 0,
        top: 0,
        right: window.innerWidth,
        bottom: window.innerHeight,
      }
      const fx0 = Math.max(0, (view.left - rect.left) / rect.width)
      const fx1 = Math.min(1, (view.right - rect.left) / rect.width)
      const fy0 = Math.max(0, (view.top - rect.top) / rect.height)
      const fy1 = Math.min(1, (view.bottom - rect.top) / rect.height)
      if (fx1 <= fx0 || fy1 <= fy0) {
        setVisible(null)
        return
      }
      const { width, height, tileSize, cols, rows } = tiles
      setVisible({
        col0: Math.max(0, Math.floor((fx0 * width) / tileSize)),
        col1: Math.min(cols - 1, Math.floor((fx1 * width - 1) / tileSize)),
        row0: Math.max(0, Math.floor((fy0 * height) / tileSize)),
        row1: Math.min(rows - 1, Math.floor((fy1 * height - 1) / tileSize)),
      })
    }
    // Tunggu gerakan zoom/geser berhenti sebentar sebelum memuat ubin
    let timer = window.setTimeout(update, 150)
    const schedule = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(update, 250)
    }
    const events = ['resize', 'pointerup', 'touchend', 'wheel', 'mouseup'] as const
    for (const e of events) window.addEventListener(e, schedule, { passive: true })
    return () => {
      window.clearTimeout(timer)
      for (const e of events) window.removeEventListener(e, schedule)
    }
  }, [tiles, baseWidth, zoomScale, containerRef, viewportRef])

  useEffect(() => {
    if (!visible) return
    setLoaded((prev) => {
      let changed = false
      const next = new Set(prev)
      for (let r = visible.row0; r <= visible.row1; r++) {
        for (let c = visible.col0; c <= visible.col1; c++) {
          const i = r * tiles.cols + c
          if (!next.has(i)) {
            next.add(i)
            changed = true
          }
        }
      }
      // Batasi memori: kalau terlalu banyak, simpan hanya yang terlihat sekarang
      if (next.size > 40) {
        const only = new Set<number>()
        for (let r = visible.row0; r <= visible.row1; r++)
          for (let c = visible.col0; c <= visible.col1; c++) only.add(r * tiles.cols + c)
        return only
      }
      return changed ? next : prev
    })
  }, [visible, tiles.cols])

  if (!visible || zoomScale <= 1) return null

  return (
    <div className="pointer-events-none absolute inset-0 select-none">
      {[...loaded].map((i) => {
        const col = i % tiles.cols
        const row = Math.floor(i / tiles.cols)
        const x = col * tiles.tileSize
        const y = row * tiles.tileSize
        const w = Math.min(tiles.tileSize, tiles.width - x)
        const h = Math.min(tiles.tileSize, tiles.height - y)
        return (
          <img
            key={i}
            src={tiles.urls[i]}
            alt=""
            draggable={false}
            className="absolute max-w-none"
            style={{
              left: `${(x / tiles.width) * 100}%`,
              top: `${(y / tiles.height) * 100}%`,
              width: `${(w / tiles.width) * 100}%`,
              height: `${(h / tiles.height) * 100}%`,
            }}
          />
        )
      })}
    </div>
  )
}
