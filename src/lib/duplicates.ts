/**
 * Que no se cargue dos veces lo mismo. Módulo puro: lo usan el formulario, la cola sin señal y el
 * server, con la misma regla.
 *
 * Dos objetos son el mismo si son del mismo tipo (y, en una serie, de la misma temporada) y:
 * - los dos salieron de un catálogo (TMDB, Open Library, MusicBrainz): mismo id ahí. Dos "Dune"
 *   con distinto id de TMDB son dos películas distintas;
 * - alguno se cargó a mano: el mismo nombre, sin importar mayúsculas, acentos ni espacios, en
 *   cualquiera de los idiomas guardados ("Tiempos violentos" y "Pulp Fiction" son la misma).
 */
import type { ItemTranslations } from "@/lib/db/schema";
import { normalize } from "@/lib/search";

export interface DuplicateCandidate {
  type: string;
  name: string;
  externalId?: string | null;
  attributes: Record<string, unknown>;
  translations?: ItemTranslations | null;
}

function season(attributes: Record<string, unknown>): string {
  const s = attributes.season;
  return s === undefined || s === null ? "" : String(Number(s) || String(s).trim());
}

function names(item: DuplicateCandidate): Set<string> {
  const all = [item.name, ...Object.values(item.translations ?? {}).map((tr) => tr?.name)];
  return new Set(all.filter((n): n is string => Boolean(n?.trim())).map((n) => normalize(n).replace(/\s+/g, " ").trim()));
}

export function isSameThing(a: DuplicateCandidate, b: DuplicateCandidate): boolean {
  if (a.type !== b.type || season(a.attributes) !== season(b.attributes)) return false;
  if (a.externalId && b.externalId) return a.externalId === b.externalId;
  const theirs = names(b);
  for (const n of names(a)) if (theirs.has(n)) return true;
  return false;
}

/** El objeto que ya está y es lo mismo que `candidate` (salvo `exceptId`, el que se edita). */
export function findDuplicate<T extends DuplicateCandidate & { id: string }>(candidate: DuplicateCandidate, items: readonly T[], exceptId?: string): T | null {
  return items.find((i) => i.id !== exceptId && isSameThing(candidate, i)) ?? null;
}
