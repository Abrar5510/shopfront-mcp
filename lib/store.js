// Storage: one JSON file, read and written whole.
// ponytail: no locking. Fine for a single-process demo; move to SQLite when concurrent writes matter.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

// ponytail: on Vercel only /tmp is writable and it lives per function instance, so demo data resets when the
// instance sleeps (the seed shop always comes back). Point DATA_FILE at shared storage, or swap in a database, for real use.
const DATA_FILE = process.env.DATA_FILE
  || (process.env.VERCEL ? "/tmp/shopfront-data.json" : fileURLToPath(new URL("../data.json", import.meta.url)));
const SEED_FILE = fileURLToPath(new URL("../seed.json", import.meta.url));

export function load() {
  const file = existsSync(DATA_FILE) ? DATA_FILE : SEED_FILE;
  const db = JSON.parse(readFileSync(file, "utf8"));
  return { shops: {}, carts: {}, events: [], ...db };
}

// Ids come from URLs, so look up own keys only: "constructor" is not a shop.
export const findShop = (db, slug) => (Object.hasOwn(db.shops, slug) ? db.shops[slug] : undefined);
export const findCart = (db, id) => (Object.hasOwn(db.carts, id) ? db.carts[id] : undefined);

export function save(db) {
  const tmp = `${DATA_FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(db, null, 2));
  renameSync(tmp, DATA_FILE); // atomic: a crash mid-write never leaves a half-written file
}

export const newId = (prefix) => `${prefix}_${randomBytes(6).toString("hex")}`;

const MAX_EVENTS = 2000;

// Adds an event to db without saving, for callers that save other changes at the same time.
export function addEvent(db, shop, event) {
  db.events = [...db.events, { shop, at: new Date().toISOString(), ...event }].slice(-MAX_EVENTS);
}

export function logEvent(shop, event) {
  const db = load();
  addEvent(db, shop, event);
  save(db);
}
