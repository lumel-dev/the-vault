import { Client } from "pg";
import { hashPassword } from "./src/lib/auth/password";

const client = new Client({ connectionString: process.env.SEED_DATABASE_URL! });
await client.connect();

/** Cada `${valor}` va como parámetro ($1, $2…), nunca pegado en el texto. */
async function sql(partes: TemplateStringsArray, ...valores: unknown[]) {
  const texto = partes.reduce((previo, parte, i) => `${previo}$${i}${parte}`);
  return (await client.query(texto, valores)).rows;
}

const { hash, salt } = await hashPassword("vault123");

const [user] = await sql`
  insert into users (email, name, password_hash, password_salt, locale)
  values ('demo@thevault.local', 'Demo', ${hash}, ${salt}, 'es')
  on conflict (email) do update set password_hash = ${hash}, password_salt = ${salt}
  returning id`;

const uid = user.id;
await sql`delete from items where user_id = ${uid}`;
await sql`delete from shelves where user_id = ${uid}`;

const shelf = async (name: string, kind: string, position: number) => {
  const [s] = await sql`
    insert into shelves (user_id, name, kind, position) values (${uid}, ${name}, ${kind}, ${position})
    returning id`;
  return s.id as string;
};

const estanteria = await shelf("Estantería del living", "shelf", 0);
const caja = await shelf("Caja mudanza", "box", 1);
const mueble = await shelf("Mueble del dormitorio", "cabinet", 2);

// stickers de fabrica
const [stMovie] = await sql`insert into stickers (user_id, base, name, color, position) values (${uid}, 'movie', null, '#e2412f', 0) returning id`;
const [stSeries] = await sql`insert into stickers (user_id, base, name, color, position) values (${uid}, 'series', null, '#2f6fd6', 1) returning id`;
const [stBook] = await sql`insert into stickers (user_id, base, name, color, position) values (${uid}, 'book', null, '#3aa35a', 2) returning id`;
const [stMusic] = await sql`insert into stickers (user_id, base, name, color, position) values (${uid}, 'music', null, '#f2c230', 3) returning id`;
const [stGame] = await sql`insert into stickers (user_id, base, name, color, position) values (${uid}, 'game', null, '#ef7d22', 4) returning id`;

let pos = 0;
let inv = 0;
const item = async (shelfId: string | null, type: string, stickerId: string, name: string, attributes: object, extra: { description?: string; externalId?: string; externalSource?: string } = {}) => {
  inv++;
  await sql`
    insert into items (user_id, shelf_id, type, sticker_id, name, description, attributes, position, inventory_number, external_source, external_id)
    values (${uid}, ${shelfId}, ${type}, ${stickerId}, ${name}, ${extra.description ?? null}, ${JSON.stringify(attributes)}, ${pos++}, ${inv}, ${extra.externalSource ?? null}, ${extra.externalId ?? null})`;
};

await item(estanteria, "movie", stMovie.id, "Blade Runner 2049", { format: "Blu-ray", year: "2017", genre: "Ciencia ficción", director: "Denis Villeneuve", cast: "Ryan Gosling, Harrison Ford", discs: "1", region: "4" });
await item(estanteria, "movie", stMovie.id, "El secreto de sus ojos", { format: "DVD", year: "2009", genre: "Drama", director: "Juan José Campanella", cast: "Ricardo Darín", discs: "1" });
await item(estanteria, "movie", stMovie.id, "Dune: Parte dos", { format: "4K UHD", year: "2024", genre: "Ciencia ficción", director: "Denis Villeneuve", cast: "Timothée Chalamet", discs: "2" }, { externalSource: "tmdb", externalId: "movie:693134" });
await item(estanteria, "movie", stMovie.id, "Origen", { format: "Blu-ray", year: "2010", genre: "Ciencia ficción", director: "Christopher Nolan", cast: "Leonardo DiCaprio" });
await item(estanteria, "movie", stMovie.id, "Parásitos", { format: "DVD", year: "2019", genre: "Thriller", director: "Bong Joon-ho", cast: "Song Kang-ho" });
await item(estanteria, "series", stSeries.id, "Breaking Bad · Temporada 1", { format: "DVD", season: "1", year: "2008", genre: "Crimen", creator: "Vince Gilligan", cast: "Bryan Cranston" });
await item(estanteria, "series", stSeries.id, "Breaking Bad · Temporada 2", { format: "DVD", season: "2", year: "2009", genre: "Crimen", creator: "Vince Gilligan", cast: "Bryan Cranston" });
await item(estanteria, "series", stSeries.id, "The Office · Temporada 1", { format: "DVD", season: "1", year: "2005", genre: "Comedia", creator: "Greg Daniels" });
await item(caja, "book", stBook.id, "Cien años de soledad", { author: "Gabriel García Márquez", year: "1967", genre: "Novela" });
await item(caja, "book", stBook.id, "El principito", { author: "Antoine de Saint-Exupéry", year: "1943", genre: "Infantil" });
await item(caja, "book", stBook.id, "Sapiens", { author: "Yuval Noah Harari", year: "2011", genre: "Historia" });
await item(caja, "music", stMusic.id, "Artaud · Todo el mundo", { artist: "Artaud", format: "CD", year: "2015", genre: "Rock" });
await item(caja, "music", stMusic.id, "Cerati · Siempre es hoy", { artist: "Gustavo Cerati", format: "Vinilo", year: "2002", genre: "Rock" });
await item(caja, "game", stGame.id, "The Last of Us", { platform: "PS3", year: "2013", genre: "Acción" });
await item(mueble, "movie", stMovie.id, "Matrix", { format: "DVD", year: "1999", genre: "Ciencia ficción", director: "Las Wachowski", cast: "Keanu Reeves" });
await item(mueble, "movie", stMovie.id, "El padrino", { format: "DVD", year: "1972", genre: "Crimen", director: "Francis Ford Coppola", cast: "Marlon Brando" });
await item(null, "other", (await sql`insert into stickers (user_id, base, name, color, position) values (${uid}, 'other', 'Herramientas', '#8b8f96', 5) returning id`)[0].id, "Taladro Black+Decker", {});
await sql`update users set inventory_seq = ${inv} where id = ${uid}`;

console.log("seed ok:", uid, "items:", pos);
await client.end();
