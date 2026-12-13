import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shelfForSticker } from "@/lib/stickers";

const movie = { name: null, base: "movie" };
const shelves = [
  { id: "caja", name: "Caja" },
  { id: "pelis", name: "peliculas" },
  { id: "movies", name: "Movies" },
  { id: "anime", name: "Anime" },
  { id: "animes", name: "Animes" },
];

describe("shelfForSticker", () => {
  it("el sticker de fábrica encuentra el estante con el nombre del tipo, en cualquier idioma", () => {
    // "peliculas" y "Movies" sirven; gana el primero de la lista.
    assert.equal(shelfForSticker(movie, shelves)?.id, "pelis");
    assert.equal(shelfForSticker({ name: null, base: "series" }, shelves), null);
    assert.equal(shelfForSticker({ name: null, base: "series" }, [{ id: "s", name: "Series" }])?.id, "s");
  });

  it("ignora acentos, mayúsculas y espacios de más", () => {
    assert.equal(shelfForSticker({ name: null, base: "music" }, [{ id: "x", name: "  MÚSICA " }])?.id, "x");
  });

  it("un sticker con nombre propio pide ese nombre, no el plural", () => {
    const anime = { name: "Anime", base: "series" };
    assert.equal(shelfForSticker(anime, shelves)?.id, "anime");
    assert.equal(shelfForSticker(anime, [{ id: "ans", name: "Animes" }]), null);
  });

  it("sin estante con ese nombre, null", () => {
    assert.equal(shelfForSticker({ name: "Cosas", base: "other" }, shelves), null);
    assert.equal(shelfForSticker(movie, []), null);
  });
});
