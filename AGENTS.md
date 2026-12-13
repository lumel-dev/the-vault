# AGENTS.md

Guía para quien toca el código de The Vault. Cómo se levanta y se despliega está en el
[README](README.md); el sistema visual, en [DESIGN.md](DESIGN.md).

## Comandos

```bash
pnpm dev / build / lint / typecheck / test
pnpm db:generate   # después de tocar src/lib/db/schema.ts
pnpm db:migrate    # aplica drizzle/ a la base del entorno (ENVIRONMENT decide cuál)
```

Antes de dar algo por hecho: `pnpm lint`, `pnpm typecheck`, `pnpm test` con Postgres local
(`tests/README.md`) y, si toca UI, verlo en el browser (las dos vistas, y el celular).

## Stack

Next 16 App Router (RSC + Server Actions, React Compiler) · React 19 · three.js + React Three Fiber
+ drei · Drizzle + `postgres-js` · Auth.js v5 beta (Credentials, JWT, scrypt) · Zod 4 · Tailwind v4
· shadcn/ui estilo `base-nova` (Base UI, no Radix) · dnd-kit (`core` + `sortable`) · sonner.

Claro y oscuro, sin `next-themes`: `src/lib/theme.ts` pone `data-theme` en `<html>` con un script
en el `<head>` (antes del primer pintado, sin destello) y sigue al sistema mientras no se elija
otro. Los colores son variables en `globals.css` (`:root` y `:root[data-theme="dark"]`); `dark:`
está redefinido para seguir a `data-theme`. **Nada de `text-white`/`bg-white` sobre colores del
tema**: sobre `bg-marker` va `text-on-marker`, y lo que va sobre cinta lleva `on-tape` (o es
`tape`), porque `--marker` en oscuro es tiza clara. El 3D recibe `theme` por prop (`SCENE` en
`VaultScene.tsx`).

## Idiomas (es/en)

- **Ningún texto de interfaz va inline**: todo está en `src/lib/i18n/es.ts` y `en.ts`. `en` tiene el
  tipo de `es`, así que una clave que falte no compila, y `tests/unit/i18n.test.ts` verifica que
  coincidan. Los textos con datos son funciones (`t.toast.moved(item, lugar)`).
- El idioma es del usuario (`users.locale`) y se cambia con `setLocaleAction`; antes de entrar sale
  del `Accept-Language`. En el server: `getMessages()` / `getUserLocale()`
  (`src/lib/i18n/server.ts`); en el cliente: `useI18n()`. El diccionario no viaja como prop del
  server al cliente porque tiene funciones. El canvas 3D es otro árbol de React: recibe `t` como
  prop.
- Las server actions devuelven los errores en el idioma del usuario (`session()` en cada archivo).
- **Los datos de catálogo se guardan en los dos idiomas**: `items.translations` tiene `{ es, en }`
  con título, sinopsis, género y tapa (TMDB tiene un póster por idioma). `localize()`
  (`src/lib/localized.ts`) elige qué mostrar; `VaultApp` usa la versión localizada para mostrar y
  `items` crudo para guardar. Al editar, lo cargado en el formulario pisa sólo el idioma del
  usuario.
- `completeTranslations` completa en segundo plano, de a 12, lo cargado desde TMDB sin
  traducciones; `VaultApp` la llama al abrir mientras queden.
- Los valores de las listas (formato: "Vinilo", "Casete") se guardan en castellano y se muestran
  con `t.options[valor]`: cambiar el idioma no cambia datos.
- Un elemento armado en el server y pasado como prop a un componente cliente (el botón de salir)
  lleva `key`: si no, React avisa al re-renderizar después de cambiar el idioma.

## Diseño (impeccable)

El mundo visual ("Mudanza": cemento, cartón kraft, cinta de papel, fibrón, un sticker de color por
tipo) se decidió con impeccable. `PRODUCT.md` tiene la verdad del producto, `DESIGN.md` el sistema
visual y `.impeccable/surfaces/` el contrato de la pantalla principal. Un cambio de UI respeta ese
contrato; uno que lo cambia, lo actualiza.

## Datos

- **Todo se filtra por `userId` de la sesión** (`requireUserId()` en `src/lib/auth/session.ts`).
  Nunca se confía en un id de usuario ni de contenedor que mande el browser: `checkContainer` en
  `src/lib/actions/items.ts` verifica que el contenedor sea del mismo usuario.
- **Login** (`src/lib/auth/credentials.ts`): 5 intentos por email cada 15 minutos, en memoria
  (`src/lib/rate-limit.ts`, el mismo de erp-base y mywallet: con varias instancias el límite se
  multiplica). El error es el mismo para contraseña incorrecta y para el límite, para no confirmar
  qué cuentas existen. `PASSWORD_MIN` (`src/lib/auth/rules.ts`) vale sólo para contraseñas nuevas:
  el login acepta cualquier largo, así que las cuentas viejas con contraseñas más cortas siguen
  entrando.
- **Contenedores** (`shelves`): `kind` es `shelf`, `box` o `cabinet` (`src/lib/containers.ts`).
  Borrar un contenedor deja todo sin ubicar.
- **Los estantes no se guardan, se calculan.** Estanterías y muebles miden 80 cm
  (`FURNITURE_WIDTH`) y `flowShelves` (`src/lib/scene-layout.ts`) reparte lo de cada uno, en el
  orden de `position`, como un texto en renglones: se llena el estante de arriba y lo que no entra
  pasa al siguiente. La escena, `whereabouts` ("Estante 2 · 3.º lugar") y `VaultApp.place` usan la
  misma función. Los estantes elegidos a mano (`shelves.levels`, `items.level`) se borraron en
  dos deploys: primero el código dejó de usarlas y después `0006` las borró (*expand/contract*).
- **Stickers** (`stickers`, `src/lib/stickers.ts`): son de cada usuario y cada objeto tiene uno
  (`items.sticker_id`). `base` es uno de `ITEM_TYPES` y **manda sobre el tipo**: al guardar,
  `items.type` pasa a ser la `base` del sticker (`resolveSticker`), así que campos, catálogos,
  forma 3D y orden siguen leyendo `type` como antes. Sin `stickerId` se usa el primero del tipo.
  `listStickers` crea los seis de fábrica si la cuenta no tiene ninguno (con un advisory lock por
  usuario). Los de fábrica tienen `name` nulo y se muestran con el nombre del tipo en el idioma
  de quien mira (`stickerLabel`). El tipo de un sticker con cosas no cambia, y borrar uno con
  cosas exige pasarlas a otro de la misma `base`: así nunca se pierden atributos. En el cliente,
  el color y el nombre salen de `useStickers()` (`StickersContext`); el 3D recibe `stickers` por
  prop (es otro árbol de React).
- **Series completas** (`src/lib/seasons.ts`): `series_seasons` guarda, por `external_id`
  ("tv:1399"), número y año de cada temporada según TMDB. Es catálogo, no de un usuario: no lleva
  `user_id`, y `listSeriesSeasons` sólo devuelve las series que el usuario tiene. La completa
  `refreshSeriesSeasons` en segundo plano (`VaultApp` la llama al abrir y cuando aparece una serie
  desconocida), y la vuelve a consultar a la semana. `seriesProgress` cruza eso con la colección del
  browser (con la cola aplicada), así que completar una serie se ve al instante, también sin señal.
  Una temporada sin año cuenta como salida.
- **Sagas** (`src/lib/sagas.ts`): `movie_sagas` dice de qué saga ("collection" de TMDB) es cada
  película (`saga_id` nulo = consultada, sin saga) y `sagas` guarda cada una con sus películas,
  año y título en los dos idiomas. Catálogo, como `series_seasons`. Las completa `refreshSagas`
  (película a los 30 días, saga a los 7) y, al cargar una película en un mueble, `ensureMovieSaga`
  la consulta antes de ubicarla. `groupOf` (`src/lib/siblings.ts`) es el único lugar que dice qué
  va junto: temporadas de una serie, películas de una saga (por estreno) o copias del mismo
  título. Lo usan la ubicación en el server, `applyOps` (recibe `sagas`) y `sortItems` (ordenar
  por nombre ubica la saga donde cae su primera película).
- **Elenco y creación** (`cast`, `creator` en `attributes`): los cinco primeros de los créditos de
  TMDB (`castLabel`, cortado en 200 caracteres en un nombre entero) y, en las series, `created_by`
  (el elenco sale de `aggregate_credits`, el de toda la serie). Llegan con `movieDetails` y
  `tvSeasons` al cargar. Lo cargado antes lo completa `completeCredits` en segundo plano
  (`VaultApp` la llama al abrir): consulta cada título una vez, lo guarda en `tmdb_credits`
  (catálogo; nulos = TMDB no tenía nada, no se vuelve a preguntar) y lo copia sólo a los objetos
  que no lo tienen. Son atributos comunes: "¿Lo tengo?" los encuentra sin nada especial.
- **Número de inventario**: sale de `users.inventory_seq` (un contador), no de `max()+1`, para que
  borrar el último no lo libere. Único por usuario.
- **`items` es una sola tabla para todos los tipos.** Lo propio de cada tipo va en `attributes`
  (JSONB, `Record<string, string>`), definido en `src/lib/item-types.ts`. `cleanAttributes`
  descarta todo lo que el tipo no declara.
- **Las tapas de catálogo no se guardan.** `cover_source` + `cover_ref` (`tmdb`, `openlibrary`,
  `coverartarchive`) y `src/lib/covers.ts` arma la URL. `isValidCover` rechaza URLs completas.
  `images.unoptimized` está a propósito: el optimizador de Next cachearía las tapas en el disco del
  contenedor.
- **Las tapas subidas a mano sí** (`upload` + el id de la fila en `covers`, bytea). El browser las
  achica antes (`shrinkImage`: 800 px, WebP o JPG en Safari) para que la base no crezca de más; el
  techo es 10 MB (`serverActions.bodySizeLimit` en `next.config.ts` y `MAX_BYTES`, que van juntos).
  `uploadCoverAction` mira el tipo por los primeros bytes, no por lo que dice el browser. Se
  sirven en `/api/tapas/<id>` sólo a su dueño, `immutable`. Se borran al borrar el objeto o
  cambiarle la tapa (`dropUploadedCover`, que es `server-only` y **no** una action: recibe el
  usuario). Una subida y después cancelada queda huérfana: pesa decenas de KB. El service worker
  no cachea `/api/*`, así que sin señal se ven sólo si el browser ya las tenía en su caché.
- **Nada repetido** (`src/lib/duplicates.ts`, una regla para el formulario, `validateOp` y el
  server): mismo tipo y misma temporada, y mismo id de catálogo si los dos lo tienen; si no, el
  mismo nombre normalizado en cualquier idioma guardado. El server lo vuelve a chequear en
  `createItem`/`updateItem` contra los objetos del usuario de ese tipo.
- **Agregar varios** (`ItemForm`): el buscador elige el objeto del formulario y además una lista de
  `Extra` (otras temporadas, otras películas de la saga vía `sagaMoviesAction`, otros libros o
  discos). Cada extra es un `createItem` propio con el mismo sticker y lugar; las temporadas
  (`sameWork`) heredan formato, género y sinopsis del formulario. Los extras son de la ronda del
  buscador (`pickerKey`): "cargar otro" los descarta, y marcar algo de otro tipo empieza de nuevo. Desde la ficha,
  `ItemPanel` agrega una temporada o película que falta copiando sticker, lugar y formato.
  El lugar de lo nuevo lo decide `placeFrom` en `ItemForm`, de mayor a menor: elegido a mano,
  hermanos (`placeLikeSiblings`), el estante abierto en la sidebar (`defaultShelfId`:
  `undefined` = "Toda la casa", `null` = "Sin ubicar") y el estante que se llama como el sticker
  (`shelfForSticker` en `stickers.ts`: el nombre propio, o el del tipo en los dos idiomas, en
  singular y plural). Cambiar el sticker recalcula el lugar sólo si salió del sticker o quedó en
  nada; editar algo que ya existe no lo mueve.
- **Tapas y CORS**: todas las `<img>` de tapas van con `crossOrigin="anonymous"`. TMDB sólo manda
  `Access-Control-Allow-Origin` cuando el pedido trae `Origin`; si un `<img>` común cachea la
  copia sin el header, la textura del 3D queda bloqueada. `Cover` y `useCover` reintentan una vez
  con `?cors=1` (otra entrada de caché), y `Cover` revisa al montar si la imagen ya falló antes de
  hidratar, porque ese `onError` React no lo ve.
- **TMDB siempre con idioma**: `es-MX` o `en-US` según `TMDB_LANGUAGE` en `src/lib/i18n` (ya no
  es una variable de entorno).
- **TMDB sólo desde el server** (`src/lib/tmdb.ts`, expuesto por `src/lib/actions/tmdb.ts`): el
  token nunca llega al browser. Las tapas sí se piden desde el browser (TMDB manda CORS `*`, que
  es lo que permite usarlas como textura en WebGL).

## La colección en el browser

La página manda **toda** la colección del usuario (`listItems`), pensada para 100 a 500 objetos.
Búsqueda (`src/lib/search.ts`), filtros y orden (`src/lib/sort.ts`) corren en el cliente: "¿lo
tengo?" contesta sin esperar la red. La URL refleja el estado: `replaceState` para todo, salvo
que pasar de búsqueda vacía a con texto deja una entrada marcada (`vaultSearch`) con `pushState`
—Atrás la borra y enfoca el campo— y vaciarla con la cruz o el logo hace `history.back()` para no
dejar un Atrás que no hace nada.

La búsqueda tiene **campos con peso** (`prepareSearch` + `searchPrepared`, una preparación por
colección): título (`name` + `aliases`) es el nivel 1 —con comodín de números, "se7en"~"seven", y
difusa por distancia de edición de Damerau-Levenshtein, un error en palabras de 5 a 8 letras y
dos desde 9, sólo si ningún título coincide tal cual—; personas (`cast`, `director`, `creator`,
`author`, `artist`) el 3, por prefijo de palabra; el resto de los datos (marca, modelo, género,
año, formato, temporada, plataforma, editorial, ISBN, inventario) el 4; y la sinopsis el 5, sólo
palabra entera y sólo cuando no hay ninguna otra coincidencia ("mission" no trae toda sinopsis que
la dice). Cada `SearchHit` trae `level`: con búsqueda la grilla va en dos bloques ("En el título",
"En el elenco y otros datos") y el reorden arrastrando se apaga, porque el orden que se ve no es
el guardado; soltar sobre un estante del riel o de la grilla sigue andando. `matcher` queda para
la filmografía por persona en TMDB. La columna `items.search_text` con su índice `pg_trgm` quedó
de la primera versión, cuando se buscaba en SQL; hoy no la usa la app.

## Orden y arrastre

- `items.position` es un orden **global por usuario**. Cada contenedor muestra sus objetos en ese
  orden (y de ahí salen sus estantes). Lo que llega a un mueble, nuevo o movido, va al final
  (`max(position) + 1`, el último estante con lugar); lo que queda sin ubicar, primero
  (`min(position) - 1`). Excepción: si en ese mueble ya están sus hermanas (otras temporadas, otras
  películas de la saga, ver `groupOf`), `besideSiblings` lo pone al lado, en su orden
  (`src/lib/siblings.ts`).
- `reorderItems(ids)` y `placeItem(id, contenedor, lugar)` **reparten entre los objetos
  tocados las posiciones que ya ocupaban**: lo que no se ve no se mueve. Está cubierto por tests
  de integración; si cambia el modelo de orden, esos tests son el contrato.
- "Acomodar así" (vista Mueble) aplica un orden (`sortItems`) a un contenedor con `reorderItems`:
  cambia el orden guardado, estante por estante, sin cambiar a nadie de estante. En la grilla, un
  orden distinto del propio sólo ordena la vista y apaga el reorden (las tarjetas no son droppables),
  pero se puede seguir arrastrando a un contenedor del riel.
- Sin `orden` en la URL la grilla va por nombre (`DEFAULT_SORT`). En "Toda la casa" se agrupa por
  contenedor (`gridGroups`, en el orden del riel y "Sin ubicar" al final); `gridItems` es la
  concatenación de los grupos, así los índices del reorden son los de lo que se ve. Soltar una
  tarjeta sobre otra de otro contenedor la mueve a ese contenedor.
- Los estantes se reordenan arrastrando desde dos lados: la sección de la grilla
  (`sort-shelf:`) y la fila de la sidebar (`rail-shelf:`, `useSortable` en `Row` de
  `ContainerRail`, `rectSortingStrategy` para la fila horizontal del celular). Los dos pasan por
  el mismo `arrayMove` + `reorderShelves`; tras soltar, el click que el navegador dispara igual se
  ignora con `dragEndAt` para no entrar al estante.
- Selección múltiple: en la compu, Ctrl/Cmd/Shift+click o el rectángulo; en el celular, el botón
  "Seleccionar" de la grilla prende el modo `selecting` y tocar suma o saca (`onOpen`), con tilde
  en la tarjeta (`marked` en `ItemCard`) y barra fija abajo ("Mover a…" → `moveManyTo`, "Todos",
  "Listo"). Se sale con Listo, Escape, el logo, cambiando de estante o yendo a Mueble.
- La densidad de la grilla (`covers`, `small`, `list`, `spines`, en `ItemCard.tsx`) es del browser
  (localStorage), como la vista. Los lomos toman ancho y alto de `itemShape` y el color de
  `src/lib/spines.ts`, el mismo módulo que usa el 3D (sin three.js, para no cargarlo en la grilla).
- Toda escritura pasa por la cola de cambios (ver "Sin señal"): `useVault().mutate(op)` valida,
  la aplica al instante sobre la copia del browser y la manda. Nada en la UI llama a las actions
  de escritura directamente.
- Grilla: dnd-kit. Los contenedores del riel son droppables con id `shelf:<uuid|none>`.
  `DndContext` lleva `id` fijo: sin él, `aria-describedby` no coincide entre server y cliente.
- Borrar es diferido: el objeto se tacha y el `deleteItem` se encola a los 5 segundos si no se deshizo.
  Si se cierra la pestaña antes, no se borra (falla para el lado seguro).

## Sin señal (PWA)

La app abre y se usa sin conexión, y lo hecho sin señal se sube al volver. El modelo es el de las
pantallas del chofer de erp-base (fase 17.5).

- **La cola es la única forma de escribir**, haya señal o no (`src/lib/offline/`). Un cambio es un
  `Op` (`ops.ts`): `useVault().mutate(op)` (`VaultStore.tsx`) lo valida con `validateOp`, lo guarda
  en IndexedDB (`idb.ts`) y lo manda (`sync.ts`) a `/api/sync`, que lo aplica **con las mismas
  server actions** (`server.ts`). Un solo camino: el modo sin señal no es un caso raro que se
  prueba poco. Un cambio nuevo es: su `Op`, su caso en `applyOp`/`validateOp`, en `opSchema` y en
  `run()` de `server.ts`.
- **Lo que se ve es la última colección del server con la cola aplicada** (`applyOps`, puro y con
  tests). Hace lo mismo que el server con el orden de la lista, sin tocar `position`, y tiene que
  ser idempotente: cada cambio se vuelve a aplicar sobre cada colección nueva hasta que esta lo
  trae. Lo `sent` (confirmado) se borra de la cola cuando llega una colección pedida después.
- **Lo que se crea lleva el id del browser** (`crypto.randomUUID()`); `createItem`, `createShelf`
  y `createSticker` lo aceptan y, si ya existe, devuelven el que había (sin gastar otro número de
  inventario). Borrar algo que ya no está cuenta como hecho. Por eso reenviar es seguro.
- **`UserError` vs. inesperado** (`src/lib/action-result.ts`): un error para el usuario vuelve
  con su texto y el cambio se descarta con un toast; cualquier otro vuelve con `retry` y la cola lo
  reintenta (el lote se corta ahí). Una action nueva tira `UserError` para lo que es del usuario.
- **Cuándo se manda**: al encolar, al abrir, al volver la señal (`online`), al volver a la pestaña
  y cada 20 s con cosas pendientes. Una corrida a la vez, también entre pestañas
  (`navigator.locks`); las otras pestañas se enteran por `BroadcastChannel`. Con algo confirmado,
  `router.refresh()` trae la colección nueva. Con la cola vacía se pregunta a `/api/health` si hay
  red (`navigator.onLine` dice `true` con wifi sin internet o con el server caído), y sin señal se
  sigue probando cada 20 s para que el aviso se vaya solo.
- **La colección guardada** (IndexedDB, por usuario) y la de la página se comparan por
  `renderedAt`, la hora del server (`page.tsx`), no la del teléfono. Gana la más nueva.
- **Service worker** (`public/sw.js`, escrito a mano, sólo en producción): estáticos con hash,
  tapas ya vistas (sólo CORS, por el 3D) y **la página `/`**, que trae la colección: se guarda sólo
  si tiene la marca `data-vault-shell`, se sirve sólo sin red (o con 5xx) y se borra al pasar por
  `/login` o `/registro` (junto con la colección de IndexedDB, `ForgetDevice`). Lo pendiente se
  conserva: lleva `userId` y `/api/sync` no lo aplica con otra sesión. Nunca cachea pedidos RSC,
  `/api/*` ni POST.
- **Instalable**: `src/app/manifest.ts` con íconos 192/512 + maskable (`scripts/icons.mjs`) y
  capturas `narrow`/`wide` (con ellas Chrome muestra el instalador grande). El diagnóstico de
  Chrome es `Page.getInstallabilityErrors` por CDP, con un perfil normal: en incógnito siempre
  da `in-incognito`.
- Abierta desde el caché, la página trae los filtros de cuando se guardó: `VaultApp` relee la URL
  al montar (`readUrl`).
- Lo que necesita red de verdad (buscar en catálogos, cambiar el idioma, `completeTranslations`)
  falla sin romper: `useLiveSearch` expone `failed` y el formulario dice que se complete a mano.

## Server Actions después de un deploy (`src/lib/recuperacion-deploy.ts`)

Cada build genera ids nuevos para las Server Actions y Coolify reemplaza el contenedor: una pestaña
abierta antes del deploy llama a actions que el server nuevo no conoce ("Failed to find Server
Action"). Con un solo contenedor no hay forma soportada de mantener los ids viejos (fijar
`NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` no lo hace), así que se recarga **sin perder lo escrito**:

- `RecuperacionDeploy` (root layout) envuelve `window.fetch` una vez. Si una action vuelve con
  `x-nextjs-action-not-found: 1`, saca una foto de los campos de la página a `sessionStorage`,
  recarga, y la promesa de la action no se resuelve nunca (no llega a mostrarse un error). Después
  de recargar vuelve a llenar los campos y lo avisa.
- `AvisoVersionNueva` (`src/components/pwa/`) mira `/api/version` (el `.next/BUILD_ID` del server) cada minuto y al volver a la pestaña; su botón "Recargar" pasa por el mismo `recargarConFormularios()`.
- **La foto se saca sólo en una recarga por deploy**, no en cada tecla: si no, un formulario ya
  guardado reaparecería lleno y se podría mandar dos veces. Nunca guarda contraseñas, archivos,
  ocultos ni lo que esté dentro de `[data-no-recuperar]`: un campo sensible se marca así.
- Los campos se reconocen por `id`/`name`, y si no tienen, por su posición entre los del mismo
  tipo. Un campo de texto sólo se llena si sigue vacío o con su valor inicial. Los editores de texto enriquecido (`contenteditable`, como TipTap) se
  recuperan escribiendo su HTML en el DOM, que ProseMirror pasa a su estado; los widgets sin input
  nativo (combobox, date pickers) no.
- Si la action sigue sin existir dentro de los 30 s de una recarga forzada, no se vuelve a recargar
  (antirrebote): falla como antes.
- Es una copia de la de `erp-base`: un arreglo ahí se trae acá. Los textos están en `deploy` de `src/lib/i18n/`.
- No se pisa con la cola de cambios sin señal (`VaultStore`): esa sube por `/api/sync`, que no es una action.

## Vista 3D

- **Habitación en L** (`foldIntoL`): el layout arma una fila y después la pliega; los primeros
  muebles van contra la pared izquierda (x = 0, girados 90°) y el resto, con la mesa, contra la del
  fondo (z = 0). Cada mueble tiene `origin` y `rotationY`; `toWorld`/`toLocal` pasan entre las
  coordenadas de la fila (las de los objetos y estantes) y la habitación. Con menos de tres
  muebles no hay L.
- `src/lib/scene-layout.ts` es puro: medidas reales de cada objeto (`itemShape`), dónde va cada
  mueble y cada objeto, y los huecos donde se puede soltar (`dropTarget`). Tiene tests; la escena
  sólo dibuja.
- `src/components/vault3d/VaultScene.tsx` se carga con `next/dynamic` sin SSR: la grilla y la
  búsqueda no esperan a three.js. `frameloop="demand"`: sólo se dibuja cuando algo cambia
  (`invalidate()`), por la batería del celular. Sombras sólo con puntero fino (no en touch).
- **Lomos en un atlas** (`buildSpineAtlas`): 512 lomos por textura de 2048 px, cada celda dibujada
  en milímetros del lomo real. Cada objeto tiene su geometría con las UV de la cara del lomo
  apuntando a su celda. Una textura por lomo serían cientos de subidas a la GPU.
- Los materiales compartidos (el plástico negro de las cajas) **no se modifican** para apagar lo
  que no coincide: `dimmed()` usa copias cacheadas.
- Las flechas de búsqueda van fuera del grupo que se anima, en coordenadas del mundo, con el ancho
  del propio lomo: con círculos, los de lomos vecinos se pisaban.
- Arrastre 3D: con mouse arranca a los 6 px; con el dedo, a los 250 ms sin moverse (si no,
  deslizar mueve la cámara). Como los muebles miran a dos paredes, el rayo del puntero se prueba
  contra el frente de cada estante en las coordenadas de su mueble y gana el más cercano. Soltar a
  menos de 12 px de donde se agarró no mueve nada. El 3D manda estante y lugar en el estante;
  `VaultApp.place` los pasa a lugar dentro del mueble para `placeItem`. Dentro del mismo estante, el lugar se cuenta sin
  el objeto que se mueve.
- Lo elegido nunca se apaga por la búsqueda (si no, su tapa quedaba casi invisible).
- El 3D no es accesible por teclado: todo lo que hace tiene equivalente en la grilla.

## Deploy

- Coolify arma la imagen con el `Dockerfile` a partir de lo que hay en git. **Git no guarda carpetas
  vacías**: `public/` tiene que tener al menos un archivo (`robots.txt`) o el `COPY` del Dockerfile
  falla. Antes de un cambio que toque el `Dockerfile` o las dependencias, construí la imagen como
  Coolify, con `git archive HEAD | docker build -` (o `ldt docker check`).
- **Este repo no tiene CI ni Dependabot, a propósito**: es un proyecto que nadie paga y no tiene
  que gastar minutos de Actions ni generar PRs de dependencias. Lint, tipos, tests y build se
  corren en local antes del push; las dependencias se suben a mano cuando se toca el repo.
  **Node (Dockerfile) y pnpm (`packageManager`) sí van alineados con el resto de los repos**: si
  no, `ldt tools sync` deja la máquina en otra versión y el repo deja de andar en local. Entran
  en cada tanda de "Herramientas · subir …" y de bumps de Node, por commit directo a `main` con
  `ldt docker check` antes.

## Migraciones

- Se generan con `pnpm db:generate` y se commitean en `drizzle/`. **No se usa `db:push`.**
- Corren solas al arrancar el server de producción (`src/instrumentation.ts`).
  `outputFileTracingIncludes` mete `drizzle/` en el bundle standalone.
- Si la base no atiende (`isConnectionError`, `src/lib/db/retry.ts`), se reintenta un minuto con
  esperas crecientes; un error de SQL sale enseguida. Si igual falla, `register()` hace
  `process.exit(1)`: Next, cuando `register()` tira, deja el proceso vivo respondiendo 500 a todo
  lo dinámico (y sirviendo `public/`), y así quedó The Vault caído días después de un reinicio.
- Agregar una columna `NOT NULL` a una tabla con datos va en pasos dentro de la migración
  (nullable, backfill, `SET NOT NULL`), como `0002_contenedores_e_inventario.sql`.
- SQL que Drizzle no sabe generar (extensiones, funciones) va en una migración custom:
  `pnpm drizzle-kit generate --custom --name <nombre>`.
- Cambios compatibles hacia atrás (*expand/contract*): un rollback en Coolify vuelve a la imagen
  anterior sin deshacer la migración.

## UI

- Los componentes de `src/components/ui/` vienen de shadcn (`base-nova`). Al agregar uno con el
  CLI, revisar que importe `cn` de `@/lib/utils` y no de un paquete `cn` de npm (el CLI lo hizo
  una vez y lo instaló como dependencia).
- **Todo buscador busca mientras se tipea**, sin botón (Enter busca ya). Los que van a la red usan
  `useLiveSearch` (`src/lib/use-live-search.ts`): espera a que se deje de tipear y descarta las
  respuestas viejas. MusicBrainz admite un pedido por segundo: `searchAlbums` los espacia en el
  server.
- **El buscador del formulario busca en todos los catálogos a la vez** (`CatalogSearch` en
  `ItemForm`): un `ResultGroup` por fuente (películas y series en TMDB, libros, discos), cada uno
  con su espera, su descarte de respuestas viejas y su "Ver más". Lo escrito vive en `ItemForm`
  y llega a cada grupo por prop (un efecto dispara la búsqueda). Elegir algo pone el tipo y el
  sticker solos (`choose`); el grupo del tipo elegido va primero.
- **Búsqueda por persona** (`searchTmdbPeople`, el grupo "Con <persona>"): la API de TMDB no busca
  por actor ni tiene búsqueda difusa (buscar "seven" no trae "Se7en"). Se prueba lo escrito como
  nombre y, si no, partido en nombre + título ("seven brad pitt"); el título filtra la filmografía
  con `matcher` de `src/lib/search.ts`, exacto y difuso a la vez. El nombre tiene que tener las
  palabras enteras, y con una sola palabra, una popularidad mínima: si no, "toy story" o "matrix"
  traían a gente que se llama parecido. Fuera de talk shows, noticias, reality y "Self".
- **MusicBrainz** busca sin campo sólo en el título: `albumQuery` pide cada palabra en
  `releasegroup` o `artistname`. **No `artist`**: con más de una palabra contesta 503 siempre. Igual
  da 503 seguido cuando está cargado; `searchAlbums` reintenta dos veces.
- **Los catálogos traen de a 12 (`PAGE_SIZE`) y "Ver más" pide la tanda siguiente** de la misma
  búsqueda con `offset` (`usePagedResults`, `src/lib/use-paged-results.ts`). TMDB pagina de a 20
  fijo: `searchTmdb` pide las dos páginas que cubre una tanda y corta. Una tanda que llega después
  de buscar otra cosa se descarta, y lo repetido entre tandas (pasa en MusicBrainz) no se muestra
  dos veces.
- **Todo lo que se abre se cierra con un click afuera**, no sólo con la cruz. Los diálogos (Base UI)
  ya lo hacen; la ficha de un objeto (`ItemPanel`) no es un diálogo y la cierra un listener de
  `VaultApp`. Lo que elige otro objeto sin cerrarla (tarjetas, la lista de coincidencias) lleva
  `data-keeps-selection`; el 3D se maneja solo (`onPointerMissed`) y lo que vive en un portal
  (diálogos, avisos) no la toca.
- `<select>` nativo (`NativeSelect`) en vez del Select de Base UI: en el celular abre el selector
  del sistema.
- Las filas que se deslizan en el celular usan `no-scrollbar`; las grillas que las contienen usan
  columnas `minmax(0,1fr)` (también el `<nav>` del riel) para que no estiren la página.
- Las fuentes del canvas se leen de las variables de `next/font` (`--font-sans-app`,
  `--font-marker-app`) y el atlas se dibuja después de `document.fonts.ready`.

## Headers de seguridad

`next.config.ts` manda en todas las rutas un Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff` y `Referrer-Policy` (revisión de seguridad 2026-12; Cloudflare no agrega ninguno en este dominio). **Si la app empieza a cargar algo de otro dominio** —un script, un `fetch` desde el navegador, un iframe, un video— **hay que sumarlo al CSP**, o el navegador lo bloquea y el único rastro es un "Refused to…" en la consola. Las imágenes ya aceptan cualquier `https:`.
