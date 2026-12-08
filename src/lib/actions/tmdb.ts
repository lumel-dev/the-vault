"use server";

import { z } from "zod";
import { requireUserId } from "@/lib/auth/session";
import { messages, type Locale } from "@/lib/i18n";
import { getUserLocale } from "@/lib/i18n/server";
import { movieDetails, sagaMovies, searchTmdb, searchTmdbPeople, tvSeasons, type MovieDetails, type PersonResults, type SagaMovie, type TmdbResult, type TvDetails } from "@/lib/tmdb";
import type { ResultsPage } from "@/lib/results-page";
import type { ActionResult } from "./items";

// Pasan por el server para que el token de TMDB no llegue nunca al browser. Todo se pide en el
// idioma del usuario: es lo que ve en los resultados y lo que se carga en el formulario.

async function run<T>(fn: (locale: Locale) => Promise<T>): Promise<ActionResult<T>> {
  const locale = await getUserLocale(await requireUserId());
  try {
    return { ok: true, data: await fn(locale) };
  } catch (error) {
    console.error("[tmdb]", error);
    return { ok: false, error: messages[locale].errors.tmdb };
  }
}

export async function searchTmdbAction(kind: "movie" | "tv", query: string, offset = 0): Promise<ActionResult<ResultsPage<TmdbResult>>> {
  const k = z.enum(["movie", "tv"]).parse(kind);
  const q = z.string().max(200).parse(query);
  // TMDB no pasa de la página 500 (10.000 resultados).
  const from = z.number().int().min(0).max(9_000).parse(offset);
  return run((locale) => searchTmdb(k, q, locale, from));
}

/** Las películas y series de la persona que coincide con lo buscado (actor, director, creador). */
export async function searchTmdbPeopleAction(query: string, offset = 0): Promise<ActionResult<PersonResults>> {
  const q = z.string().max(200).parse(query);
  const from = z.number().int().min(0).max(9_000).parse(offset);
  return run((locale) => searchTmdbPeople(q, locale, from));
}

export async function tvSeasonsAction(tvId: number): Promise<ActionResult<TvDetails>> {
  const id = z.number().int().positive().parse(tvId);
  return run((locale) => tvSeasons(id, locale));
}

export async function sagaMoviesAction(sagaId: number): Promise<ActionResult<{ name: string; movies: SagaMovie[] }>> {
  const id = z.number().int().positive().parse(sagaId);
  return run((locale) => sagaMovies(id, locale));
}

export async function movieDetailsAction(movieId: number): Promise<ActionResult<MovieDetails>> {
  const id = z.number().int().positive().parse(movieId);
  return run((locale) => movieDetails(id, locale));
}
