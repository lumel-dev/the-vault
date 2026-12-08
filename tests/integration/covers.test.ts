import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { crearUsuario, db, limpiar, sesionComo, sinBase } from "./base";

const { uploadCoverAction } = await import("@/lib/actions/covers");
const { createItem, deleteItem, updateItem } = await import("@/lib/actions/items");
const { GET } = await import("@/app/api/tapas/[id]/route");
const { covers } = await import("@/lib/db/schema");

// Lo mínimo que se reconoce como PNG y como WebP por sus primeros bytes.
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const WEBP = new Uint8Array([...new TextEncoder().encode("RIFF"), 0, 0, 0, 0, ...new TextEncoder().encode("WEBP"), 1, 2]);

async function subir(bytes: Uint8Array<ArrayBuffer>, type = "image/png") {
  const form = new FormData();
  form.set("file", new Blob([bytes], { type }));
  return uploadCoverAction(form);
}

function ok<T>(res: { ok: true; data: T } | { ok: false; error: string }): T {
  if (!res.ok) assert.fail(res.error);
  return res.data;
}

const pedir = (id: string) => GET(new Request(`http://localhost/api/tapas/${id}`), { params: Promise.resolve({ id }) });

describe("tapas subidas a mano", { skip: sinBase }, () => {
  let ana: string;
  let beto: string;

  beforeEach(async () => {
    await limpiar();
    ana = await crearUsuario("ana@example.com");
    beto = await crearUsuario("beto@example.com");
    sesionComo(ana);
  });

  after(() => sesionComo(null));

  it("se sube, se guarda en el objeto y la ve sólo su dueño", async () => {
    const { id } = ok(await subir(WEBP, "image/png"));
    ok(await createItem({ type: "movie", name: "Cumpleaños 1998", coverSource: "upload", coverRef: id }));
    const res = await pedir(id);
    assert.equal(res.status, 200);
    // El tipo sale de los bytes, no de lo que dijo el browser.
    assert.equal(res.headers.get("content-type"), "image/webp");
    sesionComo(beto);
    assert.equal((await pedir(id)).status, 404);
    sesionComo(null);
    assert.equal((await pedir(id)).status, 401);
  });

  it("rechaza lo que no es una imagen", async () => {
    assert.equal((await subir(new TextEncoder().encode("<svg onload=alert(1)>"), "image/svg+xml")).ok, false);
  });

  it("se borra con el objeto y cuando el objeto cambia de tapa", async () => {
    const a = ok(await subir(PNG)).id;
    const b = ok(await subir(PNG)).id;
    const item = ok(await createItem({ type: "movie", name: "Casera", coverSource: "upload", coverRef: a })).id;
    ok(await updateItem(item, { type: "movie", name: "Casera", coverSource: "upload", coverRef: b }));
    let left = (await db.select({ id: covers.id }).from(covers)).map((c) => c.id);
    assert.deepEqual(left, [b]);
    ok(await deleteItem(item));
    left = (await db.select({ id: covers.id }).from(covers)).map((c) => c.id);
    assert.deepEqual(left, []);
  });
});
