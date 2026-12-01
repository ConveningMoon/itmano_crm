import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import { clavesPublicas } from "./src/lib/supabase/jwks";
import { redirects } from "./src/lib/routing/redirects";
import { securityHeaders } from "./src/lib/routing/security-headers";

// Host de Supabase Storage, derivado del env en vez de hardcodear el project ref
// — así un cambio de proyecto no deja las imágenes rotas en silencio.
const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
  : undefined;

// Los binarios nativos de sharp, que el trazador de Next NO puede descubrir solo.
//
// sharp carga `@img/sharp-<plataforma>` con un require dinámico, y ese paquete
// abre su libvips (`libvips-cpp.so`) con dlopen desde el propio binario. Un
// dlopen no es un require: ningún trazador de JavaScript puede verlo, así que
// el `.node` viaja al bundle y su `.so` se queda fuera. En producción eso da
// "ERR_DLOPEN_FAILED: libvips-cpp.so.8.18.3: cannot open shared object file" al
// primer uso, con el build en verde y el lockfile correcto.
//
// En Windows no se nota: ahí libvips va dentro del propio paquete de la
// plataforma, así que en local no falta nada y el fallo sólo aparece en Linux.
//
// La lista de rutas de abajo salió de mirar qué `.nft.json` del build mencionan
// `node_modules/sharp/`. Si una ruta nueva empieza a usar sharp, hay que
// añadirla aquí — o fallará igual de silenciosamente.
//
// "Hay que acordarse" no funcionó: newsletters llegó, empezó a usar sharp por
// la portada con IA y nadie añadió sus rutas, así que la sección entera murió
// en producción con el build en verde. Ese cruce lo hace ahora
// `scripts/check-sharp-tracing.mjs`, que corre al final de `npm run build` y
// rompe el build —el de Vercel incluido— en vez de dejar pasar el fallo.
const SHARP_NATIVE = ["./node_modules/@img/**"]

const nextConfig: NextConfig = {
  // Partial Prerendering: el shell de cada ruta (menú, cabecera, skeletons) se
  // prerenderiza en el build y sale del CDN; lo que lee la sesión o la base
  // llega por streaming detrás. Convenciones en docs/agents/architecture.md
  // ("Cache Components").
  cacheComponents: true,
  redirects: async () => redirects,
  // Anti-clickjacking en el CRM y nosniff/referrer en todo; las páginas
  // alojadas siguen siendo incrustables. Detalle en security-headers.ts.
  headers: async () => securityHeaders(),
  poweredByHeader: false,
  cacheLife: {
    // Páginas públicas alojadas (/web, /nl, /hp). Mismo techo que el ISR de
    // 300 s que tenían: lo normal es que las invalide la acción que guarda el
    // cambio, y este plazo sólo cubre lo que cambie fuera del CRM. `expire`
    // no se fija (hereda "nunca" de default): una página poco visitada sirve
    // su copia y se regenera detrás, como hacía el ISR.
    hosted: {
      stale:      300,
      revalidate: 300,
    },
  },
  images: {
    // Sin esto, next/image rechaza cualquier URL remota y toca caer a <img>
    // plano: se sirve el original a tamaño completo, sin WebP ni redimensionado.
    // Las fotos de propiedades son la superficie más pesada del producto Y las
    // que ve el visitante del catálogo público, así que es donde más pesa.
    remotePatterns: supabaseHost
      ? [{ protocol: "https", hostname: supabaseHost, pathname: "/storage/v1/object/public/**" }]
      : [],
    // Vercel guarda cada transformación el MAYOR de dos plazos: el max-age que
    // manda Supabase Storage (3600 s, el default de supabase-js al subir) y
    // este. Con el default, cada foto se volvía a transformar cada hora: más
    // lenta para quien la pedía en ese momento y, en Pro, una transformación y
    // una escritura de caché facturadas cada vez.
    //
    // 31 días es seguro porque toda subida que acaba en next/image usa un path
    // nuevo (`crypto.randomUUID()` en propiedades, logos, portadas de agente,
    // páginas alojadas y newsletters), así que una URL nunca cambia de contenido: reemplazar una
    // foto es otra URL. Si algún día se sube con `upsert: true` a un path fijo
    // y se pinta con next/image, ese path verá la versión vieja hasta 31 días.
    minimumCacheTTL: 2678400,
  },
  // sharp ships a native binary; keep it as a real require() at runtime instead
  // of letting the bundler trace/link it (Turbopack's Windows junction-point
  // creation for it fails outright on some filesystems).
  serverExternalPackages: ["sharp", "puppeteer-core", "@sparticuz/chromium"],
  outputFileTracingIncludes: {
    // El render del Estudio inyecta las fuentes como data URI: los .ttf tienen
    // que viajar en el bundle de ESTA función, y public/ no se traza solo.
    //
    // Y con ellas el Chromium comprimido: `@sparticuz/chromium` guarda su
    // navegador en `bin/*.br` y lo descomprime en /tmp al arrancar, leyéndolo
    // con lambdafs. Eso NO es un require, así que el trazador sólo se lleva los
    // .js del paquete y la función se despliega sin navegador: "The input
    // directory /var/task/node_modules/@sparticuz/chromium/bin does not exist".
    // Mismo mecanismo que el .so de sharp, distinto paquete.
    "/api/studio/render": [
      "./public/studio/fonts/**",
      "./node_modules/@sparticuz/chromium/bin/**",
    ],
    // La server action de /studio/plantillas llama a samplePropsInlined, que lee
    // las fotos de ejemplo de public/studio/fixtures para renderizar la miniatura
    // al guardar. Mismo problema que la línea de arriba: public/ no se traza solo.
    "/studio/plantillas": ["./public/studio/fixtures/**", ...SHARP_NATIVE],
    // Newsletters compone la portada con IA (ai/cover.ts -> finishFreeImage ->
    // sharp), y ese import es de nivel superior en newsletters/actions.ts: el
    // modulo entero carga sharp, asi que TODA action del modulo muere al
    // cargarse si falta el .so — incluida crearSerie, que no toca una imagen.
    // Eso es lo que se vio en produccion: "A server error occurred" antes de
    // llegar al insert, con el build en verde.
    //
    // Las cuatro rutas salen de cruzar los .nft.json del build, igual que el
    // resto. scripts/check-sharp-tracing.mjs hace ahora ese cruce solo.
    "/newsletters": SHARP_NATIVE,
    "/newsletters/[id]": SHARP_NATIVE,
    "/newsletters/nueva": SHARP_NATIVE,
    "/newsletters/serie/[id]": SHARP_NATIVE,
    // El resto de rutas que llaman a sharp. La lista sale de mirar qué
    // .nft.json del build mencionan node_modules/sharp/, no de suponerlo.
    "/admin": SHARP_NATIVE,
    "/properties": SHARP_NATIVE,
    "/properties/[id]": SHARP_NATIVE,
    "/settings": SHARP_NATIVE,
    "/studio": SHARP_NATIVE,
    "/api/properties/media": SHARP_NATIVE,
    // Ruta de imágenes (fase 4): redimensiona con sharp en cada variante nueva.
    // La llave es el prefijo y no "/api/img/[bucket]/[...path]": con los
    // corchetes el glob no casó en el build (los corchetes son una clase de
    // caracteres) y el check de abajo la marcó sin libvips. Las demás rutas
    // dinámicas quedan cubiertas igual, por su prefijo ("/properties", "/sources").
    "/api/img": SHARP_NATIVE,
    // Fase 4: las subidas de newsletters y de páginas alojadas pasan a WebP
    // (src/lib/images/convert.ts). sources/actions.ts la carga con import()
    // dentro de uploadHostedImage, pero el import dinámico también se traza en
    // cada ruta que importa alguna acción suya: /sources, /sources/[slug] y
    // /leads/[id] (/properties/[id] ya está arriba).
    "/api/newsletters/media": SHARP_NATIVE,
    "/sources": SHARP_NATIVE,
    "/sources/[slug]": SHARP_NATIVE,
    "/leads": SHARP_NATIVE,
  },
  experimental: {
    // Sin caché de disco de Turbopack en `next build`. Desde Next 16.3 viene
    // activa y Vercel restaura `.next/cache` del deploy anterior, así que el
    // build arrancaba sobre el CSS ya compilado del anterior.
    //
    // En producción eso sirvió el CSS previo al PR #293 con el markup nuevo: el
    // bundle quedó en 47 KB sin una sola regla de dashboard-ui.css y el CRM
    // entero se veía como texto plano. Se reproduce en local construyendo el
    // commit anterior y encima el nuevo; con `.next/cache` borrado el CSS sale
    // bien (58 KB). Un CSS viejo no rompe el build ni los tipos, y el deploy
    // sale en verde.
    //
    // El coste es un build más lento; el dev server conserva su caché. Si
    // algún día se reactiva, `scripts/check-css-bundle.mjs` (al final de
    // `npm run build`) tiene que seguir en verde en un build sobre caché fría.
    turbopackFileSystemCacheForBuild: false,
    // Cache del router en el cliente. Desde Next 15 `dynamic` viene en 0, así
    // que CADA navegación a una página dinámica —incluido volver atrás a una que
    // se acaba de ver— dispara un round-trip completo al servidor. Todo el CRM es
    // dinámico (lee cookies para el contexto de tenant), así que el default deja
    // el cache apagado en toda la app.
    //
    // 30s es la ventana de ida y vuelta típica (lead → volver a la lista → otro
    // lead) y no arriesga datos viejos: toda mutación pasa por Server Actions que
    // llaman a revalidatePath, y eso invalida este cache al instante. Lo único
    // que puede quedar hasta 30s atrás es un cambio hecho FUERA de esta pestaña.
    staleTimes: {
      dynamic: 30,
      static:  300,
    },
    serverActions: {
      // Default is 1 MB, which silently rejects any Server Action request body
      // above that before our own code runs. Property media uploads validate
      // up to 10 MB per file (see MAX_UPLOAD_BYTES in properties/actions.ts),
      // so the limit here must comfortably exceed that plus multipart overhead.
      bodySizeLimit: "12mb",
    },
  },
};

// Claves públicas de sesión de Supabase para getClaims, escritas en el bundle
// (por qué, en src/lib/supabase/jwks.ts). Salen del NEXT_PUBLIC_SUPABASE_URL
// del propio build, así que un preview lleva las de sandbox y producción las
// suyas sin configurar nada en Vercel.
//
// Si la descarga falla, el build sigue y getClaims las baja en runtime como
// antes: más lento, igual de seguro.
async function jwksDelProyecto(): Promise<string | undefined> {
  // Los workers del build heredan el valor del proceso principal: una sola
  // descarga por build.
  if (process.env.SUPABASE_JWKS) return process.env.SUPABASE_JWKS;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return undefined;
  try {
    const res = await fetch(`${base.replace(/\/+$/, "")}/auth/v1/.well-known/jwks.json`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const keys = clavesPublicas(await res.json());
    if (keys.length === 0) throw new Error("el JWKS no trae claves públicas");
    console.log(`[jwks] claves de sesión en el bundle: ${keys.map((k) => `${k.kid} (${k.alg})`).join(", ")}`);
    return (process.env.SUPABASE_JWKS = JSON.stringify({ keys }));
  } catch (error) {
    console.warn(`[jwks] sin claves en el bundle (${(error as Error).message}); getClaims las descargará en runtime`);
    return undefined;
  }
}

export default async function config(phase: string): Promise<NextConfig> {
  if (phase !== PHASE_PRODUCTION_BUILD && phase !== PHASE_DEVELOPMENT_SERVER) return nextConfig;
  const jwks = await jwksDelProyecto();
  return jwks ? { ...nextConfig, env: { SUPABASE_JWKS: jwks } } : nextConfig;
}
