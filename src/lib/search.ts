/**
 * La búsqueda de la colección, en el browser. Corre sobre la colección entera que ya está cargada,
 * así que contesta "¿lo tengo?" al instante, también en el celular y con mala señal.
 *
 * Los campos tienen peso: el título (nombre y títulos en otros idiomas) es el nivel 1; un error de
 * tipeo en el título, el 2; el elenco y la creación (atrutos `cast`, `director`, `creator`,
 * `author`, `artist`), el 3; el resto de los datos (marca, modelo, género, año, formato, temporada,
 * plataforma, editorial, ISBN, número de inventario), el 4; y la sinopsis, el 5 — sólo palabra
 * entera y sólo cuando nada coincide en los otros campos, así "Mission" no trae toda película cuya
 * sinopsis dice "mission".
 *
 * Cómo coincide cada palabra: en el título, como pedazo de palabra ("man" encuentra Batman) y con
 * números como comodines ("se7en" encuentra "seven"); en personas y datos, desde el comienzo de una
 * palabra ("pitt" encuentra a Brad Pitt, "ana" no encuentra "Mariana"); en la sinopsis, palabra
 * entera. La tolerancia a errores de tipeo (distancia de edición) es sólo para el título, y sólo
 * para las palabras que ningún título contiene tal cual: si "lost" encuentra Lost, no se suma Los
 * Soprano.
 */

export interface Searchable {
  name: string;
  brand?: string | null;
  model?: string | null;
  description?: string | null;
  attributes: Record<string, string>;
  inventoryNumber?: number;
  /** Títulos en los otros idiomas (`localize`): "Pulp Fiction" encuentra "Tiempos violentos". */
  aliases?: string[];
}

export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** Los atributos que hablan de personas: el nivel "elenco y creación". */
const PEOPLE_ATTRS = new Set(["cast", "director", "creator", "author", "artist"]);

function words(text: string): string[] {
  return text.split(/[^a-z0-9]+/).filter(Boolean);
}

interface Fields {
  /** Título normalizado (nombre + aliases) y sus palabras. */
  title: string;
  titleWords: string[];
  /** Elenco, dirección, creación, autor y artista: búsqueda desde el comienzo de palabra. */
  peopleWords: string[];
  /** Marca, modelo, el resto de los atributos y el número de inventario. */
  dataWords: string[];
  /** La sinopsis: palabra entera y sólo como último recurso. */
  synopsisWords: Set<string>;
}

/** Los campos normalizados de un objeto, listos para buscar. Se arman una vez por colección. */
export interface Prepared<T extends Searchable> {
  item: T;
  fields: Fields;
}

export function prepareSearch<T extends Searchable>(item: T): Prepared<T> {
  const people: string[] = [];
  const data: string[] = [];
  for (const [key, value] of Object.entries(item.attributes ?? {})) {
    (PEOPLE_ATTRS.has(key) ? people : data).push(value);
  }
  const number = item.inventoryNumber ? ` ${item.inventoryNumber} ${String(item.inventoryNumber).padStart(4, "0")}` : "";
  const title = normalize([item.name, ...(item.aliases ?? [])].filter(Boolean).join(" "));
  const peopleText = normalize(people.join(" "));
  const dataText = normalize([item.brand, item.model, ...data].filter(Boolean).join(" ") + number);
  const synopsis = normalize(item.description ?? "");
  return {
    item,
    fields: {
      title,
      titleWords: words(title),
      peopleWords: words(peopleText),
      dataWords: words(dataText),
      synopsisWords: new Set(words(synopsis)),
    },
  };
}

export interface SearchHit<T extends Searchable> {
  item: T;
  /** 1 título · 2 título con error de tipeo · 3 personas · 4 datos · 5 sinopsis. */
  level: number;
  /** Posición en la colección: desempata dentro del nivel. */
  index: number;
}

/** "se7en" como patrón: cada número es un comodín de un carácter ("se?en" ~ "seven"). */
function wildcardMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const pat = /\d/.test(a) && !/\d/.test(b) ? a : /\d/.test(b) && !/\d/.test(a) ? b : null;
  // Un patrón sin letras ("0142") no es un patrón: cada dígito sería comodín y traería cualquier
  // palabra del mismo largo. Los números se buscan tal cual, por `includes` y prefijo.
  if (!pat || !/[a-z]/.test(pat)) return false;
  const word = pat === a ? b : a;
  if (pat.length !== word.length) return false;
  for (let i = 0; i < pat.length; i++) {
    if (!/\d/.test(pat[i]) && pat[i] !== word[i]) return false;
  }
  return true;
}

function titleMatch(f: Fields, term: string): boolean {
  return f.title.includes(term) || f.titleWords.some((w) => wildcardMatch(term, w));
}

/** Desde el comienzo de una palabra: "pitt" sí, "ana" no encuentra "Mariana". */
function prefixMatch(fieldWords: string[], term: string): boolean {
  return fieldWords.some((w) => w.startsWith(term));
}

/** El nivel exacto de una palabra en un objeto: 1 título, 3 personas, 4 datos, 0 nada. */
function exactLevel(f: Fields, term: string): number {
  if (titleMatch(f, term)) return 1;
  if (prefixMatch(f.peopleWords, term)) return 3;
  if (prefixMatch(f.dataWords, term)) return 4;
  return 0;
}

/** Distancia de edición (Damerau-Levenshtein): una transposición cuenta como un error. */
function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => {
    const row = new Array<number>(n + 1).fill(0);
    row[0] = i;
    return row;
  });
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[m][n];
}

const FUZZY_MIN_LENGTH = 5;

/**
 * ¿La palabra se parece a alguna del título? Un error en palabras de 5 a 8 letras, dos desde 9;
 * menos de 5 no tiene tolerancia ("cosa" no trae "casa") y la primera letra tiene que coincidir.
 */
function fuzzyTitle(f: Fields, term: string): boolean {
  if (term.length < FUZZY_MIN_LENGTH) return false;
  const maxErrors = term.length >= 9 ? 2 : 1;
  return f.titleWords.some((w) => w[0] === term[0] && editDistance(term, w) <= maxErrors);
}

/**
 * Busca en una colección ya preparada (`prepareSearch`): devuelve los objetos que tienen todas las
 * palabras, cada uno con su nivel (el peor de los niveles en que coincidió cada palabra: "seven
 * pitt" queda en personas), ordenados por nivel y después por su lugar en la colección. `null`
 * cuando no hay búsqueda.
 */
export function searchPrepared<T extends Searchable>(items: Prepared<T>[], query: string): SearchHit<T>[] | null {
  const terms = normalize(query).split(/[^a-z0-9]+/).filter(Boolean).slice(0, 8);
  if (!terms.length) return null;

  // Primero lo exacto, y qué palabras tienen título tal cual en toda la colección: la tolerancia a
  // errores sólo corre para las que no (si "lost" encuentra Lost, no se suma Los Soprano).
  const titleExact = new Set<string>();
  const exact = items.map((p) => terms.map((term) => {
    const level = exactLevel(p.fields, term);
    if (level === 1) titleExact.add(term);
    return level;
  }));

  const hits: SearchHit<T>[] = [];
  items.forEach((p, index) => {
    let level = 0;
    for (let j = 0; j < terms.length; j++) {
      const term = terms[j];
      let wordLevel = exact[index][j];
      if ((!wordLevel || wordLevel > 2) && !titleExact.has(term) && fuzzyTitle(p.fields, term)) wordLevel = 2;
      if (!wordLevel) return;
      level = Math.max(level, wordLevel);
    }
    hits.push({ item: p.item, level, index });
  });

  // La sinopsis es el último recurso: sólo palabra entera y sólo si nada coincide en el resto.
  if (!hits.length) {
    for (const [index, p] of items.entries()) {
      if (terms.every((term) => p.fields.synopsisWords.has(term))) hits.push({ item: p.item, level: 5, index });
    }
  }

  return hits.sort((a, b) => a.level - b.level || a.index - b.index);
}

/** Lo mismo sin preparar: para listas cortas (la filmografía de una persona en TMDB). */
export function search<T extends Searchable>(items: T[], query: string): T[] | null {
  const hits = searchPrepared(items.map((item) => prepareSearch(item)), query);
  return hits ? hits.map((h) => h.item) : null;
}

/**
 * Un buscador preparado para una consulta sobre un solo objeto (la filmografía de una persona en
 * TMDB): exacto y, si `fuzzy`, tolerante a errores en el título a la vez — con la lista corta de una
 * persona la difusa casi no mete ruido.
 */
export function matcher(query: string, { fuzzy = true }: { fuzzy?: boolean } = {}): ((item: Searchable) => boolean) | null {
  const terms = normalize(query).split(/[^a-z0-9]+/).filter(Boolean).slice(0, 8);
  if (!terms.length) return null;
  return (item) => {
    const { fields } = prepareSearch(item);
    return terms.every((term) => exactLevel(fields, term) !== 0 || (fuzzy && fuzzyTitle(fields, term)));
  };
}
