import { sql } from "drizzle-orm";
import {
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { SagaPart } from "../sagas";
import type { StoredSeason } from "../seasons";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  passwordSalt: text("password_salt").notNull(),
  // El idioma de la app para este usuario ("es" o "en"). Ver `src/lib/i18n`.
  locale: text("locale").notNull().default("es"),
  // El último número de inventario entregado. Ver `items.inventoryNumber`.
  inventorySeq: integer("inventory_seq").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Un lugar físico donde están las cosas: un estante, una caja, un mueble. */
export const shelves = pgTable(
  "shelves",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // La forma del contenedor en la vista 3D: "shelf" (estantería abierta), "box" (caja) o
    // "cabinet" (mueble con puertas). Ver `src/lib/containers.ts`.
    kind: text("kind").notNull().default("shelf"),
    // Cuántos estantes tiene (en una caja, siempre 1).
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("shelves_user_name_idx").on(t.userId, t.name)],
);

/**
 * Un sticker: la etiqueta de color que lleva cada objeto (Películas, Series, Anime…). Cada usuario
 * tiene los suyos; arrancan siendo los seis de siempre. `base` es qué clase de objeto es (uno de
 * `ITEM_TYPES`) y decide el catálogo, los campos y la forma en el 3D. Ver `src/lib/stickers.ts`.
 */
export const stickers = pgTable(
  "stickers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    base: text("base").notNull(),
    // Sin nombre = el nombre de su tipo en el idioma del usuario ("Películas" / "Movies").
    name: text("name"),
    // Hex, "#e2412f".
    color: text("color").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("stickers_user_idx").on(t.userId, t.position)],
);

/** Los datos propios de cada tipo (temporada, formato, autor…). Ver `src/lib/item-types.ts`. */
export type ItemAttributes = Record<string, string>;

/**
 * Lo que cambia según el idioma, tal como lo devolvió el catálogo (hoy, TMDB) en cada uno: título,
 * sinopsis, género y tapa (TMDB tiene un póster por idioma). Lo que falta en un idioma se toma de
 * las columnas comunes. Ver `src/lib/localized.ts`.
 */
export interface ItemTranslation {
  name?: string;
  description?: string | null;
  genre?: string | null;
  coverRef?: string | null;
}
export type ItemTranslations = Partial<Record<"es" | "en", ItemTranslation>>;

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Sin estante = "Sin ubicar". Borrar un estante no borra lo que tenía.
    shelfId: uuid("shelf_id").references(() => shelves.id, { onDelete: "set null" }),
    // La clase de objeto (`ITEM_TYPES`): siempre la `base` de su sticker.
    type: text("type").notNull(),
    // Su sticker. Nulo sólo en datos de antes de los stickers propios (la migración 0005 los completa).
    stickerId: uuid("sticker_id").references(() => stickers.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    description: text("description"),
    brand: text("brand"),
    model: text("model"),
    attributes: jsonb("attributes").$type<ItemAttributes>().notNull().default({}),
    translations: jsonb("translations").$type<ItemTranslations>().notNull().default({}),
    // De dónde pedir la tapa (ej. "tmdb" + "/abc.jpg"). Las de catálogo no se guardan; una tapa
    // subida a mano es "upload" + el id de su fila en `covers`.
    coverSource: text("cover_source"),
    coverRef: text("cover_ref"),
    // El registro en la API de origen (ej. "tmdb" + "movie:603").
    externalSource: text("external_source"),
    externalId: text("external_id"),
    // En qué estante del contenedor está (0 = el de arriba).
    // Orden manual de toda la colección del usuario. Ver `reorderItems`.
    position: integer("position").notNull().default(0),
    // Número de inventario correlativo por usuario (N.º 0142), el que va escrito en el lomo.
    // Nunca se reutiliza: borrar el 12 no hace que el próximo sea el 12.
    inventoryNumber: integer("inventory_number").notNull(),
    // Lo que matchea la búsqueda: en minúsculas y sin acentos (`vault_unaccent`, migración 0000).
    searchText: text("search_text").generatedAlwaysAs(
      sql`vault_unaccent(lower(coalesce(name, '') || ' ' || coalesce(brand, '') || ' ' || coalesce(model, '') || ' ' || coalesce(description, '') || ' ' || attributes::text))`,
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("items_user_position_idx").on(t.userId, t.position),
    uniqueIndex("items_user_inventory_idx").on(t.userId, t.inventoryNumber),
    index("items_search_trgm_idx").using("gin", sql`${t.searchText} gin_trgm_ops`),
  ],
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

/**
 * Las tapas subidas a mano, para lo que no está en ningún catálogo (o tiene otra tapa). Llegan
 * achicadas desde el browser (WebP de hasta 800 px de alto, unas decenas de KB) y se sirven desde
 * `/api/tapas/<id>`, sólo a su dueño. Se borran con el objeto o cuando el objeto cambia de tapa.
 */
export const covers = pgTable("covers", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  contentType: text("content_type").notNull(),
  data: bytea("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Las temporadas que tiene cada serie según TMDB, para saber al toque si una serie está completa
 * sin pedirle nada a TMDB al abrir (ni tener señal). No es de ningún usuario: es catálogo, la misma
 * serie vale para todos. `refreshSeriesSeasons` la completa y la vuelve a consultar cada tanto,
 * porque las series que siguen al aire suman temporadas.
 */
export const seriesSeasons = pgTable("series_seasons", {
  // El mismo `external_id` de `items` ("tv:1399").
  externalId: text("external_id").primaryKey(),
  // Sin la temporada 0 (especiales). `year` es el del estreno; nulo si TMDB no lo sabe.
  seasons: jsonb("seasons").$type<StoredSeason[]>().notNull(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * De qué saga es cada película del catálogo (TMDB `belongs_to_collection`). Como `series_seasons`,
 * es catálogo, no de un usuario. `saga_id` nulo = consultada y no es de ninguna saga (así no se
 * vuelve a preguntar en cada apertura).
 */
export const movieSagas = pgTable("movie_sagas", {
  // El `external_id` de `items` ("movie:348").
  externalId: text("external_id").primaryKey(),
  sagaId: integer("saga_id"),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Elenco (y en las series, creación) de cada título de TMDB, para completar los objetos cargados
 * antes de que se guardaran. Catálogo, como `series_seasons`. Lo que vale para buscar está en
 * `items.attributes` (`cast`, `creator`); esta tabla dice qué ya se consultó, y con nulos, que TMDB
 * no tenía nada (así no se vuelve a preguntar en cada apertura).
 */
export const tmdbCredits = pgTable("tmdb_credits", {
  // El `external_id` de `items` ("movie:348", "tv:1399").
  externalId: text("external_id").primaryKey(),
  cast: text("cast"),
  creator: text("creator"),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Cada saga, con sus películas en los dos idiomas. Se vuelve a consultar cada tanto: salen secuelas. */
export const sagas = pgTable("sagas", {
  // El id de la "collection" de TMDB.
  id: integer("id").primaryKey(),
  name: jsonb("name").$type<Partial<Record<"es" | "en", string>>>().notNull(),
  parts: jsonb("parts").$type<SagaPart[]>().notNull(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type Shelf = typeof shelves.$inferSelect;
export type Item = typeof items.$inferSelect;
export type StickerRow = typeof stickers.$inferSelect;
