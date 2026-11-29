import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// `test:unit` corre en CI sin credenciales de Supabase. Vitest trata cada ruta
// del script como un FILTRO POR PREFIJO: `tests/ai` también selecciona
// `tests/ai-limits/…`, una suite remota que falla sin base ("supabaseUrl is
// required"). Pasó en la fase 9. Este test impide que un filtro nuevo vuelva a
// alcanzar la carpeta de una suite remota (las que pasan por check:db-targets).

const scripts: Record<string, string> = JSON.parse(readFileSync('package.json', 'utf8')).scripts

function filtersOf(script: string): string[] {
  return script.replace(/^.*?vitest run\s+/, '').split(/\s+/).filter(a => a.startsWith('tests'))
}

const unitFilters = filtersOf(scripts['test:unit'])

// Carpetas de las suites remotas: las de los scripts que exigen check:db-targets.
const remoteDirs = Object.values(scripts)
  .filter(s => s.includes('check:db-targets') && s.includes('vitest run'))
  .flatMap(filtersOf)
  .map(d => d.replace(/\/$/, ''))

describe('alcance de test:unit', () => {
  it('detecta suites remotas que vigilar', () => {
    expect(remoteDirs).toContain('tests/ai-limits')
    expect(remoteDirs.length).toBeGreaterThan(3)
  })

  it('ningún filtro de test:unit selecciona una carpeta de suite remota', () => {
    const choques = unitFilters.flatMap(f => {
      // Un archivo concreto (p. ej. tests/sources/page-link.test.ts) es intencional.
      if (/\.test\.tsx?$/.test(f)) return []
      return remoteDirs
        .filter(r => r.startsWith(f.replace(/\/$/, '')) && (r + '/').startsWith(f.endsWith('/') ? f : f))
        .map(r => `${f} → ${r}`)
    })
    expect(choques).toEqual([])
  })
})
