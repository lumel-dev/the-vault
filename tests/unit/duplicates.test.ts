import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findDuplicate, isSameThing } from "@/lib/duplicates";

const movie = (name: string, externalId: string | null = null, extra: Record<string, unknown> = {}) => ({ type: "movie", name, externalId, attributes: {}, ...extra });

describe("duplicados", () => {
  it("dos del mismo catálogo son lo mismo si tienen el mismo id, aunque cambie el nombre", () => {
    assert.ok(isSameThing(movie("Matrix", "movie:603"), movie("The Matrix", "movie:603")));
    // Dos "Dune" distintas (1984 y 2021) no son la misma.
    assert.ok(!isSameThing(movie("Dune", "movie:841"), movie("Dune", "movie:438631")));
  });

  it("con algo cargado a mano, compara el nombre sin mayúsculas, acentos ni espacios de más", () => {
    assert.ok(isSameThing(movie("Película casera  de la familia"), movie("pelicula casera de la FAMILIA")));
    assert.ok(isSameThing(movie("Matrix"), movie("matrix", "movie:603")));
    assert.ok(!isSameThing(movie("Matrix"), movie("Matrix Reloaded")));
  });

  it("vale el nombre en cualquiera de los idiomas guardados", () => {
    const pulp = movie("Tiempos violentos", "movie:680", { translations: { en: { name: "Pulp Fiction" } } });
    assert.ok(isSameThing(movie("Pulp Fiction"), pulp));
  });

  it("en una serie cuenta la temporada, y el tipo siempre", () => {
    const s = (season: string | undefined) => ({ type: "series", name: "Friends", externalId: "tv:1668", attributes: season ? { season } : {} });
    assert.ok(isSameThing(s("3"), s("3")));
    assert.ok(!isSameThing(s("3"), s("4")));
    assert.ok(!isSameThing(s("3"), s(undefined)));
    assert.ok(!isSameThing(movie("Friends"), { type: "book", name: "Friends", attributes: {} }));
  });

  it("al editar no se encuentra a sí mismo", () => {
    const items = [{ id: "a", ...movie("Alien") }];
    assert.equal(findDuplicate(movie("Alien"), items, "a"), null);
    assert.equal(findDuplicate(movie("alien"), items)?.id, "a");
  });
});
