"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { VaultItem } from "@/lib/queries";
import { seriesProgress, type SeriesProgress, type SeriesSeasons } from "@/lib/seasons";

interface SeriesValue {
  /** Las temporadas guardadas de cada serie (para la ficha). */
  seasons: SeriesSeasons;
  /** Cuánto tenés de la serie de este objeto; `null` si no es una serie o todavía no se sabe. */
  progressOf: (item: Pick<VaultItem, "type" | "externalId">) => SeriesProgress | null;
}

const Ctx = createContext<SeriesValue>({ seasons: {}, progressOf: () => null });

/**
 * Qué series están completas, calculado sobre la colección que se ve (con lo que todavía no
 * subió): agregar la temporada que faltaba la marca completa al instante, también sin señal.
 */
export function SeriesProvider({ items, seasons, children }: { items: VaultItem[]; seasons: SeriesSeasons; children: ReactNode }) {
  const value = useMemo<SeriesValue>(() => {
    const progress = seriesProgress(items, seasons);
    return {
      seasons,
      progressOf: (item) => (item.type === "series" && item.externalId ? (progress.get(item.externalId) ?? null) : null),
    };
  }, [items, seasons]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSeries(): SeriesValue {
  return useContext(Ctx);
}
