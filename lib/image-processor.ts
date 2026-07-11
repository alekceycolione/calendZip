import sharp from 'sharp'

export type ImagemProcessada = {
  thumbnail: Buffer
  original: Buffer
  mimeType: string
  nomeArquivo: string
  width: number
  height: number
  bytesOriginais: number
}

const MAX_WIDTH = 1200
const MAX_HEIGHT = 900
const JPEG_QUALITY = 80
const REQUEST_TIMEOUT_MS = 15000

function detectarMimeTipo(buffer: Buffer, url: string): string {
  if (buffer.length >= 8) {
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
      return 'image/png'
    }
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'image/jpeg'
    }
    if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
      return 'image/gif'
    }
    if (
      buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
      buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50
    ) {
      return 'image/webp'
    }
  }
  if (url.toLowerCase().endsWith('.png')) return 'image/png'
  if (url.toLowerCase().endsWith('.webp')) return 'image/webp'
  return 'image/jpeg'
}

function extrairNomeArquivo(url: string, mimeType: string): string {
  try {
    const pathname = new URL(url).pathname
    const basename = pathname.split('/').pop() || 'imagem'
    return decodeURIComponent(basename)
  } catch {
    const ext = mimeType.split('/')[1] || 'jpg'
    return `imagem.${ext}`
  }
}

export async function processarImagem(url: string): Promise<ImagemProcessada | null> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    const res = await fetch(url, { signal: controller.signal })
    clearTimeout(timeout)
    if (!res.ok) return null

    const arrayBuffer = await res.arrayBuffer()
    const original = Buffer.from(arrayBuffer)

    const metadata = await sharp(original).metadata()
    if (!metadata.width || !metadata.height) return null

    const mimeType = detectarMimeTipo(original, url)

    const thumbnail = await sharp(original)
      .resize({ width: MAX_WIDTH, height: MAX_HEIGHT, fit: 'cover', position: 'center' })
      .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
      .toBuffer()

    return {
      thumbnail,
      original,
      mimeType,
      nomeArquivo: extrairNomeArquivo(url, mimeType),
      width: metadata.width,
      height: metadata.height,
      bytesOriginais: original.length,
    }
  } catch {
    return null
  }
}

export async function processarImagensEmLote(
  urls: string[],
  concurrency = 5
): Promise<Array<ImagemProcessada | null>> {
  const results: Array<ImagemProcessada | null> = new Array(urls.length).fill(null)
  let cursor = 0

  async function worker() {
    while (cursor < urls.length) {
      const i = cursor++
      results[i] = await processarImagem(urls[i])
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, urls.length) }, () => worker())
  await Promise.all(workers)
  return results
}
