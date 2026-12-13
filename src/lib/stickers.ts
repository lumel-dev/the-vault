/**
 * Los stickers: la etiqueta de color de cada objeto. Cada usuario tiene los suyos (tabla
 * `stickers`); arrancan siendo uno por tipo, con estos colores. Un sticker tiene nombre, color y
 * `base`: qué clase de objeto es (`ITEM_TYPES`), que decide catálogo, campos y forma en el 3D.
 *
 * Sin dependencias del server ni de React: lo usan las actions, la escena y la interfaz.
 */

import { messages } from "./i18n";
import type { Messages } from "./i18n";
import { ITEM_TYPE_KEYS, type ItemType } from "./item-types";
import { normalize } from "./search";

export interface VaultSticker {
  id: string;
  base: string;
  /** `null` en los de fábrica que no se renombraron: se muestran con el nombre de su tipo. */
  name: string | null;
  color: string;
  position: number;
}

export const DEFAULT_COLORS: Record<ItemType, string> = {
  movie: "#e2412f",
  series: "#2f6fd6",
  book: "#3aa35a",
  music: "#f2c230",
  game: "#ef7d22",
  other: "#8b8f96",
};

/** Los colores que ofrece el selector: los de librería de siempre y algunos más. */
export const STICKER_PALETTE = [
  "#e2412f",
  "#ef7d22",
  "#f2c230",
  "#3aa35a",
  "#1f8a86",
  "#2f6fd6",
  "#6a4fc9",
  "#d4498f",
  "#8a5a3b",
  "#1c1b19",
  "#8b8f96",
  "#f4f2ec",
] as const;

export function defaultStickers(): { base: ItemType; color: string; position: number }[] {
  return ITEM_TYPE_KEYS.map((base, position) => ({ base, color: DEFAULT_COLORS[base], position }));
}

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

/**
 * El nombre que se muestra. Los de fábrica sin renombrar usan el de su tipo: en plural en el riel
 * ("Películas") y en singular al hablar de un objeto ("Película").
 */
export function stickerLabel(sticker: Pick<VaultSticker, "name" | "base">, t: Messages, one = false): string {
  if (sticker.name) return sticker.name;
  const type = t.types[sticker.base as ItemType] ?? t.types.other;
  return one ? type.label : type.plural;
}

/**
 * El sticker de un objeto. Si el suyo no está (datos viejos), el primero de su tipo, y si tampoco,
 * uno gris con el nombre del tipo: nunca falla al dibujar.
 */
export function stickerFor(
  item: { stickerId: string | null; type: string },
  stickers: VaultSticker[],
): VaultSticker {
  return (
    stickers.find((s) => s.id === item.stickerId) ??
    stickers.find((s) => s.base === item.type) ?? {
      id: "",
      base: item.type,
      name: null,
      color: DEFAULT_COLORS[item.type as ItemType] ?? DEFAULT_COLORS.other,
      position: 999,
    }
  );
}

/** El nombre comparable: sin acentos, minúsculas ni espacios de más. */
function nameKey(name: string): string {
  return normalize(name).replace(/\s+/g, " ").trim();
}

/**
 * Los nombres con que puede llamarse un sticker al buscarle estante: el que le pusiste, o —en los
 * de fábrica, que no tienen nombre propio— el del tipo en los dos idiomas, en singular y en plural
 * ("Películas", "Película", "Movies", "Movie"), porque el nombre que se ve depende del idioma.
 */
function stickerNames(sticker: Pick<VaultSticker, "name" | "base">): string[] {
  if (sticker.name) return [sticker.name];
  const base = (ITEM_TYPE_KEYS as readonly string[]).includes(sticker.base) ? (sticker.base as ItemType) : "other";
  return Object.values(messages).flatMap((m) => [m.types[base].plural, m.types[base].label]);
}

/**
 * El estante que se llama como el sticker ("Películas" → el contenedor "peliculas"), o `null`. La
 * comparación ignora acentos, mayúsculas y espacios de más; si hay dos con el mismo nombre gana el
 * primero de la lista (el orden de la sidebar).
 */
export function shelfForSticker<T extends { id: string; name: string }>(
  sticker: Pick<VaultSticker, "name" | "base">,
  shelves: T[],
): T | null {
  const wanted = new Set(stickerNames(sticker).map(nameKey));
  return shelves.find((s) => wanted.has(nameKey(s.name))) ?? null;
}
