'use client';

import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useI18n } from '@/lib/i18n/client';
import { recargarConFormularios } from '@/lib/recuperacion-deploy';

const CADA_MS = 60_000;
const ENTRE_CHEQUEOS_AL_VOLVER_MS = 15_000;

/**
 * "Hay una nueva versión": el aviso de que hubo un deploy mientras la pestaña estaba abierta. Una
 * pestaña vieja puede fallar en cualquier Server Action (los ids cambian con cada build), así que se
 * avisa antes de que pase. "Recargar" guarda lo escrito y lo vuelve a llenar
 * (`src/lib/recuperacion-deploy.ts`).
 *
 * La versión es el `BUILD_ID` de Next que devuelve `/api/version`; la primera respuesta es la de
 * esta pestaña. Mira cada minuto y al volver a la pestaña. En `next dev` la ruta devuelve `null` y
 * el aviso no se prende. Mismo esquema que `NewVersionBanner` de factos-app.
 */
export function AvisoVersionNueva() {
  const { t } = useI18n();
  const [vieja, setVieja] = useState(false);

  useEffect(() => {
    let inicial: string | null = null;
    let ultimo = 0;
    let cortado = false;

    async function revisar() {
      if (cortado) return;
      ultimo = Date.now();
      try {
        const res = await fetch('/api/version', { cache: 'no-store' });
        if (!res.ok) return;
        const { version } = (await res.json()) as { version?: string | null };
        if (cortado || !version) return;
        if (inicial === null) inicial = version;
        else if (version !== inicial) setVieja(true);
      } catch {
        // Sin red o el server reiniciando: se vuelve a mirar en el próximo intervalo.
      }
    }

    revisar();
    const intervalo = setInterval(revisar, CADA_MS);
    const alVolver = () => {
      if (document.visibilityState === 'visible' && Date.now() - ultimo > ENTRE_CHEQUEOS_AL_VOLVER_MS) {
        revisar();
      }
    };
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      cortado = true;
      clearInterval(intervalo);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, []);

  if (!vieja) return null;

  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-[100] flex items-center justify-between gap-4 bg-amber-500 px-4 py-3 text-white shadow-lg"
    >
      <p className="text-sm font-medium">{t.deploy.newVersion}</p>
      <button
        type="button"
        onClick={recargarConFormularios}
        className="inline-flex shrink-0 items-center gap-2 rounded bg-white px-3 py-1.5 text-sm font-semibold text-amber-700 transition-colors hover:bg-amber-50"
      >
        <RefreshCw className="size-4" />
        {t.deploy.reload}
      </button>
    </div>
  );
}
