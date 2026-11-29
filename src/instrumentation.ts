/**
 * Al arrancar el server de producción se aplican las migraciones pendientes: el deploy es un
 * contenedor en el VPS y no hay otro paso donde correrlas. Si fallan, el server no arranca, que
 * es mejor que servir con un esquema viejo.
 *
 * "No arranca" tiene que ser literal: si `register()` tira, Next no corta el proceso sino que lo
 * deja vivo respondiendo 500 a todo lo dinámico (y como estático sirve `public/`, Docker lo ve
 * sano). Por eso se sale con código 1: el contenedor se cae y Docker lo vuelve a levantar.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NODE_ENV !== "production") return;
  const { runMigrations } = await import("./lib/db/migrate");
  try {
    await runMigrations();
  } catch (error) {
    console.error("[migraciones] no se pudieron aplicar; el server no arranca:", error);
    process.exit(1);
  }
}
