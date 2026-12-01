import { describe, it, expect } from 'vitest'
import sharp from 'sharp'
import { convertImageToWebp, webpBlob } from '@/lib/images/convert'
import { convertImageToWebp as desdePropertyMedia } from '@/lib/services/property-media'

// sharp real: lo que se prueba es lo que acaba en Storage.

function lienzo(width: number, height: number, alpha = 1) {
  return sharp({ create: { width, height, channels: 4, background: { r: 30, g: 90, b: 160, alpha } } })
}

describe('convertImageToWebp', () => {
  it('reduce una foto grande a 1920 px de lado mayor, en WebP, sin deformarla', async () => {
    const jpeg = await lienzo(3000, 2000).jpeg().toBuffer()
    const meta = await sharp(await convertImageToWebp(jpeg)).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.width).toBe(1920)
    expect(meta.height).toBe(1280)
  })

  it('aplica el techo también a una foto vertical', async () => {
    const jpeg = await lienzo(2000, 3000).jpeg().toBuffer()
    const meta = await sharp(await convertImageToWebp(jpeg)).metadata()
    expect(meta.width).toBe(1280)
    expect(meta.height).toBe(1920)
  })

  it('no agranda una imagen chica', async () => {
    const png = await lienzo(800, 600).png().toBuffer()
    const meta = await sharp(await convertImageToWebp(png)).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.width).toBe(800)
    expect(meta.height).toBe(600)
  })

  it('conserva la transparencia (foto de agente recortada)', async () => {
    const png = await lienzo(600, 600, 0.4).png().toBuffer()
    const salida = sharp(await convertImageToWebp(png))
    const meta = await salida.metadata()
    expect(meta.hasAlpha).toBe(true)
    const { isOpaque } = await salida.stats()
    expect(isOpaque).toBe(false)
  })

  it('aplica la orientación EXIF', async () => {
    // Orientación 6: la cámara la guardó apaisada y debe verse vertical.
    const jpeg = await lienzo(400, 200).jpeg().withMetadata({ orientation: 6 }).toBuffer()
    const meta = await sharp(await convertImageToWebp(jpeg)).metadata()
    expect(meta.width).toBe(200)
    expect(meta.height).toBe(400)
  })

  it('acepta un Uint8Array', async () => {
    const png = await lienzo(100, 50).png().toBuffer()
    const meta = await sharp(await convertImageToWebp(new Uint8Array(png))).metadata()
    expect(meta.format).toBe('webp')
  })

  it('rechaza lo que no es una imagen', async () => {
    await expect(convertImageToWebp(Buffer.from('no soy una imagen'))).rejects.toThrow()
  })

  it('property-media sigue exponiendo la misma conversión', () => {
    expect(desdePropertyMedia).toBe(convertImageToWebp)
  })
})

describe('webpBlob', () => {
  it('envuelve los bytes intactos con su tipo', async () => {
    const bytes = Buffer.from([0, 1, 2, 250, 255])
    const blob = webpBlob(bytes)
    expect(blob.type).toBe('image/webp')
    expect(Buffer.from(await blob.arrayBuffer())).toEqual(bytes)
  })
})
