import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const SRC = path.resolve(__dirname, '../../src')
const ALLOWED = path.join(SRC, 'lib', 'ai', 'anthropic.ts')

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

describe('cliente de Anthropic', () => {
  it('sólo src/lib/ai/anthropic.ts construye `new Anthropic(`', () => {
    const offenders = walk(SRC)
      .filter(f => f !== ALLOWED)
      .filter(f => readFileSync(f, 'utf8').includes('new Anthropic('))
      .map(f => path.relative(SRC, f))
    expect(offenders).toEqual([])
  })
})
