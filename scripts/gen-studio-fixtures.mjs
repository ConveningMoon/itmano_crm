// Genera las fotos neutras que usan el fixture de los tests de templates y,
// más adelante, las miniaturas del selector.
//
// Por qué generadas y no descargadas: es material que acaba en una página que ve
// el cliente. Una imagen de internet trae una licencia ajena, y una foto de A&J
// sería hardcodear datos de un tenant en el repo (regla dura #4). Generarlas una
// vez cuesta centavos y no tienen dueño.
//
// SE CORRE UNA VEZ. La salida se commitea; no es parte del build ni de los tests.
//   node scripts/gen-studio-fixtures.mjs
//
// Habla con la REST de Gemini directamente en vez de importar
// src/lib/studio/gemini.ts porque este script es .mjs y aquel es TypeScript
// con `server-only`. Son veinte líneas y se ejecuta a mano una vez.

// OBSOLETO (fase 9): dependía de Google AI (GOOGLE_AI_API_KEY) y de
// src/lib/studio/gemini.ts, ya retirados. Las imágenes del Estudio se generan
// con WaveSpeed (src/lib/studio/wavespeed.ts). Los fixtures ya están
// commiteados en public/studio/fixtures/; si hay que regenerarlos, portar este
// script a la REST de WaveSpeed.
console.error('obsoleto: este script usaba Google AI, que se retiró. Usa WaveSpeed (src/lib/studio/wavespeed.ts) para regenerar fixtures.')
process.exit(1)
