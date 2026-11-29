"use server";

import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { requireUserId } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { movieSagas, sagas } from "@/lib/db/schema";
import { userMovieIds } from "@/lib/queries";
import { learnMovieSaga, saveSaga } from "@/lib/sagas-catalog";
import { tmdbEnabled } from "@/lib/tmdb";

/** Que una película sea de una saga casi no cambia; que la saga sume una secuela, sí. */
const MOVIE_STALE = sql`now() - interval '30 days'`;
const SAGA_STALE = sql`now() - interval '7 days'`;
const MOVIES_PER_BATCH = 10;
const SAGAS_PER_BATCH = 4;

/**
 * Averigua en TMDB de qué saga es cada película de la colección y trae cada saga, de a tandas,
 * como `refreshSeriesSeasons`: la app la llama al abrir y mientras `remaining` sea mayor que cero.
 * Lo guardado sirve para todos los usuarios (es catálogo).
 */
export async function refreshSagas(): Promise<ActionResult<{ done: number; remaining: number }>> {
  const userId = await requireUserId();
  if (!tmdbEnabled()) return { ok: true, data: { done: 0, remaining: 0 } };

  const mine = userMovieIds(userId).as("mine");
  const pendingMovies = () =>
    db
      .select({ externalId: mine.externalId })
      .from(mine)
      .leftJoin(movieSagas, eq(movieSagas.externalId, mine.externalId))
      .where(or(isNull(movieSagas.externalId), lt(movieSagas.checkedAt, MOVIE_STALE)));
  const staleSagas = () =>
    db
      .selectDistinct({ id: sagas.id })
      .from(sagas)
      .innerJoin(movieSagas, eq(movieSagas.sagaId, sagas.id))
      .where(and(inArray(movieSagas.externalId, userMovieIds(userId)), lt(sagas.checkedAt, SAGA_STALE)));

  let done = 0;
  for (const { externalId } of await pendingMovies().limit(MOVIES_PER_BATCH)) {
    try {
      await learnMovieSaga(externalId!);
      done++;
    } catch (error) {
      // TMDB caído o la película ya no existe: se reintenta en la próxima apertura.
      console.error("[tmdb] saga de", externalId, error);
    }
  }
  for (const { id } of await staleSagas().limit(SAGAS_PER_BATCH)) {
    try {
      await saveSaga(id);
      done++;
    } catch (error) {
      console.error("[tmdb] saga", id, error);
    }
  }
  if (done) revalidatePath("/");
  const remaining = (await pendingMovies()).length + (await staleSagas()).length;
  return { ok: true, data: { done, remaining } };
}
