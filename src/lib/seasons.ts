/** Lo mínimo de una temporada para saber si salió: su número y el año del estreno. */
export interface StoredSeason {
  n: number;
  year: string | null;
}

/** Las temporadas de cada serie (por `external_id`, "tv:1399"), como las guarda `series_seasons`. */
export type SeriesSeasons = Record<string, StoredSeason[]>;

/**
 * Las temporadas que salieron (sin las que todavía no se estrenaron) y cuáles faltan. Una sin año
 * cuenta como salida: TMDB a veces no tiene la fecha de temporadas viejas.
 */
export function missingSeasons(all: StoredSeason[], owned: Set<number>, today = new Date().getFullYear()): { aired: StoredSeason[]; missing: number[] } {
  const aired = all.filter((s) => !s.year || Number(s.year) <= today);
  return { aired, missing: aired.map((s) => s.n).filter((n) => !owned.has(n)) };
}

/** Lo que se guarda de las temporadas que devuelve TMDB. */
export function storedSeasons(seasons: readonly { seasonNumber: number; year: string | null }[]): StoredSeason[] {
  return seasons.map((s) => ({ n: s.seasonNumber, year: s.year }));
}

export interface SeriesProgress {
  /** Las temporadas salidas que tenés. */
  have: number;
  /** Las temporadas salidas. */
  total: number;
  complete: boolean;
}

/**
 * Cuánto tenés de cada serie: qué temporadas salidas están en la colección (en cualquier
 * contenedor). Sólo las series con su temporada cargada y vinculadas a TMDB; si todavía no se
 * sabe cuántas temporadas tiene, no aparece (mejor no decir nada que decir algo falso).
 */
export function seriesProgress(
  items: readonly { type: string; externalId: string | null; attributes: Record<string, string> }[],
  catalog: SeriesSeasons,
  today = new Date().getFullYear(),
): Map<string, SeriesProgress> {
  const owned = new Map<string, Set<number>>();
  for (const i of items) {
    const n = Number(i.attributes.season);
    if (i.type !== "series" || !i.externalId || !Number.isInteger(n) || n <= 0) continue;
    owned.set(i.externalId, (owned.get(i.externalId) ?? new Set()).add(n));
  }
  const out = new Map<string, SeriesProgress>();
  for (const [id, have] of owned) {
    const seasons = catalog[id];
    if (!seasons) continue;
    const { aired, missing } = missingSeasons(seasons, have, today);
    if (!aired.length) continue;
    out.set(id, { have: aired.length - missing.length, total: aired.length, complete: missing.length === 0 });
  }
  return out;
}
