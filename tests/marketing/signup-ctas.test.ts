import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Los CTA de la web pública llevan al registro autoservicio (fase 8), no al
// formulario de contacto de la landing. Test de fuente: ninguna navegación
// "Empieza…" vuelve a apuntar a #contacto.

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

const NAV = read('src/components/marketing/nav.tsx')
const LANDING = read('src/app/(marketing)/page.tsx')
const PLANES = read('src/app/(marketing)/planes/page.tsx')
const PRICING = read('src/app/(marketing)/planes/pricing-table.tsx')
const LOGIN = read('src/app/(auth)/login/page.tsx')
const TERMINOS = read('src/app/(marketing)/terminos/page.tsx')

/** Enlaces (<Link|a href=...>texto</...>) cuyo texto empieza por "Empieza". */
function empiezaLinks(src: string) {
  return [...src.matchAll(/<(?:Link|a)\b[^>]*?href="([^"]+)"[^>]*>\s*(Empieza[^<]*)</g)].map(m => ({ href: m[1], text: m[2] }))
}

describe('CTA "Empieza…" apuntan a /registro', () => {
  it.each([
    ['nav', NAV, 1],
    ['landing', LANDING, 2],
    ['/planes', PLANES, 2],
  ])('%s: %i enlaces, ninguno a #contacto', (_name, src, count) => {
    const links = empiezaLinks(src)
    expect(links).toHaveLength(count)
    for (const l of links) {
      expect(l.href).toBe('/registro')
      expect(l.href).not.toContain('#contacto')
    }
  })
})

describe('tabla de precios', () => {
  it('genera /registro?plan=<id>&ciclo= para los tres planes con el ciclo del toggle', () => {
    expect(PRICING).toMatch(/\/registro\?plan=\$\{key\}&ciclo=\$\{cycle === 'year' \? 'anual' : 'mensual'\}/)
    expect(PRICING).toMatch(/PLAN_ORDER/)
    for (const id of ['esencial', 'growth', 'partner']) {
      expect(read('src/lib/plans.ts')).toContain(`${id}:`)
    }
  })
})

describe('tabla de precios en pantallas angostas', () => {
  it('los botones Elegir también van en un bloque fuera de la tabla que se desplaza', () => {
    const before = PRICING.split('className="pl-table-wrap"')[0]
    expect(before).toContain('className="pl-cta-stack"')
    expect(before).toContain('Elegir {PLANS[key].label}')
    expect(PRICING.match(/href=\{registroHref\(key\)\}/g)).toHaveLength(2)
    expect(PLANES).toMatch(/@media \(max-width: 720px\)[^}]*\.pl-cta-stack \{ display: flex/)
    // En el mismo bloque se oculta la fila de botones de la tabla: si no, salen dos veces.
    const media = /@media \(max-width: 720px\) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/.exec(PLANES)?.[1] ?? ''
    expect(media).toContain('.pl-cta-stack { display: flex')
    expect(media).toContain('.pl-table tfoot { display: none; }')
  })
})

describe('login y términos', () => {
  it('el login ofrece crear una cuenta', () => {
    expect(LOGIN).toContain('href="/registro"')
  })

  it('términos §3 ya no dice que no hay registro autoservicio', () => {
    expect(TERMINOS.replace(/\s+/g, ' ')).not.toMatch(/no hay registro autoservicio/i)
    expect(TERMINOS.replace(/\s+/g, ' ')).toContain('en app.itmano.com/registro')
  })
})
