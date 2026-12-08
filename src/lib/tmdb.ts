/**
 * Cliente mínimo de TMDB (themoviedb.org): buscar películas y series, las temporadas de una serie,
 * la dirección de una película y los datos de un título en cada idioma de la app. Se usa sólo del
 * lado del server: el token no llega al browser.
 *
 * Cada pedido va en un idioma (`es-MX` o `en-US`, ver `TMDB_LANGUAGE` en `src/lib/i18n`): la
 * búsqueda en el del usuario, y al guardar algo se piden los dos para poder mostrarlo en cualquiera.
 *
 * Sin `TMDB_API_TOKEN` (el "API Read Access Token" de la cuenta de TMDB) la búsqueda queda
 * deshabilitada y los objetos se cargan a mano, con la tapa genérica.
 */

import type { ItemTranslations } from "@/lib/db/schema";
import type { Saga } from "@/lib/sagas";
import { emptyPage, PAGE_SIZE, type ResultsPage } from "@/lib/results-page";
import { LOCALES, TMDB_LANGUAGE, type Locale } from "@/lib/i18n";
import { matcher, normalize } from "@/lib/search";

const BASE = "https://api.themoviedb.org/3";

export function tmdbEnabled(): boolean {
  return Boolean(process.env.TMDB_API_TOKEN);
}

async function tmdbGet<T>(path: string, locale: Locale, params: Record<string, string> = {}): Promise<T> {
  const token = process.env.TMDB_API_TOKEN;
  if (!token) throw new Error("TMDB no está configurado (falta TMDB_API_TOKEN).");
  const url = new URL(BASE + path);
  url.searchParams.set("language", TMDB_LANGUAGE[locale]);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    // Los datos de una película no cambian de un minuto a otro.
    next: { revalidate: 60 * 60 * 24 },
  });
  if (!res.ok) throw new Error(`TMDB respondió ${res.status} en ${path}`);
  return (await res.json()) as T;
}

export interface TmdbResult {
  kind: "movie" | "tv";
  id: number;
  title: string;
  originalTitle: string | null;
  year: string | null;
  overview: string | null;
  posterPath: string | null;
}

interface RawSearchItem {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  overview?: string;
  poster_path?: string | null;
}

function yearOf(date: string | undefined): string | null {
  return date && /^\d{4}/.test(date) ? date.slice(0, 4) : null;
}

export function mapSearchItem(kind: "movie" | "tv", raw: RawSearchItem): TmdbResult {
  const title = (kind === "movie" ? raw.title : raw.name) ?? raw.title ?? raw.name ?? "";
  const original = (kind === "movie" ? raw.original_title : raw.original_name) ?? null;
  return {
    kind,
    id: raw.id,
    title,
    originalTitle: original && original !== title ? original : null,
    year: yearOf(kind === "movie" ? raw.release_date : raw.first_air_date),
    overview: raw.overview?.trim() || null,
    posterPath: raw.poster_path ?? null,
  };
}

/** TMDB devuelve las búsquedas de a 20 y no acepta otro tamaño. */
const TMDB_PAGE = 20;

/**
 * Busca de a `PAGE_SIZE` desde `offset` ("Ver más" pide la tanda siguiente). Como las páginas de
 * TMDB son de 20, una tanda puede caer entre dos: se piden las dos y se corta lo que corresponde.
 */
export async function searchTmdb(kind: "movie" | "tv", query: string, locale: Locale, offset = 0): Promise<ResultsPage<TmdbResult>> {
  const q = query.trim();
  if (!q) return emptyPage;
  const first = Math.floor(offset / TMDB_PAGE) + 1;
  const last = Math.floor((offset + PAGE_SIZE - 1) / TMDB_PAGE) + 1;
  const page = (n: number) =>
    tmdbGet<{ results: RawSearchItem[]; total_results: number; total_pages: number }>(`/search/${kind}`, locale, {
      query: q,
      include_adult: "false",
      page: String(n),
    });
  const [head, tail] = await Promise.all([page(first), last > first ? page(last) : null]);
  const start = offset - (first - 1) * TMDB_PAGE;
  const results = [...head.results, ...(tail?.results ?? [])].slice(start, start + PAGE_SIZE).map((r) => mapSearchItem(kind, r));
  return { results, hasMore: results.length === PAGE_SIZE && offset + PAGE_SIZE < head.total_results };
}

export interface TmdbSeason {
  seasonNumber: number;
  name: string;
  year: string | null;
  episodeCount: number | null;
  posterPath: string | null;
}

interface RawSeason {
  season_number: number;
  name: string;
  air_date?: string | null;
  episode_count?: number;
  poster_path?: string | null;
}

interface RawCastMember {
  name: string;
  order?: number;
}

interface RawShow {
  name?: string;
  overview?: string;
  poster_path?: string | null;
  genres?: { name: string }[];
  seasons?: RawSeason[];
  created_by?: { name: string }[];
  // El elenco de toda la serie (`credits` es sólo el de la última temporada).
  aggregate_credits?: { cast?: RawCastMember[] };
}

/** Cuántos nombres del elenco se guardan: los protagonistas, para encontrar algo por actor. */
const CAST_SIZE = 5;

/** Una lista de nombres como se guarda en un atributo ("Tom Hanks, Tim Allen"), o `null`. */
function namesLabel(names: string[]): string | null {
  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  // Los atributos se cortan en 200 caracteres: se corta antes, en un nombre entero.
  let out = "";
  for (const name of unique) {
    const next = out ? `${out}, ${name}` : name;
    if (next.length > 200) break;
    out = next;
  }
  return out || null;
}

/** Los protagonistas, en el orden de los créditos. */
export function castLabel(cast: RawCastMember[] | undefined): string | null {
  const sorted = [...(cast ?? [])].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  return namesLabel(sorted.slice(0, CAST_SIZE).map((c) => c.name));
}

function creatorLabel(show: RawShow): string | null {
  return namesLabel((show.created_by ?? []).map((c) => c.name));
}

function mapSeasons(data: RawShow): TmdbSeason[] {
  return (data.seasons ?? [])
    .filter((s) => s.season_number > 0)
    .map((s) => ({
      seasonNumber: s.season_number,
      name: s.name,
      year: yearOf(s.air_date ?? undefined),
      episodeCount: s.episode_count ?? null,
      posterPath: s.poster_path ?? null,
    }));
}

export interface TvDetails {
  posterPath: string | null;
  genre: string | null;
  creator: string | null;
  cast: string | null;
  seasons: TmdbSeason[];
}

/**
 * Las temporadas de una serie, sin los "especiales" (temporada 0), cada una con su tapa, y además
 * género, creación y elenco.
 */
export async function tvSeasons(tvId: number, locale: Locale): Promise<TvDetails> {
  const data = await tmdbGet<RawShow>(`/tv/${tvId}`, locale, { append_to_response: "aggregate_credits" });
  return {
    posterPath: data.poster_path ?? null,
    genre: genreLabel(data.genres),
    creator: creatorLabel(data),
    cast: castLabel(data.aggregate_credits?.cast),
    seasons: mapSeasons(data),
  };
}

/** Los géneros como se guardan: los dos primeros, separados por coma ("Drama, Crimen"). */
export function genreLabel(genres: { name: string }[] | undefined): string | null {
  const names = (genres ?? []).map((g) => g.name).filter(Boolean).slice(0, 2);
  return names.length ? names.join(", ") : null;
}

interface RawMovie {
  title?: string;
  overview?: string;
  poster_path?: string | null;
  genres?: { name: string }[];
  credits?: { crew?: { job: string; name: string }[]; cast?: RawCastMember[] };
  belongs_to_collection?: { id: number } | null;
}

export interface MovieDetails {
  director: string | null;
  cast: string | null;
  genre: string | null;
  sagaId: string | null;
}

/** Dirección (puede haber más de una persona), elenco, géneros y saga de una película, en una sola llamada. */
export async function movieDetails(movieId: number, locale: Locale): Promise<MovieDetails> {
  const data = await tmdbGet<RawMovie>(`/movie/${movieId}`, locale, { append_to_response: "credits" });
  const names = (data.credits?.crew ?? []).filter((c) => c.job === "Director").map((c) => c.name);
  const saga = data.belongs_to_collection?.id;
  return {
    director: names.length ? names.join(", ") : null,
    cast: castLabel(data.credits?.cast),
    genre: genreLabel(data.genres),
    sagaId: saga ? String(saga) : null,
  };
}

/**
 * Elenco (y en una serie, creación) de un título de TMDB, para completar lo que se cargó antes de
 * que se guardaran. Los nombres no se traducen: el idioma da igual.
 */
export async function tmdbCredits(externalId: string): Promise<{ cast: string | null; creator: string | null }> {
  const match = /^(movie|tv):(\d+)$/.exec(externalId);
  if (!match) return { cast: null, creator: null };
  const id = Number(match[2]);
  if (match[1] === "movie") return { cast: (await movieDetails(id, "es")).cast, creator: null };
  const show = await tvSeasons(id, "es");
  return { cast: show.cast, creator: show.creator };
}

/* -------------------------------------------------------------- por persona */

interface RawCredit {
  id: number;
  media_type: "movie" | "tv";
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  overview?: string;
  poster_path?: string | null;
  genre_ids?: number[];
  vote_count?: number;
  character?: string;
  job?: string;
}

// Noticias, reality y programas de entrevistas: ahí aparece medio mundo "como sí mismo".
const NOT_SHOWS = new Set([10763, 10764, 10767]);
const SELF = /^(self|himself|herself|themselves|él mismo|ella misma)\b/i;

/** Lo que una persona hizo y se puede tener en la colección: actuó, dirigió o creó. */
function countsAsWork(c: RawCredit, asCrew: boolean): boolean {
  if (c.media_type === "tv" && c.genre_ids?.some((g) => NOT_SHOWS.has(g))) return false;
  if (asCrew) return c.job === "Director" || c.job === "Creator";
  return !SELF.test(c.character?.trim() ?? "");
}

export interface PersonWork extends TmdbResult {
  /** A quién se encontró ("Tom Hanks"), para el título del grupo. */
  person: string;
}

export type PersonResults = ResultsPage<PersonWork>;

/** La popularidad de TMDB que tiene que tener alguien para aparecer buscando una sola palabra ("hanks"). */
const SINGLE_WORD_POPULARITY = 3;

/** Si el nombre de una persona tiene esas palabras, enteras (la última puede estar a medio tipear). */
function nameMatches(name: string, terms: string[], partialLast: boolean): boolean {
  const words = normalize(name).split(/[^a-z0-9ñ]+/);
  return terms.every((t, i) => (partialLast && i === terms.length - 1 ? words.some((w) => w.startsWith(t)) : words.includes(t)));
}

/**
 * Cómo se puede leer lo buscado: todo es un nombre ("tom hanks"), o una parte es el nombre y el
 * resto, un título ("seven brad pitt", "brad pitt seven"). Primero lo más largo; un nombre partido
 * tiene al menos dos palabras, para no buscar a cualquiera que se llame "seven".
 */
function personReadings(words: string[]): { name: string[]; rest: string[]; partialLast: boolean }[] {
  const out = [{ name: words, rest: [] as string[], partialLast: true }];
  if (words.length > 5) return out;
  for (let k = words.length - 1; k >= 2; k--) {
    out.push({ name: words.slice(words.length - k), rest: words.slice(0, words.length - k), partialLast: true });
    out.push({ name: words.slice(0, k), rest: words.slice(k), partialLast: false });
  }
  return out;
}

/** Lo que hizo alguien y se puede tener en la colección, del más conocido al menos. */
async function personWorks(personId: number, locale: Locale): Promise<TmdbResult[]> {
  const credits = await tmdbGet<{ cast?: RawCredit[]; crew?: RawCredit[] }>(`/person/${personId}/combined_credits`, locale);
  const seen = new Set<string>();
  const works: RawCredit[] = [];
  for (const [list, asCrew] of [[credits.cast ?? [], false], [credits.crew ?? [], true]] as const) {
    for (const c of list) {
      if ((c.media_type !== "movie" && c.media_type !== "tv") || !countsAsWork(c, asCrew)) continue;
      const key = `${c.media_type}:${c.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      works.push(c);
    }
  }
  works.sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0));
  return works.map((c) => mapSearchItem(c.media_type, c));
}

/**
 * Las películas y series de una persona (actuación, dirección o creación), de la más conocida a la
 * menos, de a `PAGE_SIZE`. Se toma la persona más popular cuyo nombre tiene las palabras buscadas,
 * enteras: así "toy story" no trae a "Story Toyota", y "hanks" trae a Tom Hanks.
 *
 * Si una parte es un nombre y otra un título ("seven brad pitt"), el título filtra lo que hizo esa
 * persona, con la búsqueda de la colección y su tolerancia a errores: "seven" encuentra "Se7en", que
 * TMDB no encuentra buscando por título (su API no tiene búsqueda difusa).
 */
export async function searchTmdbPeople(query: string, locale: Locale, offset = 0): Promise<PersonResults> {
  const words = query.trim().split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return emptyPage;
  const readings = personReadings(words);
  const found = await Promise.all(
    readings.map((r) => tmdbGet<{ results: { id: number; name: string; popularity?: number }[] }>("/search/person", locale, { query: r.name.join(" "), include_adult: "false" })),
  );
  for (const [i, reading] of readings.entries()) {
    const terms = reading.name.map(normalize);
    // Con una sola palabra, sólo alguien conocido: si no, "matrix" trae a "Aurora Matrix".
    const person = found[i].results.find((p) => nameMatches(p.name, terms, reading.partialLast) && (terms.length > 1 || (p.popularity ?? 0) >= SINGLE_WORD_POPULARITY));
    if (!person) continue;
    let works = await personWorks(person.id, locale);
    if (reading.rest.length) {
      const all = works;
      const titled = all.map((w, i) => ({ i, name: w.title, aliases: w.originalTitle ? [w.originalTitle] : [], attributes: {} }));
      // Exacta y difusa a la vez: con sólo la exacta, "seven" se queda con "Seven Years in Tibet" y
      // no llega a "Se7en". Dentro de lo que hizo una persona, lo difuso casi no mete ruido.
      const fits = matcher(reading.rest.join(" "));
      works = fits ? titled.filter(fits).map((x) => all[x.i]) : all;
      if (!works.length) continue;
    }
    const results = works.slice(offset, offset + PAGE_SIZE).map((w) => ({ ...w, person: person.name }));
    return { results, hasMore: offset + PAGE_SIZE < works.length };
  }
  return emptyPage;
}

/**
 * Título, sinopsis, género y tapa de un título de TMDB en cada idioma de la app. En una serie, la
 * tapa es la de la temporada (si TMDB la tiene en ese idioma; si no, la de la serie). Lo que TMDB
 * no tiene traducido (una sinopsis vacía) queda afuera y se usa lo común.
 */
export async function tmdbTranslations(externalId: string, season?: string | null): Promise<ItemTranslations> {
  const match = /^(movie|tv):(\d+)$/.exec(externalId);
  if (!match) return {};
  const [, kind, id] = match;
  const out: ItemTranslations = {};
  await Promise.all(
    LOCALES.map(async (locale) => {
      if (kind === "movie") {
        const m = await tmdbGet<RawMovie>(`/movie/${id}`, locale);
        out[locale] = { name: m.title, description: m.overview?.trim() || null, genre: genreLabel(m.genres), coverRef: m.poster_path ?? null };
      } else {
        const s = await tmdbGet<RawShow>(`/tv/${id}`, locale);
        const seasonPoster = season ? mapSeasons(s).find((x) => String(x.seasonNumber) === String(season))?.posterPath : null;
        out[locale] = { name: s.name, description: s.overview?.trim() || null, genre: genreLabel(s.genres), coverRef: seasonPoster ?? s.poster_path ?? null };
      }
    }),
  );
  return out;
}

/** De qué saga ("collection") es una película; `null` si no es de ninguna. */
export async function movieSagaId(movieId: number): Promise<number | null> {
  const data = await tmdbGet<{ belongs_to_collection?: { id: number } | null }>(`/movie/${movieId}`, "es");
  return data.belongs_to_collection?.id ?? null;
}

interface RawCollection {
  name?: string;
  parts?: { id: number; title?: string; release_date?: string; overview?: string; poster_path?: string | null }[];
}

export interface SagaMovie {
  externalId: string;
  title: string;
  year: string | null;
  overview: string | null;
  posterPath: string | null;
}

/**
 * Las películas de una saga en el idioma de quien carga, en orden de estreno, para sumar varias
 * de una vez desde el formulario. Las que no tienen fecha (anunciadas) quedan afuera.
 */
export async function sagaMovies(collectionId: number, locale: Locale): Promise<{ name: string; movies: SagaMovie[] }> {
  const data = await tmdbGet<RawCollection>(`/collection/${collectionId}`, locale);
  const movies = (data.parts ?? [])
    .filter((p) => yearOf(p.release_date))
    .sort((a, b) => (a.release_date ?? "").localeCompare(b.release_date ?? ""))
    .map((p) => ({ externalId: `movie:${p.id}`, title: p.title ?? "", year: yearOf(p.release_date), overview: p.overview?.trim() || null, posterPath: p.poster_path ?? null }));
  return { name: data.name ?? "", movies };
}

/** Una saga con sus películas (año y título en cada idioma de la app). */
export async function tmdbSaga(collectionId: number): Promise<Saga> {
  const saga: Saga = { name: {}, parts: [] };
  const byId = new Map<string, Saga["parts"][number]>();
  for (const locale of LOCALES) {
    const data = await tmdbGet<RawCollection>(`/collection/${collectionId}`, locale);
    if (data.name) saga.name[locale] = data.name;
    for (const p of data.parts ?? []) {
      const id = `movie:${p.id}`;
      let part = byId.get(id);
      if (!part) {
        part = { id, year: yearOf(p.release_date), title: {} };
        byId.set(id, part);
        saga.parts.push(part);
      }
      if (p.title) part.title[locale] = p.title;
    }
  }
  return saga;
}
