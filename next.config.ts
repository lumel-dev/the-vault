import type { NextConfig } from "next";

// Un id por build (la hora): va en la URL del service worker (`RegisterServiceWorker`), así cada
// deploy instala el worker nuevo.
const buildId = String(Date.now());

/**
 * Headers de seguridad para todas las rutas (revisión de seguridad 2026-12). Cloudflare no agrega
 * ninguno en este dominio, así que van acá.
 *
 * - `frame-ancestors 'none'` + `X-Frame-Options: DENY`: nadie puede embeber la app en un iframe
 *   para hacerle clickear algo al usuario sin que lo vea (clickjacking).
 * - El CSP limita de dónde se cargan scripts, conexiones y frames: si alguna vez se cuela un XSS,
 *   no puede traer código de afuera ni mandar datos a otro dominio.
 * - `'unsafe-inline'` en scripts queda porque Next mete scripts inline para hidratar (y el del
 *   tema); sacarlo pide nonces en cada request. `'unsafe-eval'` y `ws:` van **sólo en
 *   desarrollo**: los usa el refresco en caliente de Next, no la app.
 * - `static.cloudflareinsights.com` / `cloudflareinsights.com`: el beacon de Web Analytics que
 *   Cloudflare inyecta si está prendido en la zona.
 * - **Las tapas van también en `connect-src`**: el service worker (`public/sw.js`) las intercepta
 *   para guardarlas y las pide con `fetch()`, y este CSP también le llega a `sw.js`. Sin estos
 *   hosts, ninguna tapa de catálogo carga en producción (en dev no hay worker y no se nota). Open
 *   Library y Cover Art Archive redirigen a archive.org: el destino también tiene que estar.
 */
const esDev = process.env.NODE_ENV === "development";
const COVER_HOSTS = "https://image.tmdb.org https://covers.openlibrary.org https://coverartarchive.org https://archive.org https://*.archive.org";
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${esDev ? " 'unsafe-eval'" : ""} https://static.cloudflareinsights.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' https://cloudflareinsights.com ${COVER_HOSTS}${esDev ? " ws: wss:" : ""}`,
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD_ID: buildId },
  // Desde next 16.4, `next dev` corriendo bajo un agente agrega un bloque propio a
  // AGENTS.md. Las convenciones del repo ya viven ahí.
  agentRules: false,
  experimental: {
    // Desde next 16.5, `next dev` y `next build` agregan a AGENTS.md un bloque de "recordatorios
    // de upgrade" (lo mismo que `agentRules`, pero para la cadena de upgrades). Fuera por lo mismo.
    agentUpgrade: false,
    // Las server actions aceptan hasta 1 MB por defecto; las tapas subidas a mano pueden llegar a 10.
    // El browser igual las achica antes (`shrinkImage`): esto es el techo, no lo habitual.
    serverActions: { bodySizeLimit: "10mb" },
  },
  reactCompiler: true,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  output: "standalone",
  // Chrome pide /favicon.ico aunque la página declare src/app/icon.svg: se le sirve el mismo.
  async rewrites() {
    return [{ source: "/favicon.ico", destination: "/icon.svg" }];
  },
  images: {
    // Las tapas se piden directo a la API que las sirve (TMDB): la app no guarda imágenes, ni
    // siquiera en la caché del optimizador de Next, que las escribiría en el disco del contenedor.
    unoptimized: true,
  },

  outputFileTracingIncludes: {
    "**/*": [
      // Las migraciones corren al arrancar el server (src/instrumentation.ts), así que los .sql
      // tienen que viajar en el bundle standalone. El tracer no los ve porque no se importan.
      "./drizzle/**/*",
      // `@swc/helpers` >= 0.5.16 usa la condición `module-sync` y el tracer sólo copia
      // `cjs/*.cjs`: el standalone moría con MODULE_NOT_FOUND. Igual que en mywallet.
      "node_modules/.pnpm/@swc+helpers@*/node_modules/@swc/helpers/package.json",
      "node_modules/.pnpm/@swc+helpers@*/node_modules/@swc/helpers/cjs/**",
      "node_modules/.pnpm/@swc+helpers@*/node_modules/@swc/helpers/esm/**",
    ],
  },

  // Next arrastra `typescript` (~19 MB) al bundle standalone. En runtime nunca se usa.
  outputFileTracingExcludes: {
    "*": [
      "node_modules/typescript/**",
      "node_modules/.pnpm/typescript@*/**",
      "node_modules/@types/**",
      "node_modules/.pnpm/@types+*/**",
    ],
  },
};

export default nextConfig;
