// El login con límite de intentos (src/lib/auth/credentials.ts), contra Postgres.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, it } from "node:test";
import { db, limpiar, sinBase } from "./base";

const { users } = await import("@/lib/db/schema");
const { hashPassword } = await import("@/lib/auth/password");
const { autorizarCredenciales, LOGIN_LIMIT } = await import("@/lib/auth/credentials");
const { resetRateLimit } = await import("@/lib/rate-limit");

const EMAIL = "yo@example.com";
const CLAVE = "una-clave-larga";

async function crearUsuario(): Promise<string> {
  const id = randomUUID();
  const { hash, salt } = await hashPassword(CLAVE);
  await db.insert(users).values({ id, name: "Yo", email: EMAIL, passwordHash: hash, passwordSalt: salt });
  return id;
}

describe("login", { skip: sinBase }, () => {
  beforeEach(async () => {
    await limpiar();
    resetRateLimit(`login:${EMAIL}`);
  });

  it("entra con la contraseña correcta y el email en cualquier caja", async () => {
    const id = await crearUsuario();
    assert.equal((await autorizarCredenciales({ email: "YO@example.com", password: CLAVE }))?.id, id);
  });

  it("después del límite de intentos fallidos rechaza aunque la contraseña sea la correcta", async () => {
    await crearUsuario();
    for (let i = 0; i < LOGIN_LIMIT.limit; i++) {
      assert.equal(await autorizarCredenciales({ email: EMAIL, password: "mal" }), null);
    }
    assert.equal(await autorizarCredenciales({ email: EMAIL, password: CLAVE }), null);
  });

  it("un login correcto limpia el contador de esa cuenta", async () => {
    await crearUsuario();
    for (let i = 0; i < LOGIN_LIMIT.limit - 1; i++) await autorizarCredenciales({ email: EMAIL, password: "mal" });
    assert.ok(await autorizarCredenciales({ email: EMAIL, password: CLAVE }));
    for (let i = 0; i < LOGIN_LIMIT.limit - 1; i++) await autorizarCredenciales({ email: EMAIL, password: "mal" });
    assert.ok(await autorizarCredenciales({ email: EMAIL, password: CLAVE }));
  });
});
