import "server-only";

import { and, asc, eq, isNull, like, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { items, seriesSeasons, shelves, stickers } from "@/lib/db/schema";
import type { SeriesSeasons } from "@/lib/seasons";
import { defaultStickers } from "@/lib/stickers";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/**
 * Toda la colección del usuario, en su orden manual. Se manda entera al browser (una colección
 * típica tiene 100 a 500 objetos): la búsqueda y los filtros corren ahí, al instante, y la vista
 * 3D necesita todos los objetos para dibujar los muebles completos.
 */
export async function listItems(userId: string) {
  return db
    .select({
      id: items.id,
      shelfId: items.shelfId,
      type: items.type,
      stickerId: items.stickerId,
      name: items.name,
      description: items.description,
      brand: items.brand,
      model: items.model,
      attributes: items.attributes,
      translations: items.translations,
      coverSource: items.coverSource,
      coverRef: items.coverRef,
      externalSource: items.externalSource,
      externalId: items.externalId,
      position: items.position,
      inventoryNumber: items.inventoryNumber,
    })
    .from(items)
    .where(eq(items.userId, userId))
    .orderBy(asc(items.position), asc(items.createdAt));
}

export type VaultItem = Awaited<ReturnType<typeof listItems>>[number];

/** Las series del usuario vinculadas a TMDB: las que pueden estar completas o no. */
export function userSeriesIds(userId: string) {
  return db
    .selectDistinct({ externalId: items.externalId })
    .from(items)
    .where(and(eq(items.userId, userId), eq(items.type, "series"), eq(items.externalSource, "tmdb"), like(items.externalId, "tv:%")));
}

/** Las temporadas que se saben de las series de la colección (ver `series_seasons`). */
export async function listSeriesSeasons(userId: string): Promise<SeriesSeasons> {
  const rows = await db
    .select({ externalId: seriesSeasons.externalId, seasons: seriesSeasons.seasons })
    .from(seriesSeasons)
    .where(sql`${seriesSeasons.externalId} in (${userSeriesIds(userId)})`);
  return Object.fromEntries(rows.map((r) => [r.externalId, r.seasons]));
}

export async function listShelves(userId: string) {
  const counts = db
    .select({ shelfId: items.shelfId, n: sql<number>`count(*)::int`.as("n") })
    .from(items)
    .where(eq(items.userId, userId))
    .groupBy(items.shelfId)
    .as("counts");

  const rows = await db
    .select({
      id: shelves.id,
      name: shelves.name,
      kind: shelves.kind,
      position: shelves.position,
      count: sql<number>`coalesce(${counts.n}, 0)`,
    })
    .from(shelves)
    .leftJoin(counts, eq(counts.shelfId, shelves.id))
    .where(eq(shelves.userId, userId))
    .orderBy(asc(shelves.position), asc(shelves.name));

  const [unshelved] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(items)
    .where(and(eq(items.userId, userId), isNull(items.shelfId)));

  return { shelves: rows, unshelved: unshelved?.n ?? 0 };
}

export type VaultShelf = Awaited<ReturnType<typeof listShelves>>["shelves"][number];

/**
 * Los stickers del usuario, con cuántos objetos tiene cada uno. Si no tiene ninguno (una cuenta
 * nueva, o borró todos) se le crean los de fábrica: siempre hay al menos uno para cargar algo.
 */
export async function listStickers(userId: string) {
  await ensureStickers(userId);
  const counts = db
    .select({ stickerId: items.stickerId, n: sql<number>`count(*)::int`.as("n") })
    .from(items)
    .where(eq(items.userId, userId))
    .groupBy(items.stickerId)
    .as("counts");
  return db
    .select({
      id: stickers.id,
      base: stickers.base,
      name: stickers.name,
      color: stickers.color,
      position: stickers.position,
      count: sql<number>`coalesce(${counts.n}, 0)`,
    })
    .from(stickers)
    .leftJoin(counts, eq(counts.stickerId, stickers.id))
    .where(eq(stickers.userId, userId))
    .orderBy(asc(stickers.position), asc(stickers.createdAt));
}

export type VaultStickerRow = Awaited<ReturnType<typeof listStickers>>[number];

/** Crea los de fábrica si el usuario no tiene ninguno. El lock evita duplicarlos con dos pestañas. */
export async function ensureStickers(userId: string) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
    const [any] = await tx.select({ id: stickers.id }).from(stickers).where(eq(stickers.userId, userId)).limit(1);
    if (any) return;
    await tx.insert(stickers).values(defaultStickers().map((d) => ({ ...d, userId })));
  });
}
