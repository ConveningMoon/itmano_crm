import { Suspense, type ReactNode } from 'react'
import { FreshOnNavigation } from '@/components/layout/fresh-on-navigation'
import { OnboardingSection } from './onboarding-section'

// "Configura tu cuenta" va en el layout y no en page.tsx: cambiar de pestaña
// (?tab=) vuelve a renderizar la página pero no el layout. En la página, cada
// cambio de pestaña repetiría las consultas de la tarjeta y la transición de
// DashboardTabs esperaría a que terminaran antes de mostrar la pestaña nueva.
// Al volver desde otra ruta el layout sí se pide de nuevo, así que un paso
// completado en Configuración llega ya marcado.
//
// El layout no espera a nada: la sesión y la base se leen dentro del Suspense.
// Sin fallback aquí porque la tarjeta sólo existe para un owner recién llegado
// y reservarle sitio movería el dashboard de todos los demás; su esqueleto sale
// en cuanto se sabe que toca (OnboardingSection).
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <FreshOnNavigation>
        <Suspense fallback={null}>
          <OnboardingSection />
        </Suspense>
      </FreshOnNavigation>
      {children}
    </>
  )
}
