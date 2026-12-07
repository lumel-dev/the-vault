/**
 * Que un deploy no le borre a nadie lo que estaba cargando.
 *
 * Cada build de Next genera ids nuevos para las Server Actions, y Coolify reemplaza el contenedor:
 * una pestaña abierta desde antes del deploy llama a una action que el server nuevo ya no conoce
 * ("Failed to find Server Action"). No hay forma soportada de evitarlo con un solo contenedor, así
 * que la salida es recargar, pero **sin perder lo escrito**:
 *
 * 1. `guardarFormularios()` saca una foto de los campos de la página a `sessionStorage`.
 * 2. `recargarConFormularios()` guarda la foto y recarga. La usan el aviso de versión nueva y la
 *    detección de abajo.
 * 3. `instalarDeteccionActionVieja()` envuelve `window.fetch` (el cliente de Next lo llama en cada
 *    action) y, cuando el server responde `x-nextjs-action-not-found`, recarga con la foto en vez
 *    de dejar que la action tire error. Así no hay que tocar cada formulario.
 * 4. `restaurarFormularios()` vuelve a llenar los campos después de la recarga, una sola vez.
 *
 * La foto se guarda sólo cuando la recarga la provoca un deploy, no en cada tecla ni en cada
 * recarga: si no, un formulario ya guardado reaparecería lleno y se podría cargar dos veces.
 * Nunca se guardan contraseñas, archivos, campos ocultos ni los marcados con
 * `data-no-recuperar`.
 *
 * Además de inputs, textareas y selects, recupera los editores de texto enriquecido
 * (`contenteditable`, como TipTap): se guarda su HTML y se vuelve a escribir en el DOM, que
 * ProseMirror lee y pasa a su estado.
 */

const CLAVE = 'recuperacion-deploy';
const CLAVE_ULTIMA_RECARGA = 'recuperacion-deploy:ultima-recarga';
const HEADER_ACTION_NO_ENCONTRADA = 'x-nextjs-action-not-found';
/** Si la action sigue sin existir apenas recargamos, no se vuelve a recargar: sería un bucle. */
const ANTIRREBOTE_MS = 30_000;
/** La foto vieja no se restaura: después de media hora ya no es "lo que estaba cargando". */
const VIGENCIA_MS = 30 * 60_000;
/** Cuánto se espera a que aparezcan los campos (un formulario puede montarse después de cargar datos). */
const ESPERA_CAMPOS_MS = 15_000;

type Campo = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

type ValorCampo = { clave: string; tipo: string; valor: string | string[] | boolean };

type Foto = { url: string; guardada: number; campos: ValorCampo[] };

const TIPOS_EXCLUIDOS = new Set(['password', 'file', 'hidden', 'submit', 'button', 'reset', 'image']);

function urlActual() {
  return window.location.pathname + window.location.search;
}

function camposDeLaPagina(): Campo[] {
  return Array.from(document.querySelectorAll<Campo>('input, textarea, select')).filter((el) => {
    if (el.closest('[data-no-recuperar]')) return false;
    if (el instanceof HTMLInputElement && TIPOS_EXCLUIDOS.has(el.type)) return false;
    if (el.autocomplete?.startsWith('cc-') || el.autocomplete === 'one-time-code') return false;
    return true;
  });
}

const TIPO_EDITABLE = 'contenteditable';

/** Los editores de texto enriquecido de la página, sin contar los anidados en otro. */
function editablesDeLaPagina(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[contenteditable="true"], [contenteditable=""]'),
  ).filter(
    (el) =>
      !el.closest('[data-no-recuperar]') &&
      !el.parentElement?.closest('[contenteditable="true"], [contenteditable=""]'),
  );
}

function editableVacio(el: HTMLElement) {
  return (el.textContent ?? '').trim() === '' && !el.querySelector('img, video, iframe');
}

function tipoDe(el: Campo) {
  return el instanceof HTMLInputElement ? el.type : el.tagName.toLowerCase();
}

/**
 * Cómo se reconoce el mismo campo después de recargar: por `id` o `name` si los tiene; si no, por
 * su posición entre los campos del mismo tipo. La posición puede cambiar si el deploy tocó ese
 * formulario: por eso se restaura sólo si el tipo coincide y el campo de texto sigue vacío o con
 * su valor inicial.
 */
function clavesDe(campos: Campo[]): string[] {
  const usadas = new Map<string, number>();
  return campos.map((el) => {
    const base =
      el.id && !/^(:r|«r|_r_)/.test(el.id)
        ? `id:${el.id}`
        : el.name
          ? `name:${el.name}`
          : `pos:${tipoDe(el)}`;
    const n = usadas.get(base) ?? 0;
    usadas.set(base, n + 1);
    return `${base}#${n}`;
  });
}

/**
 * El valor a guardar, o `null` si el campo está vacío. No se compara contra `defaultValue` para
 * saber si "lo tocaron": React copia el valor de un input controlado a ese atributo, así que lo
 * escrito parecería el valor por defecto y no se guardaría.
 */
function valorDe(el: Campo): ValorCampo['valor'] | null {
  if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
    return el.checked;
  }
  if (el instanceof HTMLSelectElement && el.multiple) {
    return Array.from(el.selectedOptions).map((o) => o.value);
  }
  return el.value !== '' ? el.value : null;
}

function mismoValor(el: Campo, valor: ValorCampo['valor']) {
  if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
    return el.checked === valor;
  }
  if (el instanceof HTMLSelectElement && el.multiple && Array.isArray(valor)) {
    const actual = Array.from(el.selectedOptions).map((o) => o.value);
    return actual.length === valor.length && actual.every((v) => valor.includes(v));
  }
  return el.value === valor;
}

/** Guarda en `sessionStorage` lo que hay escrito en la página. Devuelve si había algo. */
export function guardarFormularios(): boolean {
  try {
    const campos = camposDeLaPagina();
    const claves = clavesDe(campos);
    const valores: ValorCampo[] = [];
    campos.forEach((el, i) => {
      const valor = valorDe(el);
      if (valor !== null) valores.push({ clave: claves[i], tipo: tipoDe(el), valor });
    });
    editablesDeLaPagina().forEach((el, i) => {
      if (!editableVacio(el)) {
        valores.push({ clave: `${TIPO_EDITABLE}#${i}`, tipo: TIPO_EDITABLE, valor: el.innerHTML });
      }
    });
    if (valores.length === 0) {
      sessionStorage.removeItem(CLAVE);
      return false;
    }
    const foto: Foto = { url: urlActual(), guardada: Date.now(), campos: valores };
    sessionStorage.setItem(CLAVE, JSON.stringify(foto));
    return true;
  } catch {
    // sessionStorage lleno o bloqueado: se recarga igual, que es lo que había antes.
    return false;
  }
}

/** Guarda lo escrito y recarga. Lo usan el aviso de versión nueva y la detección de actions viejas. */
export function recargarConFormularios() {
  guardarFormularios();
  try {
    sessionStorage.setItem(CLAVE_ULTIMA_RECARGA, String(Date.now()));
  } catch {
    // sin sessionStorage no hay antirrebote, pero tampoco foto que perder
  }
  window.location.reload();
}

function recargoHacePoco() {
  try {
    const ultima = Number(sessionStorage.getItem(CLAVE_ULTIMA_RECARGA) ?? 0);
    return Date.now() - ultima < ANTIRREBOTE_MS;
  } catch {
    return false;
  }
}

let instalada = false;

/**
 * Envuelve `window.fetch` para reconocer la respuesta del server a una action que no existe en su
 * build. En ese caso guarda lo escrito y recarga, y la promesa de la action no se resuelve nunca:
 * la página se va antes de que el componente muestre un error.
 */
export function instalarDeteccionActionVieja() {
  if (instalada || typeof window === 'undefined') return;
  instalada = true;
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    const res = await fetchOriginal(...args);
    if (res.headers.get(HEADER_ACTION_NO_ENCONTRADA) === '1' && !recargoHacePoco()) {
      recargarConFormularios();
      return new Promise<Response>(() => {});
    }
    return res;
  };
}

function asignar(el: Campo, valor: ValorCampo['valor']) {
  if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
    // React escucha el click en checkboxes y radios: así se entera del cambio.
    if (el.checked !== valor) el.click();
    return;
  }
  if (el instanceof HTMLSelectElement && el.multiple && Array.isArray(valor)) {
    for (const o of Array.from(el.options)) o.selected = valor.includes(o.value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  // En un input controlado por React hay que pasar por el setter nativo; si no, React pisa el valor.
  const proto = Object.getPrototypeOf(el) as object;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, valor as string);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * Si lo recuperado quedó fuera de la pantalla (el navegador repone el scroll antes de que la página
 * termine de armarse), se lleva a la vista: el aviso dice "revisalo" y tiene que verse qué.
 */
function llevarALaVista(el: HTMLElement | null) {
  if (!el) return;
  const { top, bottom } = el.getBoundingClientRect();
  if (top < 0 || bottom > window.innerHeight) el.scrollIntoView({ block: 'center' });
}

function borrarFoto() {
  try {
    sessionStorage.removeItem(CLAVE);
  } catch {
    // nada que borrar
  }
}

/**
 * Si la página se recargó por un deploy, vuelve a llenar los campos que tenía. Espera a que
 * aparezcan (hasta `ESPERA_CAMPOS_MS`) y llama a `alTerminar` con cuántos restauró.
 * Devuelve una función para cortar la espera.
 */
export function restaurarFormularios(alTerminar: (restaurados: number) => void): () => void {
  let foto: Foto | null = null;
  try {
    const crudo = sessionStorage.getItem(CLAVE);
    foto = crudo ? (JSON.parse(crudo) as Foto) : null;
  } catch {
    foto = null;
  }
  if (!foto || foto.url !== urlActual() || Date.now() - foto.guardada > VIGENCIA_MS) {
    borrarFoto();
    return () => {};
  }

  const pendientes = new Map(foto.campos.map((c) => [c.clave, c]));
  let restaurados = 0;
  let primero: HTMLElement | null = null;

  const intentar = () => {
    const campos = camposDeLaPagina();
    const claves = clavesDe(campos);
    campos.forEach((el, i) => {
      const guardado = pendientes.get(claves[i]);
      if (!guardado || guardado.tipo !== tipoDe(el)) return;
      pendientes.delete(claves[i]);
      if (mismoValor(el, guardado.valor)) return;
      // Un campo de texto que la página ya llenó con otra cosa (un dato nuevo) no se pisa.
      const esTexto = !(el instanceof HTMLSelectElement) && !(
        el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')
      );
      if (esTexto && el.value !== '' && el.value !== el.defaultValue) return;
      asignar(el, guardado.valor);
      restaurados++;
      primero ??= el;
    });
    editablesDeLaPagina().forEach((el, i) => {
      const clave = `${TIPO_EDITABLE}#${i}`;
      const guardado = pendientes.get(clave);
      if (!guardado || typeof guardado.valor !== 'string') return;
      pendientes.delete(clave);
      // Recién montado, el editor tiene lo que la página carga (vacío, o lo guardado si se está
      // editando algo que existía): es su valor inicial, como un input con su `defaultValue`.
      if (el.innerHTML === guardado.valor) return;
      el.innerHTML = guardado.valor;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      restaurados++;
      primero ??= el;
    });
  };

  let terminado = false;
  const terminar = () => {
    if (terminado) return;
    terminado = true;
    observer.disconnect();
    clearTimeout(limite);
    // Se borra recién acá, no al leerla: en desarrollo StrictMode monta, desmonta y vuelve a
    // montar, y si la primera pasada la borraba, la segunda ya no la encontraba.
    borrarFoto();
    llevarALaVista(primero);
    alTerminar(restaurados);
  };

  const observer = new MutationObserver(() => {
    intentar();
    if (pendientes.size === 0) terminar();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  const limite = setTimeout(terminar, ESPERA_CAMPOS_MS);

  intentar();
  if (pendientes.size === 0) terminar();

  return () => {
    terminado = true;
    observer.disconnect();
    clearTimeout(limite);
  };
}
