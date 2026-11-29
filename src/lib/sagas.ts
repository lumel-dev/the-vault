/**
 * Sagas de películas (lo que TMDB llama "collection": Alien, Indiana Jones, Toy Story). Juntan
 * películas como las temporadas juntan una serie: van una al lado de la otra en el mueble y en la
 * grilla, en orden de estreno, y se puede saber si la tenés completa.
 *
 * Módulo puro: lo usan el server, la cola sin señal y la grilla.
 */
import type { Locale } from "./i18n";
import type { SeriesProgress } from "./seasons";

export interface SagaPart {
  /** El mismo `external_id` de `items` ("movie:348"). */
  id: string;
  /** Año de estreno; nulo si todavía no tiene fecha (anunciada). */
  year: string | null;
  title: Partial<Record<Locale, string>>;
}

export interface Saga {
  name: Partial<Record<Locale, string>>;
  parts: SagaPart[];
}

/** Lo que el browser sabe de las sagas de la colección: de qué saga es cada película, y cada saga. */
export interface SagaCatalog {
  /** `external_id` de la película → id de la saga en TMDB (como texto, por JSON). */
  movies: Record<string, string>;
  sagas: Record<string, Saga>;
}

export const NO_SAGAS: SagaCatalog = { movies: {}, sagas: {} };

/** La saga de una película, si se sabe. */
export function sagaOf(externalId: string | null | undefined, catalog: SagaCatalog | undefined): { id: string; saga: Saga } | null {
  if (!externalId || !catalog) return null;
  const id = catalog.movies[externalId];
  const saga = id ? catalog.sagas[id] : undefined;
  return id && saga ? { id, saga } : null;
}

/**
 * El lugar de una película dentro de su saga: por año de estreno y, con el mismo año, en el orden
 * de TMDB. Sin año en la saga, el del objeto (lo cargado a mano); sin ninguno, al final.
 */
export function partOrder(saga: Saga, externalId: string, fallbackYear?: string): number {
  const index = saga.parts.findIndex((p) => p.id === externalId);
  const year = Number(saga.parts[index]?.year ?? fallbackYear) || 9999;
  return year * 100 + Math.max(index, 0);
}

/** Las películas de la saga que ya se estrenaron, en orden. Una sin fecha todavía no salió. */
export function releasedParts(saga: Saga, today = new Date().getFullYear()): SagaPart[] {
  return saga.parts.filter((p) => p.year && Number(p.year) <= today).sort((a, b) => partOrder(saga, a.id) - partOrder(saga, b.id));
}

/** El nombre de la saga en el idioma de quien mira (o en el otro, si TMDB no lo tiene). */
export function sagaName(saga: Saga, locale: Locale): string {
  return saga.name[locale] ?? Object.values(saga.name)[0] ?? "";
}

export function partTitle(part: SagaPart, locale: Locale): string {
  return part.title[locale] ?? Object.values(part.title)[0] ?? part.id;
}

/**
 * Cuánto tenés de cada saga (por id de saga): qué películas estrenadas están en la colección, en
 * cualquier contenedor. Una saga sin películas estrenadas no aparece.
 */
export function sagaProgress(
  items: readonly { type: string; externalId: string | null }[],
  catalog: SagaCatalog,
  today = new Date().getFullYear(),
): Map<string, SeriesProgress> {
  const owned = new Map<string, Set<string>>();
  for (const i of items) {
    if (i.type !== "movie") continue;
    const found = sagaOf(i.externalId, catalog);
    if (found) owned.set(found.id, (owned.get(found.id) ?? new Set()).add(i.externalId!));
  }
  const out = new Map<string, SeriesProgress>();
  for (const [id, have] of owned) {
    const released = releasedParts(catalog.sagas[id], today);
    if (!released.length) continue;
    const got = released.filter((p) => have.has(p.id)).length;
    out.set(id, { have: got, total: released.length, complete: got === released.length });
  }
  return out;
}
