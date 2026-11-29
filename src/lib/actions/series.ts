"use server";

import { eq, isNull, lt, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { requireUserId } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { seriesSeasons } from "@/lib/db/schema";
import { userSeriesIds } from "@/lib/queries";
import { storedSeasons } from "@/lib/seasons";
import { tmdbEnabled, tvSeasons } from "@/lib/tmdb";

/** Cada cuánto se vuelve a preguntar: una serie al aire suma una temporada por año, más o menos. */
const STALE_AFTER = sql`now() - interval '7 days'`;
const BATCH = 12;

/**
 * Consulta en TMDB las temporadas de las series de la colección que no se conocen o que se
 * consultaron hace más de una semana, de a tandas: la app la llama al abrir y mientras
 * `remaining` sea mayor que cero. Lo guardado sirve para todos los usuarios (es catálogo).
 */
export async function refreshSeriesSeasons(): Promise<ActionResult<{ done: number; remaining: number }>> {
  const userId = await requireUserId();
  if (!tmdbEnabled()) return { ok: true, data: { done: 0, remaining: 0 } };

  const mine = userSeriesIds(userId).as("mine");
  const pending = () =>
    db
      .select({ externalId: mine.externalId })
      .from(mine)
      .leftJoin(seriesSeasons, eq(seriesSeasons.externalId, mine.externalId))
      .where(or(isNull(seriesSeasons.externalId), lt(seriesSeasons.checkedAt, STALE_AFTER)));

  const batch = await pending().limit(BATCH);
  let done = 0;
  for (const { externalId } of batch) {
    const tvId = Number(externalId?.slice(3));
    if (!externalId || !Number.isInteger(tvId) || tvId <= 0) continue;
    try {
      // El idioma da igual: sólo se guardan números y años.
      const { seasons } = await tvSeasons(tvId, "es");
      const row = { seasons: storedSeasons(seasons), checkedAt: new Date() };
      await db.insert(seriesSeasons).values({ externalId, ...row }).onConflictDoUpdate({ target: seriesSeasons.externalId, set: row });
      done++;
    } catch (error) {
      // TMDB caído o la serie ya no existe: se reintenta en la próxima apertura, no en esta.
      console.error("[tmdb] temporadas de", externalId, error);
    }
  }
  if (done) revalidatePath("/");
  return { ok: true, data: { done, remaining: (await pending()).length } };
}
