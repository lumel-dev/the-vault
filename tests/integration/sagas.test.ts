import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { crearUsuario, db, limpiar, sesionComo, sinBase } from "./base";

const { createItem } = await import("@/lib/actions/items");
const { createShelf } = await import("@/lib/actions/shelves");
const { refreshSagas } = await import("@/lib/actions/sagas");
const { listItems, listSagas } = await import("@/lib/queries");
const { movieSagas } = await import("@/lib/db/schema");
const { sql } = await import("drizzle-orm");

/** TMDB simulado: Alien (1979) y Aliens (1986) son de la saga 8091; Matrix no es de ninguna. */
const calls: string[] = [];
function fakeTmdb() {
  calls.length = 0;
  globalThis.fetch = (async (url: URL) => {
    calls.push(url.pathname);
    const movie = /\/movie\/(\d+)$/.exec(url.pathname)?.[1];
    if (movie) {
      return Response.json({ title: `Película ${movie}`, overview: "", genres: [], poster_path: null, belongs_to_collection: movie === "603" ? null : { id: 8091 } });
    }
    if (url.pathname.endsWith("/collection/8091")) {
      const es = url.searchParams.get("language") === "es-MX";
      return Response.json({
        name: es ? "Alien - Colección" : "Alien Collection",
        parts: [
          { id: 679, title: "Aliens", release_date: "1986-07-18" },
          { id: 348, title: es ? "Alien, el octavo pasajero" : "Alien", release_date: "1979-05-25" },
        ],
      });
    }
    return new Response("no", { status: 404 });
  }) as unknown as typeof fetch;
}

function ok<T>(res: { ok: true; data: T } | { ok: false; error: string }): T {
  if (!res.ok) assert.fail(res.error);
  return res.data;
}

const movie = (id: number, name: string, shelfId: string | null = null) => ({
  type: "movie",
  name,
  attributes: { format: "DVD" },
  externalSource: "tmdb" as const,
  externalId: `movie:${id}`,
  shelfId,
});

describe("sagas", { skip: sinBase }, () => {
  const realFetch = globalThis.fetch;
  let ana: string;

  beforeEach(async () => {
    await limpiar();
    ana = await crearUsuario("ana@example.com");
    sesionComo(ana);
    process.env.TMDB_API_TOKEN = "t";
    fakeTmdb();
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    delete process.env.TMDB_API_TOKEN;
  });

  after(() => sesionComo(null));

  it("una película nueva llega al lado de su saga, en orden de estreno", async () => {
    const living = ok(await createShelf({ name: "Living" })).id;
    ok(await createItem(movie(679, "Aliens", living)));
    ok(await createItem(movie(603, "Matrix", living)));
    // Alien es de 1979: va antes que Aliens, no al final.
    ok(await createItem(movie(348, "Alien", living)));
    const names = (await listItems(ana)).filter((i) => i.shelfId === living).map((i) => i.name);
    assert.deepEqual(names, ["Alien", "Aliens", "Matrix"]);
  });

  it("completa las sagas de lo cargado, guarda las películas sin saga y no vuelve a preguntar", async () => {
    // Cargadas sin mueble: no se consultó su saga al cargarlas.
    ok(await createItem(movie(348, "Alien")));
    ok(await createItem(movie(603, "Matrix")));
    calls.length = 0;

    assert.deepEqual(await refreshSagas(), { ok: true, data: { done: 2, remaining: 0 } });
    const catalog = await listSagas(ana);
    assert.deepEqual(catalog.movies, { "movie:348": "8091" });
    assert.equal(catalog.sagas["8091"].name.es, "Alien - Colección");
    assert.deepEqual(
      catalog.sagas["8091"].parts.map((p) => [p.id, p.year, p.title.es, p.title.en]),
      [
        ["movie:679", "1986", "Aliens", "Aliens"],
        ["movie:348", "1979", "Alien, el octavo pasajero", "Alien"],
      ],
    );
    const [matrix] = await db.select().from(movieSagas).where(sql`${movieSagas.externalId} = 'movie:603'`);
    assert.equal(matrix.sagaId, null);

    calls.length = 0;
    assert.deepEqual(await refreshSagas(), { ok: true, data: { done: 0, remaining: 0 } });
    assert.deepEqual(calls, []);
  });

  it("cada usuario ve sólo las sagas de lo que tiene", async () => {
    ok(await createItem(movie(348, "Alien")));
    await refreshSagas();
    const bea = await crearUsuario("bea@example.com");
    assert.deepEqual(await listSagas(bea), { movies: {}, sagas: {} });
  });

  it("con TMDB caído no falla: queda pendiente", async () => {
    ok(await createItem(movie(348, "Alien")));
    globalThis.fetch = (async () => new Response("caído", { status: 503 })) as unknown as typeof fetch;
    assert.deepEqual(await refreshSagas(), { ok: true, data: { done: 0, remaining: 1 } });
  });
});
