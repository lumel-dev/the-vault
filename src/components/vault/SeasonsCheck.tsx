"use client";

import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { tvSeasonsAction } from "@/lib/actions/tmdb";
import { missingSeasons, storedSeasons, type StoredSeason } from "@/lib/seasons";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/client";

/** Lo que TMDB dice de cada serie, una vez por sesión: las temporadas no cambian minuto a minuto. */
const cache = new Map<number, Promise<StoredSeason[] | null>>();

function seasonsOf(tvId: number): Promise<StoredSeason[] | null> {
  let hit = cache.get(tvId);
  if (!hit) {
    hit = tvSeasonsAction(tvId).then(
      (res) => (res.ok ? storedSeasons(res.data.seasons) : null),
      () => null,
    );
    cache.set(tvId, hit);
  }
  return hit;
}

/**
 * Qué temporadas de la serie tenés y cuáles te faltan, según TMDB. Cuenta todas las temporadas de
 * la colección (estén en el contenedor que estén), no sólo la que está elegida. Usa lo guardado en
 * `series_seasons` (`known`) y sólo si todavía no está le pregunta a TMDB.
 */
export function SeasonsCheck({
  tvId,
  owned,
  known,
  onAdd,
  adding,
}: {
  tvId: number;
  owned: Set<number>;
  known?: StoredSeason[];
  /** Agregar una temporada que falta, sin pasar por el formulario. */
  onAdd: (season: StoredSeason) => void;
  /** Las que se están agregando (esperando la tapa de TMDB). */
  adding: Set<number>;
}) {
  const [fetched, setState] = useState<{ id: number; seasons: StoredSeason[] | null } | null>(null);
  const { t } = useI18n();
  const state = known ? { id: tvId, seasons: known } : fetched;

  useEffect(() => {
    if (known) return;
    let alive = true;
    void seasonsOf(tvId).then((seasons) => alive && setState({ id: tvId, seasons }));
    return () => {
      alive = false;
    };
  }, [tvId, known]);

  if (!state || state.id !== tvId) return <p className="mt-4 text-xs text-muted-foreground">{t.panel.seasonsLoading}</p>;
  if (!state.seasons) return <p className="mt-4 text-xs text-muted-foreground">{t.panel.seasonsError}</p>;

  const { aired, missing } = missingSeasons(state.seasons, owned);
  if (!aired.length) return null;

  return (
    <div className="mt-4">
      <p className="text-sm font-semibold">
        {missing.length === 0
          ? t.panel.seasonsComplete
          : missing.length === 1
            ? t.panel.seasonsMissingOne(missing[0])
            : t.panel.seasonsMissing(missing.length, aired.length)}
      </p>
      <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={t.panel.seasons}>
        {aired.map((s) => {
          const has = owned.has(s.n);
          const title = `${t.season(String(s.n))}${s.year ? ` (${s.year})` : ""}${has ? "" : t.panel.seasonMissingTitle}`;
          const chip = "grid h-7 min-w-9 place-items-center rounded px-1.5 text-xs font-semibold tabular-nums";
          if (has) {
            return (
              <li key={s.n} title={title} className={cn(chip, "bg-marker text-on-marker")}>
                <span>
                  {t.seasonShort(s.n)}
                  <span className="sr-only">{t.panel.seasonHave}</span>
                </span>
              </li>
            );
          }
          // La que falta se agrega desde acá: al pasar el mouse (o al enfocarla) aparece el "+".
          return (
            <li key={s.n}>
              <button
                type="button"
                onClick={() => onAdd(s)}
                disabled={adding.has(s.n)}
                title={t.panel.addSeason(s.n)}
                aria-label={`${title}. ${t.panel.addSeason(s.n)}`}
                className={cn(
                  chip,
                  "group/add flex gap-0.5 border-2 border-dashed border-marker-red text-marker-red transition-colors hover:border-solid hover:bg-marker-red hover:text-white focus-visible:border-solid focus-visible:bg-marker-red focus-visible:text-white disabled:animate-pulse",
                )}
              >
                <Plus className="hidden size-3 group-hover/add:block group-focus-visible/add:block" strokeWidth={3} aria-hidden />
                {t.seasonShort(s.n)}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
