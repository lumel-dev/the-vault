import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { coverUrl, isValidCover } from "@/lib/covers";
import { castLabel, mapSearchItem, searchTmdb, searchTmdbPeople, tvSeasons } from "@/lib/tmdb";

describe("covers", () => {
  it("arma la URL de TMDB con el tamaño pedido", () => {
    assert.equal(coverUrl("tmdb", "/abc123.jpg", "sm"), "https://image.tmdb.org/t/p/w154/abc123.jpg");
  });

  it("no acepta URLs completas ni paths raros: la app no sirve imágenes de cualquier lado", () => {
    assert.equal(isValidCover("tmdb", "https://evil.example/x.jpg"), false);
    assert.equal(isValidCover("tmdb", "/../x.jpg"), false);
    assert.equal(isValidCover("imgur", "/abc.jpg"), false);
    assert.equal(coverUrl("tmdb", null), null);
  });
});

describe("tmdb", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    delete process.env.TMDB_API_TOKEN;
  });

  it("mapea una película con año y título original sólo si difiere", () => {
    const r = mapSearchItem("movie", {
      id: 603,
      title: "Matrix",
      original_title: "The Matrix",
      release_date: "1999-03-30",
      poster_path: "/p.jpg",
      overview: "  ",
    });
    assert.deepEqual(r, { kind: "movie", id: 603, title: "Matrix", originalTitle: "The Matrix", year: "1999", overview: null, posterPath: "/p.jpg" });
  });

  it("busca con el token en el header, nunca en la URL", async () => {
    process.env.TMDB_API_TOKEN = "secreto";
    let seen: { url: string; auth: string | null } | null = null;
    globalThis.fetch = (async (url: URL, init: RequestInit) => {
      seen = { url: String(url), auth: new Headers(init.headers).get("authorization") };
      return Response.json({ results: [{ id: 1, name: "Lost", first_air_date: "2004-09-22", poster_path: null }] });
    }) as typeof fetch;

    const { results } = await searchTmdb("tv", "lost", "es");
    assert.equal(results[0].title, "Lost");
    assert.equal(results[0].year, "2004");
    assert.equal(seen!.auth, "Bearer secreto");
    assert.ok(!seen!.url.includes("secreto"));
    assert.ok(seen!.url.includes("/search/tv"));
    assert.ok(seen!.url.includes("language=es-MX"));
  });

  it("\"Ver más\" arma tandas de 12 sobre las páginas de 20 de TMDB", async () => {
    process.env.TMDB_API_TOKEN = "t";
    const pages: string[] = [];
    // Página n: ids (n-1)*20+1 … n*20, 45 resultados en total (3 páginas).
    globalThis.fetch = (async (url: URL) => {
      const n = Number(new URL(String(url)).searchParams.get("page"));
      pages.push(String(n));
      const ids = Array.from({ length: 20 }, (_, i) => (n - 1) * 20 + i + 1).filter((id) => id <= 45);
      return Response.json({ total_results: 45, total_pages: 3, results: ids.map((id) => ({ id, title: `P${id}` })) });
    }) as typeof fetch;

    const first = await searchTmdb("movie", "x", "es");
    assert.deepEqual(first.results.map((r) => r.id), Array.from({ length: 12 }, (_, i) => i + 1));
    assert.equal(first.hasMore, true);
    assert.deepEqual(pages, ["1"]);

    pages.length = 0;
    const second = await searchTmdb("movie", "x", "es", 12);
    assert.deepEqual(second.results.map((r) => r.id), Array.from({ length: 12 }, (_, i) => i + 13), "cruza de la página 1 a la 2");
    assert.deepEqual(pages.sort(), ["1", "2"]);

    const last = await searchTmdb("movie", "x", "es", 36);
    assert.deepEqual(last.results.map((r) => r.id), [37, 38, 39, 40, 41, 42, 43, 44, 45]);
    assert.equal(last.hasMore, false);
  });

  it("las temporadas no incluyen los especiales (temporada 0)", async () => {
    process.env.TMDB_API_TOKEN = "t";
    globalThis.fetch = (async () =>
      Response.json({
        poster_path: "/show.jpg",
        seasons: [
          { season_number: 0, name: "Especiales" },
          { season_number: 1, name: "Temporada 1", air_date: "2004-09-22", episode_count: 25, poster_path: "/s1.jpg" },
        ],
      })) as unknown as typeof fetch;

    const { posterPath, seasons } = await tvSeasons(4607, "es");
    assert.equal(posterPath, "/show.jpg");
    assert.deepEqual(seasons, [{ seasonNumber: 1, name: "Temporada 1", year: "2004", episodeCount: 25, posterPath: "/s1.jpg" }]);
  });

  it("el elenco son los cinco primeros de los créditos, en su orden", () => {
    const cast = ["F", "B", "A", "D", "C", "E"].map((name, i) => ({ name, order: [5, 1, 0, 3, 2, 4][i] }));
    assert.equal(castLabel(cast), "A, B, C, D, E");
    assert.equal(castLabel([]), null);
    assert.equal(castLabel(undefined), null);
  });

  it("el elenco nunca pasa de 200 caracteres y no corta un nombre por la mitad", () => {
    const long = Array.from({ length: 5 }, (_, i) => ({ name: `${"x".repeat(60)}${i}`, order: i }));
    const label = castLabel(long)!;
    assert.ok(label.length <= 200);
    assert.equal(label.split(", ").length, 3);
  });

  it("la serie trae creación y elenco de toda la serie", async () => {
    process.env.TMDB_API_TOKEN = "t";
    let url = "";
    globalThis.fetch = (async (u: URL) => {
      url = String(u);
      return Response.json({ created_by: [{ name: "Vince Gilligan" }], aggregate_credits: { cast: [{ name: "Bryan Cranston", order: 0 }, { name: "Aaron Paul", order: 1 }] } });
    }) as unknown as typeof fetch;
    const show = await tvSeasons(1396, "es");
    assert.ok(url.includes("append_to_response=aggregate_credits"));
    assert.equal(show.creator, "Vince Gilligan");
    assert.equal(show.cast, "Bryan Cranston, Aaron Paul");
  });

  it("por persona: la más popular con todas las palabras en el nombre, y su obra de la más conocida a la menos", async () => {
    process.env.TMDB_API_TOKEN = "t";
    globalThis.fetch = (async (u: URL) => {
      const path = new URL(String(u)).pathname;
      if (path.endsWith("/search/person")) return Response.json({ results: [{ id: 1, name: "Hanks Otro Señor" }, { id: 31, name: "Tom Hanks" }] });
      assert.ok(path.endsWith("/person/31/combined_credits"), path);
      return Response.json({
        cast: [
          { id: 862, media_type: "movie", title: "Toy Story", vote_count: 18000, character: "Woody (voice)" },
          { id: 13, media_type: "movie", title: "Forrest Gump", vote_count: 27000, character: "Forrest" },
          { id: 99, media_type: "tv", name: "Talk Show", vote_count: 90000, genre_ids: [10767], character: "Guest" },
          { id: 98, media_type: "movie", title: "Documental", vote_count: 50000, character: "Self" },
        ],
        crew: [
          { id: 13, media_type: "movie", title: "Forrest Gump", vote_count: 27000, job: "Producer" },
          { id: 5, media_type: "movie", title: "That Thing You Do!", vote_count: 900, job: "Director" },
          { id: 6, media_type: "movie", title: "Algo", vote_count: 99999, job: "Producer" },
        ],
      });
    }) as unknown as typeof fetch;
    const page = await searchTmdbPeople("tom hanks", "es");
    assert.deepEqual(page.results.map((r) => r.title), ["Forrest Gump", "Toy Story", "That Thing You Do!"]);
    assert.equal(page.results[0].person, "Tom Hanks");
    assert.equal(page.hasMore, false);
  });

  it("por persona: si ningún nombre tiene lo buscado, no trae nada (\"toy story\" no es una persona)", async () => {
    process.env.TMDB_API_TOKEN = "t";
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return Response.json({ results: [{ id: 7, name: "Story Toyota" }, { id: 8, name: "Tony Storey" }] });
    }) as unknown as typeof fetch;
    const page = await searchTmdbPeople("toy story", "es");
    assert.deepEqual(page.results, []);
    assert.equal(calls, 1, "no pide la filmografía de nadie");
  });

  it("por persona: \"seven brad pitt\" es Brad Pitt filtrado por título, y tolera \"Se7en\"", async () => {
    process.env.TMDB_API_TOKEN = "t";
    const asked: string[] = [];
    globalThis.fetch = (async (u: URL) => {
      const url = new URL(String(u));
      if (url.pathname.endsWith("/search/person")) {
        const q = url.searchParams.get("query")!;
        asked.push(q);
        return Response.json({ results: q === "brad pitt" ? [{ id: 287, name: "Brad Pitt" }] : [] });
      }
      return Response.json({
        cast: [
          { id: 550, media_type: "movie", title: "El club de la pelea", original_title: "Fight Club", vote_count: 30000, character: "Tyler Durden" },
          { id: 807, media_type: "movie", title: "Se7en: Los Siete Pecados Capitales", original_title: "Se7en", vote_count: 21000, character: "Mills" },
        ],
      });
    }) as unknown as typeof fetch;
    const page = await searchTmdbPeople("seven brad pitt", "es");
    assert.deepEqual(page.results.map((r) => r.id), [807]);
    assert.equal(page.results[0].person, "Brad Pitt");
    assert.ok(asked.includes("seven brad pitt") && asked.includes("brad pitt"));
    assert.deepEqual((await searchTmdbPeople("brad pitt seven", "es")).results.map((r) => r.id), [807], "también con el nombre primero");
  });

  it("por persona: con una sola palabra, sólo alguien conocido (\"matrix\" no trae a Aurora Matrix)", async () => {
    process.env.TMDB_API_TOKEN = "t";
    globalThis.fetch = (async (u: URL) => {
      const url = new URL(String(u));
      if (url.pathname.endsWith("/search/person")) {
        const q = url.searchParams.get("query");
        return Response.json({ results: q === "matrix" ? [{ id: 1, name: "Aurora Matrix", popularity: 0.4 }] : [{ id: 2, name: "Aurora Hanks", popularity: 0.4 }, { id: 31, name: "Tom Hanks", popularity: 40 }] });
      }
      return Response.json({ cast: [{ id: 13, media_type: "movie", title: "Forrest Gump", vote_count: 1, character: "Forrest" }] });
    }) as unknown as typeof fetch;
    assert.deepEqual((await searchTmdbPeople("matrix", "es")).results, []);
    assert.equal((await searchTmdbPeople("hanks", "es")).results[0]?.person, "Tom Hanks");
  });

  it("sin token falla claro en vez de pegarle a la API", async () => {
    await assert.rejects(searchTmdb("movie", "x", "es"), /TMDB_API_TOKEN/);
  });
});
