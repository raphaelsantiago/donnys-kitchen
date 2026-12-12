import { useEffect, useState } from 'react'
import type { MenuItem } from '@donnys/domain'
import { staffConfig } from './staff-auth.js'

export function MenuPhoto({ image, label, featured = false, item }: {
  image: string; label: string; featured?: boolean; item?: MenuItem
}) {
  const [apiUrl, setApiUrl] = useState('')
  useEffect(() => {
    if (item?.photoVersion) void staffConfig().then(config => setApiUrl(config.apiUrl)).catch(() => {})
  }, [item?.photoVersion])
  const source = item?.photoVersion
    ? apiUrl && apiUrl + '/api/menu-images/' + encodeURIComponent(item.id) + '/' + encodeURIComponent(item.photoVersion)
    : image && 'https://images.unsplash.com/photo-' + image + '?auto=format&fit=crop&w=' + (featured ? 1100 : 640) + '&q=82'
  if (!source) return null
  return <div className="photo">
    <img key={source} alt={label} loading={featured ? 'eager' : 'lazy'} width={featured ? 1100 : 640}
      height={featured ? 750 : 460} src={source} onError={event => { event.currentTarget.hidden = true }} />
  </div>
}

export async function prepareMenuPhoto(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error('Choose a JPG, PNG, or WebP photo up to 12 MB.')
  }
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('This browser could not prepare the photo.')
    for (const size of [1000, 800, 640]) {
      const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const encoded = canvas.toDataURL('image/webp', 0.8)
      if (encoded.startsWith('data:image/webp;base64,') && encoded.length <= 273_080) {
        return encoded.slice(encoded.indexOf(',') + 1)
      }
    }
    throw new Error('This photo could not be resized. Try a smaller image.')
  } finally {
    bitmap.close()
  }
}
