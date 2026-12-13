import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildLayout, CORNER, dropTarget, flowShelves, frontNormal, itemShape, toLocal, toWorld } from "@/lib/scene-layout";
import { matcher, search, searchPrepared, prepareSearch, type Searchable } from "@/lib/search";
import { messages } from "@/lib/i18n";
import { whereabouts, whereLabel } from "@/lib/where";

describe("búsqueda en el browser", () => {
  const items: Searchable[] = [
    { name: "Matrix", attributes: { director: "Lana Wachowski", year: "1999" }, inventoryNumber: 142 },
    { name: "La casa de papel", attributes: { season: "2" }, inventoryNumber: 7 },
    { name: "Acción mutante", attributes: {}, inventoryNumber: 3 },
    { name: "Consola", brand: "Sony", model: "PlayStation 2", attributes: {}, inventoryNumber: 9 },
  ];
  const buscar = (q: string) => items.filter(matcher(q)!).map((i) => i.name);

  it("\"seven\" encuentra Se7en, y por actor del elenco", () => {
    const pelis: Searchable[] = [
      { name: "Se7en: Los Siete Pecados Capitales", attributes: { cast: "Brad Pitt, Morgan Freeman", director: "David Fincher" } },
      { name: "Siete almas", attributes: { cast: "Will Smith" } },
    ];
    assert.deepEqual(search(pelis, "seven")?.map((i) => i.name), ["Se7en: Los Siete Pecados Capitales"]);
    assert.deepEqual(search(pelis, "morgan freeman")?.map((i) => i.name), ["Se7en: Los Siete Pecados Capitales"]);
  });

  it("sin importar mayúsculas ni acentos", () => {
    assert.deepEqual(buscar("ACCION"), ["Acción mutante"]);
  });

  it("tolera un error de tipeo en el título (distancia de edición)", () => {
    assert.deepEqual(buscar("matirx"), ["Matrix"]);
    // La difusa es sólo para el título: el apellido del director no la usa (prefijo exacto sí).
    assert.deepEqual(buscar("wachowski"), ["Matrix"]);
    assert.deepEqual(buscar("wachowsky"), []);
  });

  it("no confunde palabras parecidas pero distintas", () => {
    assert.deepEqual(buscar("cosa"), []);
  });

  it("si hay coincidencias exactas, no agrega las parecidas", () => {
    const series: Searchable[] = [
      { name: "Lost", attributes: { season: "1" } },
      { name: "Los Soprano", attributes: { season: "1" } },
    ];
    assert.deepEqual(search(series, "lost")!.map((i) => i.name), ["Lost"]);
    // Sin exactas, recién ahí entran las parecidas.
    assert.deepEqual(search(items, "matirx")!.map((i) => i.name), ["Matrix"]);
    assert.equal(search(items, "  "), null);
  });

  it("encuentra por atributos, marca, modelo y número de inventario", () => {
    assert.deepEqual(buscar("wachowski"), ["Matrix"]);
    assert.deepEqual(buscar("sony playstation"), ["Consola"]);
    assert.deepEqual(buscar("0142"), ["Matrix"]);
  });

  it("todas las palabras tienen que estar", () => {
    assert.deepEqual(buscar("casa papel"), ["La casa de papel"]);
    assert.deepEqual(buscar("casa matrix"), []);
  });

  it("sin búsqueda no hay buscador", () => {
    assert.equal(matcher("   "), null);
  });

  it("la sinopsis es el último recurso: sólo palabra entera y sólo si nada más coincide", () => {
    const pelis: Searchable[] = [
      { name: "Mission: Impossible", attributes: {}, description: "Un agente acepta una misión imposible." },
      { name: "The 40-Year-Old Virgin", attributes: {}, description: "Two twenty-something men make it their mission to score." },
      { name: "La vida es bella", attributes: {}, description: "Un padre hace de la búsqueda de su hijo su razón de ser." },
    ];
    // "Mission" está en el título de una: la sinopsis de las otras no suma ruido.
    assert.deepEqual(search(pelis, "mission")!.map((i) => i.name), ["Mission: Impossible"]);
    // Nadie lo tiene en el título, pero una sinopsis dice la palabra entera: entra, y última.
    assert.deepEqual(search(pelis, "razon")!.map((i) => i.name), ["La vida es bella"]);
    // "ana" no trae nada porque "mañana" no es la palabra "ana".
    const manana: Searchable[] = [{ name: "A", attributes: {}, description: "Todo pasará mañana." }];
    assert.deepEqual(search(manana, "ana"), []);
  });

  it("los títulos van primero y cada objeto trae su nivel", () => {
    const coleccion: Searchable[] = [
      { name: "Pippo la voz", attributes: { cast: "Alguien Seven" }, description: "" },
      { name: "Otra", attributes: { director: "Seven Smith" }, description: "" },
      { name: "Seven", attributes: {}, description: "" },
      { name: "Se7en", attributes: {}, description: "" },
      { name: "Sinopsis", attributes: {}, description: "Seven es una palabra." },
    ];
    const hits = searchPrepared(coleccion.map(prepareSearch), "seven")!;
    // Nivel 1 los dos títulos ("Se7en" por el comodín del 7); nivel 3 los dos del elenco, en el
    // orden de la colección. La sinopsis no entra: sólo corre cuando no hay otra coincidencia.
    assert.deepEqual(
      hits.map((h) => [h.item.name, h.level]),
      [
        ["Seven", 1],
        ["Se7en", 1],
        ["Pippo la voz", 3],
        ["Otra", 3],
      ],
    );
  });
});

describe("medidas reales", () => {
  it("una caja de DVD mide 14 mm de lomo y las de varios discos son más gruesas", () => {
    assert.equal(itemShape({ type: "movie", name: "X", attributes: { format: "DVD" } }).dims.t, 0.014);
    assert.equal(itemShape({ type: "series", name: "X", attributes: { format: "DVD", discs: "6" } }).dims.t, 0.03);
    assert.equal(itemShape({ type: "movie", name: "X", attributes: { format: "Blu-ray" } }).dims.h, 0.17);
    assert.equal(itemShape({ type: "music", name: "X", attributes: { format: "Vinilo" } }).shape, "vinyl");
    assert.equal(itemShape({ type: "other", name: "X", attributes: {} }).shape, "parcel");
  });

  it("un libro tiene siempre las mismas medidas", () => {
    const a = itemShape({ type: "book", name: "Rayuela", attributes: {} });
    const b = itemShape({ type: "book", name: "Rayuela", attributes: {} });
    assert.deepEqual(a, b);
  });
});

describe("armado de la escena", () => {
  const containers = [
    { id: "living", name: "Living", kind: "shelf" },
    { id: "caja", name: "Caja 3", kind: "box" },
  ];
  const item = (id: string, shelfId: string | null) => ({ id, shelfId, type: "movie", name: id, attributes: { format: "DVD" } });
  // 50 DVDs de 14 mm en una estantería de 80 cm: entran 45 por estante, el resto pasa al segundo.
  const many = Array.from({ length: 48 }, (_, i) => item(`x${i}`, "living"));
  const items = [item("a", "living"), item("b", "living"), ...many, item("d", "caja"), item("e", null), item("f", "otro-usuario")];
  const layout = buildLayout(containers, items);

  it("reparte lo del mueble en estantes de 80 cm, en orden, y suma los que hagan falta", () => {
    const byId = new Map(layout.items.map((p) => [p.id, p]));
    assert.equal(byId.get("a")!.index, 0);
    assert.equal(byId.get("b")!.index, 1);
    assert.equal(byId.get("x0")!.level, 0);
    assert.equal(byId.get("x47")!.level, 1, "lo que no entra pasa al estante de abajo");
    assert.ok(byId.get("a")!.position[1] > byId.get("x47")!.position[1], "el estante 1 está arriba del 2");
    const living = layout.containers.find((c) => c.id === "living")!;
    assert.equal(living.width, 0.8);
    assert.equal(living.levelFloors.length, 2);
    assert.equal(flowShelves([]).length, 1, "vacío tiene un estante");
    assert.equal(byId.get("d")!.upright, false, "en una caja, lomo arriba");
    // Un contenedor que no existe se trata como sin ubicar.
    assert.equal(byId.get("f")!.containerId, null);
  });

  it("los muebles no se pisan y la mesa de sin ubicar va al final", () => {
    const [living, caja, mesa] = layout.containers;
    assert.ok(living.x + living.width < caja.x);
    assert.ok(caja.x + caja.width < mesa.x);
    assert.equal(mesa.kind, "table");
  });

  it("soltar entre dos lomos cae en ese hueco", () => {
    const slot = layout.slots.find((s) => s.containerId === "living" && s.level === 0)!;
    const between = slot.edges[1];
    assert.equal(dropTarget(layout, between - 0.001, slot.floor + 0.1)!.index, 1);
    assert.equal(dropTarget(layout, slot.x1 - 0.01, slot.floor + 0.1)!.index, slot.edges.length - 1, "al final del estante");
    assert.equal(dropTarget(layout, -5, 0.5), null);
  });
});

describe("habitación en L", () => {
  const four = [
    { id: "a", name: "A", kind: "shelf" },
    { id: "b", name: "B", kind: "box" },
    { id: "c", name: "C", kind: "cabinet" },
    { id: "d", name: "D", kind: "box" },
  ];
  const layout = buildLayout(four, []);
  const byId = new Map(layout.containers.map((c) => [c.id, c]));

  it("los primeros van a la pared izquierda y el resto, con la mesa, al fondo", () => {
    const walls = layout.containers.map((c) => c.wall);
    assert.equal(walls[0], "left");
    assert.equal(walls.at(-1), "back");
    assert.equal(layout.containers.at(-1)!.kind, "table");
    assert.ok(walls.indexOf("back") > 0 && !walls.slice(walls.indexOf("back")).includes("left"), "una sola vuelta");
  });

  it("cada mueble mira hacia el centro de la habitación con la espalda contra su pared", () => {
    for (const c of layout.containers) {
      const back = toWorld(c, [c.x + c.width / 2, 0, -c.depth / 2]);
      const n = frontNormal(c);
      if (c.wall === "left") {
        assert.ok(Math.abs(back[0]) < 1e-9);
        assert.ok(n[0] > 0.99);
      } else {
        assert.ok(Math.abs(back[2]) < 1e-9);
        assert.ok(n[2] > 0.99);
      }
    }
  });

  it("nada se pisa en el rincón", () => {
    const lastLeft = layout.containers.filter((c) => c.wall === "left").at(-1)!;
    const nearCorner = toWorld(lastLeft, [lastLeft.x + lastLeft.width, 0, 0]);
    assert.ok(nearCorner[2] >= CORNER - 1e-9);
    const firstBack = layout.containers.find((c) => c.wall === "back")!;
    assert.ok(toWorld(firstBack, [firstBack.x, 0, 0])[0] >= CORNER - 1e-9);
  });

  it("ida y vuelta entre la fila y la habitación", () => {
    for (const c of [byId.get("a")!, byId.get("d")!]) {
      const p: [number, number, number] = [c.x + 0.1, 0.3, 0.05];
      const back = toLocal(c, toWorld(c, p));
      p.forEach((v, i) => assert.ok(Math.abs(v - back[i]) < 1e-9));
    }
  });

  it("con menos de tres muebles no hay L", () => {
    const two = buildLayout(four.slice(0, 2), []);
    assert.ok(two.containers.every((c) => c.wall === "back"));
    assert.equal(two.leftLength, 0);
  });
});

describe("dónde está", () => {
  const shelves = [{ id: "living", name: "Living", kind: "shelf" }, { id: "caja", name: "Caja 3", kind: "box" }];
  const dvd = (id: string, shelfId: string | null) => ({ id, shelfId, type: "movie", name: id, attributes: { format: "DVD" } });
  const ordered = [
    dvd("a", "caja"),
    // 46 en el living: el último ya no entra en el primer estante.
    ...Array.from({ length: 46 }, (_, i) => dvd(`l${i}`, "living")),
    dvd("c", "caja"),
    dvd("d", null),
  ];
  const byId = (id: string) => ordered.find((i) => i.id === id)!;

  it("lo dice como en la casa", () => {
    assert.equal(whereLabel(whereabouts(byId("c"), ordered, shelves, messages.es)), "Caja 3 · 2.º lugar");
    assert.equal(whereLabel(whereabouts(byId("l45"), ordered, shelves, messages.es)), "Living · Estante 2 · 1.º lugar");
    assert.equal(whereLabel(whereabouts(byId("l45"), ordered, shelves, messages.en)), "Living · Shelf 2 · spot 1");
    assert.equal(whereLabel(whereabouts(byId("l3"), ordered, shelves, messages.es)), "Living · Estante 1 · 4.º lugar");
    assert.equal(whereLabel(whereabouts(byId("d"), ordered, shelves, messages.es)), "Sin ubicar · 1.º lugar");
  });
});
