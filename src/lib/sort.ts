/**
 * Cómo se puede ordenar la colección. "Manual" es el orden que el usuario armó arrastrando (y el
 * que tienen los muebles); los demás ordenan la grilla, o acomodan un contenedor si se aplican.
 */

import { ITEM_TYPE_KEYS } from "./item-types";
import type { SagaCatalog } from "./sagas";
import { groupOf } from "./siblings";

/** Las etiquetas están en el diccionario: `t.sort[clave]`. */
export const SORT_KEYS = ["manual", "name", "genre", "type", "year"] as const;

export type SortKey = (typeof SORT_KEYS)[number];

export function isSortKey(value: unknown): value is SortKey {
  return typeof value === "string" && (SORT_KEYS as readonly string[]).includes(value);
}

interface Sortable {
  name: string;
  type: string;
  attributes: Record<string, string>;
  externalId?: string | null;
}

/** Dónde va un objeto al ordenar por nombre: el nombre que lo ubica y su lugar en su grupo. */
type Anchor = (item: Sortable) => { name: string; order: number };

const ownName: Anchor = (item) => ({ name: sortName(item.name), order: 0 });

/**
 * Las películas de una saga van juntas y en orden de estreno, en el lugar que le toca a la
 * primera que tenés: "Indiana Jones y el templo de la perdición" queda al lado de "Los cazadores
 * del arca perdida" aunque no empiecen igual.
 */
function sagaAnchors(items: Sortable[], sagas: SagaCatalog | undefined): Anchor {
  if (!sagas) return ownName;
  const first = new Map<string, { name: string; order: number }>();
  const groups = new Map<Sortable, { key: string; order: number }>();
  for (const item of items) {
    const g = groupOf({ ...item, externalId: item.externalId ?? null }, sagas);
    if (!g?.key.startsWith("saga:")) continue;
    groups.set(item, g);
    const best = first.get(g.key);
    if (!best || g.order < best.order) first.set(g.key, { name: sortName(item.name), order: g.order });
  }
  if (!groups.size) return ownName;
  return (item) => {
    const g = groups.get(item);
    return g ? { name: first.get(g.key)!.name, order: g.order } : ownName(item);
  };
}

const collator = new Intl.Collator("es", { sensitivity: "base", numeric: true });

// Como en una biblioteca: "El padrino" va con la P y "The Matrix" con la M.
const ARTICLE = /^(el|la|los|las|lo|un|una|unos|unas|the|a|an)\s+/i;

export function sortName(name: string): string {
  return name.trim().replace(ARTICLE, "");
}

function byName(anchor: Anchor = ownName) {
  return (a: Sortable, b: Sortable): number => {
    const x = anchor(a);
    const y = anchor(b);
    return (
      collator.compare(x.name, y.name) ||
      // Las películas de una saga, por estreno.
      x.order - y.order ||
      // Las temporadas de una misma serie, en orden.
      (Number(a.attributes.season) || 0) - (Number(b.attributes.season) || 0) ||
      collator.compare(sortName(a.name), sortName(b.name))
    );
  };
}

/** Lo que falta (sin género, sin año) va al final, no al principio. */
function blankLast(a: string | undefined, b: string | undefined, compare: (x: string, y: string) => number): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return compare(a, b);
}

export function compareBy<T extends Sortable>(key: SortKey, rank?: (item: T) => number, anchor?: Anchor): ((a: T, b: T) => number) | null {
  const named = byName(anchor);
  switch (key) {
    case "name":
      return named;
    case "genre":
      return (a, b) => blankLast(a.attributes.genre, b.attributes.genre, (x, y) => collator.compare(x, y)) || named(a, b);
    case "type":
      // Con stickers propios, por sticker (en el orden del riel); si no, por tipo.
      return rank
        ? (a, b) => rank(a) - rank(b) || named(a, b)
        : (a, b) => ITEM_TYPE_KEYS.indexOf(a.type as never) - ITEM_TYPE_KEYS.indexOf(b.type as never) || named(a, b);
    case "year":
      return (a, b) => blankLast(a.attributes.year, b.attributes.year, (x, y) => Number(x) - Number(y)) || named(a, b);
    default:
      return null;
  }
}

/**
 * Una copia ordenada; con "manual" devuelve la misma lista, en el orden de los muebles. Con
 * `sagas`, las películas de una saga van juntas (ver `sagaAnchors`).
 */
export function sortItems<T extends Sortable>(items: T[], key: SortKey, rank?: (item: T) => number, sagas?: SagaCatalog): T[] {
  const compare = compareBy(key, rank, sagaAnchors(items, sagas));
  return compare ? [...items].sort(compare) : items;
}
