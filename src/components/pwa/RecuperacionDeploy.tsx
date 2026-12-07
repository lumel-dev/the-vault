'use client';

import { useEffect, useState } from 'react';
import { History, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n/client';
import { instalarDeteccionActionVieja, restaurarFormularios } from '@/lib/recuperacion-deploy';

const VISIBLE_MS = 8_000;

/**
 * Va una vez en el root layout. Instala la detección de Server Actions de un build anterior (que
 * recarga guardando lo escrito) y, si la página viene de esa recarga, vuelve a llenar los campos y
 * lo avisa. Ver `src/lib/recuperacion-deploy.ts`.
 */
export function RecuperacionDeploy() {
  const { t } = useI18n();
  const [restaurados, setRestaurados] = useState(0);

  useEffect(() => {
    instalarDeteccionActionVieja();
    return restaurarFormularios(setRestaurados);
  }, []);

  useEffect(() => {
    if (restaurados === 0) return;
    const t = setTimeout(() => setRestaurados(0), VISIBLE_MS);
    return () => clearTimeout(t);
  }, [restaurados]);

  if (restaurados === 0) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-4 z-[60] mx-auto flex max-w-md items-start gap-3 rounded-lg border bg-card p-4 text-card-foreground shadow-lg"
    >
      <History className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <p className="text-sm">{t.deploy.restored}</p>
      <button
        type="button"
        onClick={() => setRestaurados(0)}
        aria-label={t.common.close}
        className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
