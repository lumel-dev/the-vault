"use client";

import { Check, Plus } from "lucide-react";
import { partTitle, releasedParts, sagaName, type Saga, type SagaPart } from "@/lib/sagas";
import { useI18n } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/**
 * Qué películas de la saga tenés y cuáles te faltan (las que ya se estrenaron), contando toda la
 * colección. Lo mismo que `SeasonsCheck` para las series, pero con títulos: "T3" alcanza para una
 * temporada; para una película no.
 */
export function SagaCheck({
  saga,
  owned,
  current,
  onAdd,
  adding,
}: {
  saga: Saga;
  owned: Set<string>;
  current: string;
  /** Agregar una película que falta, sin pasar por el formulario. */
  onAdd: (part: SagaPart) => void;
  adding: Set<string>;
}) {
  const { t, locale } = useI18n();
  const parts = releasedParts(saga);
  if (!parts.length) return null;
  const missing = parts.filter((p) => !owned.has(p.id));

  return (
    <div className="mt-4">
      <p className="text-xs text-muted-foreground">{sagaName(saga, locale)}</p>
      <p className="text-sm font-semibold">
        {missing.length === 0
          ? t.series.sagaComplete
          : missing.length === 1
            ? t.series.sagaMissingOne(partTitle(missing[0], locale))
            : t.series.sagaMissing(missing.length, parts.length)}
      </p>
      <ul className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-1">
        {parts.map((p) => {
          const has = owned.has(p.id);
          return (
            <li key={p.id} className={cn("group/row flex min-h-6 items-center gap-2 text-xs", p.id === current && "font-semibold")}>
              <span
                aria-hidden
                className={cn(
                  "grid size-4 shrink-0 place-items-center rounded-[3px]",
                  has ? "bg-marker text-on-marker" : "border-2 border-dashed border-marker-red",
                )}
              >
                {has && <Check className="size-3" strokeWidth={3} />}
              </span>
              <span className={cn("min-w-0 flex-1 truncate", !has && "text-marker-red")}>
                {partTitle(p, locale)}
                <span className="sr-only">{has ? t.series.sagaHave : t.series.sagaMissingMark}</span>
              </span>
              {has ? (
                <span className="shrink-0 text-muted-foreground tabular-nums">{p.year}</span>
              ) : (
                // La que falta se agrega desde acá: al pasar el mouse el año deja lugar a "+ Agregar".
                <button
                  type="button"
                  onClick={() => onAdd(p)}
                  disabled={adding.has(p.id)}
                  aria-label={t.series.addMovie(partTitle(p, locale))}
                  title={t.series.addMovie(partTitle(p, locale))}
                  className="flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-muted-foreground tabular-nums transition-colors hover:bg-marker-red hover:text-white focus-visible:bg-marker-red focus-visible:text-white disabled:animate-pulse"
                >
                  <Plus className="hidden size-3 group-hover/row:block group-focus-within/row:block" strokeWidth={3} aria-hidden />
                  <span className="group-hover/row:hidden group-focus-within/row:hidden">{p.year}</span>
                  <span className="hidden font-semibold group-hover/row:inline group-focus-within/row:inline">{t.common.add}</span>
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
