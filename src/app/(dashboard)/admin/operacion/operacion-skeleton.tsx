import { Skeleton } from '@/components/ui/skeleton'
import { StatCardsSkeleton, ListCardSkeleton } from '@/components/ui/page-skeleton'

// Panel de operación mientras llega: KPIs, rejilla de tarjetas de proveedor con
// sus barras y la tabla de clientes. Lo usan loading.tsx y el Suspense de la página.
export function OperacionSkeleton() {
  return (
    <div aria-busy="true" aria-label="Cargando panel de operación" className="settings-stack">
      <StatCardsSkeleton count={4} />
      <Skeleton w="140px" h={17} r={4} />
      <div className="ops-grid">
        {[...Array(6)].map((_, i) => (
          <div key={i} className="settings-card settings-stack settings-stack-tight">
            <Skeleton w="160px" h={15} r={4} />
            {[...Array(3)].map((__, j) => (
              <div key={j} className="settings-stack settings-stack-tight">
                <div className="settings-inline" style={{ justifyContent: 'space-between' }}>
                  <Skeleton w="110px" h={12} r={3} />
                  <Skeleton w="70px" h={12} r={3} />
                </div>
                <Skeleton w="100%" h={4} r={2} />
              </div>
            ))}
          </div>
        ))}
      </div>
      <Skeleton w="110px" h={17} r={4} />
      <ListCardSkeleton rows={4} />
    </div>
  )
}

// Tarjeta del bot de Telegram (filas etiqueta/valor) y la de conexión personal.
export function TelegramBotSkeleton() {
  return (
    <div aria-busy="true" aria-label="Cargando bot de Telegram" className="settings-stack">
      {[...Array(2)].map((_, i) => (
        <div key={i} className="settings-card settings-stack settings-stack-tight">
          <Skeleton w="160px" h={15} r={4} />
          {[...Array(i === 0 ? 4 : 2)].map((__, j) => (
            <div key={j} className="settings-inline" style={{ justifyContent: 'space-between' }}>
              <Skeleton w="120px" h={12} r={3} />
              <Skeleton w="180px" h={12} r={3} />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

// Archivos huérfanos: tarjeta de totales por bucket y la tabla de archivos.
export function StorageOrphansSkeleton() {
  return (
    <div aria-busy="true" aria-label="Cargando archivos huérfanos" className="settings-stack">
      <div className="settings-card settings-stack settings-stack-tight">
        <div className="settings-inline" style={{ justifyContent: 'space-between' }}>
          <Skeleton w="160px" h={15} r={4} />
          <Skeleton w="190px" h={30} r={8} />
        </div>
        {[...Array(3)].map((_, j) => (
          <div key={j} className="settings-inline" style={{ justifyContent: 'space-between' }}>
            <Skeleton w="120px" h={12} r={3} />
            <Skeleton w="90px" h={12} r={3} />
          </div>
        ))}
      </div>
      <ListCardSkeleton rows={4} />
    </div>
  )
}

// Registros recientes: tres conteos y la tabla de solicitudes abiertas.
export function SignupsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Cargando registros" className="settings-stack">
      {[...Array(3)].map((_, j) => (
        <div key={j} className="settings-inline" style={{ justifyContent: 'space-between' }}>
          <Skeleton w="120px" h={12} r={3} />
          <Skeleton w="40px" h={12} r={3} />
        </div>
      ))}
      <ListCardSkeleton rows={3} />
    </div>
  )
}
