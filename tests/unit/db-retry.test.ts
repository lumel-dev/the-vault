import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isConnectionError, retryWhileUnavailable } from "@/lib/db/retry";

/** El error que tiró producción: Drizzle envuelve un AggregateError con IPv4 e IPv6. */
function refused() {
  const ipv4 = Object.assign(new Error("connect ECONNREFUSED 10.0.1.26:5432"), { code: "ECONNREFUSED" });
  const ipv6 = Object.assign(new Error("connect ECONNREFUSED fdde::1a:5432"), { code: "ECONNREFUSED" });
  const aggregate = Object.assign(new AggregateError([ipv4, ipv6]), { code: "ECONNREFUSED" });
  return new Error('Failed query: CREATE SCHEMA IF NOT EXISTS "drizzle"', { cause: aggregate });
}

/** Reloj falso: `sleep` avanza el tiempo en vez de esperar. */
function fakeClock() {
  let t = 0;
  const waits: number[] = [];
  return {
    waits,
    now: () => t,
    sleep: async (ms: number) => {
      waits.push(ms);
      t += ms;
    },
  };
}

describe("isConnectionError", () => {
  it("reconoce la base caída aunque venga envuelta", () => {
    assert.equal(isConnectionError(refused()), true);
    const aggregateOnly = new AggregateError([Object.assign(new Error(), { code: "ENOTFOUND" })]);
    assert.equal(isConnectionError(new Error("x", { cause: aggregateOnly })), true);
    assert.equal(isConnectionError(Object.assign(new Error(), { code: "57P03" })), true);
  });

  it("reconoce los errores de `pg` que no traen código", () => {
    assert.equal(isConnectionError(new Error("Failed query", { cause: new Error("timeout exceeded when trying to connect") })), true);
    assert.equal(isConnectionError(new Error("Connection terminated unexpectedly")), true);
  });

  it("no confunde un error de SQL con la base caída", () => {
    assert.equal(isConnectionError(Object.assign(new Error("syntax"), { code: "42601" })), false);
    assert.equal(isConnectionError(new Error("x")), false);
    assert.equal(isConnectionError(undefined), false);
  });
});

describe("retryWhileUnavailable", () => {
  it("espera a que la base levante, con esperas crecientes", async () => {
    const clock = fakeClock();
    let calls = 0;
    const result = await retryWhileUnavailable(
      async () => {
        if (++calls < 4) throw refused();
        return "ok";
      },
      { sleep: clock.sleep, now: clock.now },
    );
    assert.equal(result, "ok");
    assert.deepEqual(clock.waits, [1_000, 2_000, 4_000]);
  });

  it("un error que no es de conexión sale al primer intento", async () => {
    const clock = fakeClock();
    let calls = 0;
    await assert.rejects(
      retryWhileUnavailable(
        async () => {
          calls++;
          throw Object.assign(new Error("syntax error"), { code: "42601" });
        },
        { sleep: clock.sleep, now: clock.now },
      ),
      /syntax error/,
    );
    assert.equal(calls, 1);
    assert.deepEqual(clock.waits, []);
  });

  it("se rinde al pasar el plazo y tira el último error", async () => {
    const clock = fakeClock();
    await assert.rejects(
      retryWhileUnavailable(
        async () => {
          throw refused();
        },
        { sleep: clock.sleep, now: clock.now, timeoutMs: 20_000 },
      ),
      /Failed query/,
    );
    assert.equal(
      clock.waits.reduce((a, b) => a + b, 0),
      20_000,
    );
    assert.deepEqual(clock.waits, [1_000, 2_000, 4_000, 8_000, 5_000]);
  });
});
