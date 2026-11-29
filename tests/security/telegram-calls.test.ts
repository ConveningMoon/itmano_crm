// Toda llamada a la API de Telegram pasa por src/lib/services/telegram.ts, que
// nunca registra la URL con el token. Si falla, mueve la llamada a ese servicio.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const SRC = join(process.cwd(), 'src')

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

describe('llamadas a Telegram', () => {
  it('sólo src/lib/services/telegram.ts menciona api.telegram.org', () => {
    const ofensores = walk(SRC)
      .map(abs => ({ path: relative(process.cwd(), abs).split(sep).join('/'), text: readFileSync(abs, 'utf8') }))
      .filter(f => f.path !== 'src/lib/services/telegram.ts')
      .filter(f => f.text.includes('api.telegram.org'))
      .map(f => f.path)
    expect(ofensores).toEqual([])
  })
})
