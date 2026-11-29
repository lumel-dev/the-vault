"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { VaultItem } from "@/lib/queries";
import { NO_SAGAS, sagaOf, sagaProgress, type SagaCatalog } from "@/lib/sagas";
import { seriesProgress, type SeriesProgress, type SeriesSeasons } from "@/lib/seasons";

export type Progress = SeriesProgress & { kind: "series" | "saga" };

interface SeriesValue {
  /** Las temporadas guardadas de cada serie (para la ficha). */
  seasons: SeriesSeasons;
  /** De qué saga es cada película, y cada saga (para la ficha, el orden y el formulario). */
  sagas: SagaCatalog;
  /**
   * Cuánto tenés de la serie o la saga de este objeto; `null` si no es de ninguna o todavía no se
   * sabe.
   */
  progressOf: (item: Pick<VaultItem, "type" | "externalId">) => Progress | null;
}

const Ctx = createContext<SeriesValue>({ seasons: {}, sagas: NO_SAGAS, progressOf: () => null });

/**
 * Qué series y sagas están completas, calculado sobre la colección que se ve (con lo que todavía
 * no subió): agregar la temporada o la película que faltaba la marca completa al instante, también
 * sin señal.
 */
export function SeriesProvider({ items, seasons, sagas, children }: { items: VaultItem[]; seasons: SeriesSeasons; sagas: SagaCatalog; children: ReactNode }) {
  const value = useMemo<SeriesValue>(() => {
    const series = seriesProgress(items, seasons);
    const bySaga = sagaProgress(items, sagas);
    return {
      seasons,
      sagas,
      progressOf: (item) => {
        if (item.type === "series" && item.externalId) {
          const p = series.get(item.externalId);
          return p ? { ...p, kind: "series" } : null;
        }
        if (item.type === "movie") {
          const found = sagaOf(item.externalId, sagas);
          const p = found ? bySaga.get(found.id) : undefined;
          return p ? { ...p, kind: "saga" } : null;
        }
        return null;
      },
    };
  }, [items, seasons, sagas]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSeries(): SeriesValue {
  return useContext(Ctx);
}
