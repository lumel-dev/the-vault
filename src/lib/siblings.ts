import { partOrder, sagaOf, type SagaCatalog } from "./sagas";

interface Groupable {
  type: string;
  externalId: string | null;
  attributes: Record<string, string>;
}

/**
 * El grupo de un objeto y su lugar dentro del grupo: las temporadas de una serie (mismo
 * `external_id`, por número de temporada), las películas de una saga (por estreno) o, para
 * cualquier otra cosa del catálogo, sus copias (la misma película en DVD y en Blu-ray).
 */
export function groupOf(item: Groupable, sagas?: SagaCatalog): { key: string; order: number } | null {
  if (!item.externalId) return null;
  if (item.type === "movie") {
    const found = sagaOf(item.externalId, sagas);
    if (found) return { key: `saga:${found.id}`, order: partOrder(found.saga, item.externalId, item.attributes.year) };
  }
  return { key: item.externalId, order: Number(item.attributes.season) || 0 };
}

/**
 * Dónde va algo que llega a un mueble donde ya están sus "hermanos" (las otras temporadas de la
 * serie, las otras películas de la saga): al lado de ellos, en su orden. La T2 entra entre la T1 y
 * la T3; "Aliens" entre "Alien" y "Alien 3"; sin uno anterior, antes del primero.
 *
 * Recibe lo que ya hay en el contenedor, en orden, y devuelve el lugar donde insertar; `null`
 * cuando no hay hermanos (entonces va donde iría cualquier cosa: al final).
 */
export function siblingIndex(contents: Groupable[], item: Groupable, sagas?: SagaCatalog): number | null {
  const group = groupOf(item, sagas);
  if (!group) return null;
  let first: number | null = null;
  let after: number | null = null;
  contents.forEach((other, i) => {
    const g = groupOf(other, sagas);
    if (g?.key !== group.key) return;
    if (first === null) first = i;
    if (g.order <= group.order) after = i + 1;
  });
  return after ?? first;
}
