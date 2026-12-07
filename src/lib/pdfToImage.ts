import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

// Sisi terpanjang hasil render. Dinaikkan agar teks kecil & garis tipis gambar A1/A0
// tetap terbaca saat di-zoom.
export const PLAN_MAX_DIMENSION = 7000
// Total piksel tetap di bawah batas kanvas iOS (~16,7 juta piksel).
export const PLAN_MAX_PIXELS = 16_000_000

export async function getPdfPageCount(file: File): Promise<number> {
  const task = pdfjsLib.getDocument({ data: await file.arrayBuffer() })
  try {
    return (await task.promise).numPages
  } finally {
    task.destroy()
  }
}

export async function renderPdfPageToBlob(
  file: File,
  pageNumber = 1,
  maxDimension = PLAN_MAX_DIMENSION,
): Promise<Blob> {
  const task = pdfjsLib.getDocument({ data: await file.arrayBuffer() })
  try {
    const pdf = await task.promise
    const page = await pdf.getPage(pageNumber)

    const baseViewport = page.getViewport({ scale: 1 })
    const scale = Math.min(
      maxDimension / Math.max(baseViewport.width, baseViewport.height),
      Math.sqrt(PLAN_MAX_PIXELS / (baseViewport.width * baseViewport.height)),
    )
    const viewport = page.getViewport({ scale })

    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Tidak bisa membuat canvas untuk render PDF')

    // intent: 'print' disables pdf.js's requestAnimationFrame-based render scheduling,
    // which never fires (and hangs the render forever) when the tab isn't visible/focused.
    await page.render({ canvasContext: context, canvas, viewport, intent: 'print' }).promise

    // JPEG: PNG gambar teknik sebesar ini bisa puluhan MB dan melewati batas upload
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95))
    // Lepas memori kanvas besar secepatnya (penting di HP)
    canvas.width = 0
    canvas.height = 0
    if (!blob) throw new Error('Gagal mengonversi halaman PDF menjadi gambar')
    return blob
  } finally {
    task.destroy()
  }
}

export function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
}

// Versi detail denah: halaman PDF dirender jauh lebih besar dari gambar utama, lalu
// dipotong menjadi ubin (tiles) kecil. Viewer hanya memuat ubin yang terlihat saat
// di-zoom, jadi teks kecil tetap tajam tanpa melewati batas kanvas/memori HP.
export const PLAN_DETAIL_MAX_DIMENSION = 14000
export const PLAN_TILE_SIZE = 2048

export interface RenderedTile {
  col: number
  row: number
  blob: Blob
}

export async function renderPdfPageTiles(
  file: File,
  pageNumber: number,
  onTile: (tile: RenderedTile) => Promise<void>,
): Promise<{ width: number; height: number; cols: number; rows: number; tileSize: number }> {
  const task = pdfjsLib.getDocument({ data: await file.arrayBuffer() })
  try {
    const pdf = await task.promise
    const page = await pdf.getPage(pageNumber)
    const base = page.getViewport({ scale: 1 })
    const scale = PLAN_DETAIL_MAX_DIMENSION / Math.max(base.width, base.height)
    const full = page.getViewport({ scale })
    const width = Math.round(full.width)
    const height = Math.round(full.height)
    const tileSize = PLAN_TILE_SIZE
    const cols = Math.ceil(width / tileSize)
    const rows = Math.ceil(height / tileSize)

    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Tidak bisa membuat canvas untuk render PDF')

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const w = Math.min(tileSize, width - col * tileSize)
        const h = Math.min(tileSize, height - row * tileSize)
        canvas.width = w
        canvas.height = h
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, w, h)
        const viewport = page.getViewport({ scale, offsetX: -col * tileSize, offsetY: -row * tileSize })
        await page.render({ canvasContext: context, canvas, viewport, intent: 'print' }).promise
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
        if (!blob) throw new Error('Gagal mengonversi ubin PDF menjadi gambar')
        await onTile({ col, row, blob })
      }
    }
    canvas.width = 0
    canvas.height = 0
    return { width, height, cols, rows, tileSize }
  } finally {
    task.destroy()
  }
}
