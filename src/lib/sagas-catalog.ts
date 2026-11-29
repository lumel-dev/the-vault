import "server-only";

import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { movieSagas, sagas } from "@/lib/db/schema";
import { movieSagaId, tmdbEnabled, tmdbSaga } from "@/lib/tmdb";

/** Guarda una saga entera (sus películas en los dos idiomas). */
export async function saveSaga(id: number): Promise<void> {
  const saga = await tmdbSaga(id);
  const row = { name: saga.name, parts: saga.parts, checkedAt: new Date() };
  await db.insert(sagas).values({ id, ...row }).onConflictDoUpdate({ target: sagas.id, set: row });
}

/**
 * Averigua de qué saga es una película y la guarda (y la saga, si todavía no se conocía). Tira si
 * TMDB falla: quien la llama decide si eso importa.
 */
export async function learnMovieSaga(externalId: string): Promise<void> {
  const movieId = Number(/^movie:(\d+)$/.exec(externalId)?.[1]);
  if (!movieId) return;
  const sagaId = await movieSagaId(movieId);
  if (sagaId) {
    const [known] = await db.select({ id: sagas.id }).from(sagas).where(eq(sagas.id, sagaId)).limit(1);
    if (!known) await saveSaga(sagaId);
  }
  const row = { sagaId, checkedAt: new Date() };
  await db.insert(movieSagas).values({ externalId, ...row }).onConflictDoUpdate({ target: movieSagas.externalId, set: row });
}

/**
 * Para una película que se está cargando: si todavía no se sabe su saga, la consulta, así llega al
 * mueble al lado de las otras. Sin TMDB (o sin señal en el server) no frena la carga.
 */
export async function ensureMovieSaga(externalId: string | null | undefined): Promise<void> {
  if (!externalId?.startsWith("movie:") || !tmdbEnabled()) return;
  const [known] = await db.select({ id: movieSagas.externalId }).from(movieSagas).where(eq(movieSagas.externalId, externalId)).limit(1);
  if (known) return;
  try {
    await learnMovieSaga(externalId);
  } catch (error) {
    console.error("[tmdb] saga de", externalId, error);
  }
}
