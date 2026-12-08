/*
 * Rodinný kalendár – zdieľané úložisko.
 * Netlify Function v2 + Netlify Blobs. Bez prihlásenia: každý s linkom
 * môže čítať aj zapisovať. Dáta žijú v Blobs store "rodinny-kalendar",
 * kľúč "items.json": { items: [...], deleted: [{id, deletedAt}], updatedAt }.
 *
 * DÔLEŽITÉ: toto je Functions v2 (export default). Functions v1
 * (exports.handler) Blobs automaticky nenakonfiguruje a vracia
 * "MissingBlobsEnvironmentError: The environment has not been
 * configured to use Netlify Blobs".
 *
 * API:
 *   GET  /.netlify/functions/calendar
 *        -> { items, deleted, updatedAt }
 *   POST /.netlify/functions/calendar  { action: "upsert", item: {...} }
 *        -> zlúči jednu položku podľa id (novšia updatedAt vyhráva)
 *   POST /.netlify/functions/calendar  { action: "delete", id: "..." }
 *        -> odstráni položku a zapíše tombstone, aby sa zmazanie
 *           rozšírilo aj na ostatné zariadenia
 *
 * Server nikdy neprepíše celý zoznam kópiou od jedného klienta –
 * vždy načíta aktuálny stav zo store a zlúči ho podľa id a updatedAt.
 */

import { getStore } from "@netlify/blobs";

const STORE_NAME = "rodinny-kalendar";
const KEY = "items.json";
const PEOPLE = ["monika", "pavol", "lukasek", "rodina"];
const MAX_ATTACHMENTS_BYTES = 5000000;
const MAX_ITEMS = 2000;
const MAX_TOMBSTONES = 1000;

function corsHeaders() {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
  };
}

function respond(status, body) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders() });
}

function cleanAttachments(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  let total = 0;
  for (const f of list) {
    if (!f || typeof f.dataUrl !== "string") continue;
    const m = f.dataUrl.match(
      /^data:([a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]*\/[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]*);base64,([A-Za-z0-9+/=\s]+)$/
    );
    if (!m) continue;
    const mime = m[1].toLowerCase();
    if (mime === "text/html" || mime === "image/svg+xml" || mime.indexOf("javascript") > -1) continue;
    total += f.dataUrl.length;
    if (total > MAX_ATTACHMENTS_BYTES) return null;
    out.push({
      name: String(f.name || "priloha").slice(0, 200),
      type: mime,
      size: typeof f.size === "number" && f.size >= 0 ? f.size : Math.round((m[2].length * 3) / 4),
      dataUrl: "data:" + mime + ";base64," + m[2].replace(/\s+/g, ""),
    });
    if (out.length >= 20) break;
  }
  return out;
}

function cleanItem(ev) {
  if (!ev || typeof ev !== "object") return null;
  if (!ev.id || typeof ev.id !== "string" || ev.id.length > 64) return null;
  if (!ev.title || typeof ev.title !== "string") return null;
  if (!ev.date || !/^\d{4}-\d{2}-\d{2}$/.test(String(ev.date))) return null;
  const person = PEOPLE.indexOf(ev.person) > -1 ? ev.person : "rodina";
  const attachments = cleanAttachments(ev.attachments);
  if (attachments === null) return { tooBig: true };
  return {
    id: ev.id,
    kind: ev.kind === "task" ? "task" : "event",
    person,
    done: !!ev.done,
    title: String(ev.title).slice(0, 300),
    date: String(ev.date).slice(0, 10),
    start: ev.start ? String(ev.start).slice(0, 5) : "",
    end: ev.end ? String(ev.end).slice(0, 5) : "",
    location: ev.location ? String(ev.location).slice(0, 300) : "",
    notes: ev.notes ? String(ev.notes).slice(0, 5000) : "",
    color: ev.color ? String(ev.color).slice(0, 20) : "teal",
    attachments,
    updatedAt:
      typeof ev.updatedAt === "number" && ev.updatedAt > 0 ? Math.floor(ev.updatedAt) : Date.now(),
  };
}

function emptyState() {
  return { items: [], deleted: [], updatedAt: 0 };
}

function normalizeState(raw) {
  if (!raw || typeof raw !== "object") return emptyState();
  const items = Array.isArray(raw.items) ? raw.items.map(cleanItem).filter(Boolean) : [];
  const deleted = Array.isArray(raw.deleted)
    ? raw.deleted
        .filter((t) => t && typeof t.id === "string" && typeof t.deletedAt === "number")
        .slice(-MAX_TOMBSTONES)
    : [];
  return {
    items: items.slice(0, MAX_ITEMS),
    deleted,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
  };
}

async function loadState(store) {
  const raw = await store.get(KEY, { type: "json" });
  return normalizeState(raw);
}

async function saveState(store, state) {
  state.updatedAt = Date.now();
  await store.setJSON(KEY, state);
  return state;
}

export default async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("", { status: 204, headers: corsHeaders() });
  }

  let store;
  try {
    store = getStore(STORE_NAME);
  } catch (err) {
    return respond(500, { error: "Ulozisko nie je dostupne: " + (err && err.message ? err.message : err) });
  }

  try {
    if (req.method === "GET") {
      const state = await loadState(store);
      return respond(200, state);
    }

    if (req.method === "POST") {
      let body;
      try {
        body = await req.json();
      } catch (err) {
        return respond(400, { error: "Neplatne JSON telo poziadavky." });
      }

      if (body.action === "upsert" && body.item) {
        const item = cleanItem(body.item);
        if (!item) return respond(400, { error: "Neplatna polozka kalendara." });
        if (item.tooBig) {
          return respond(413, { error: "Prilohy polozky su prilis velke. Pridaj mensie subory." });
        }
        const current = await loadState(store);
        let found = false;
        current.items = current.items.map((existing) => {
          if (existing.id !== item.id) return existing;
          found = true;
          return (item.updatedAt || 0) >= (existing.updatedAt || 0) ? item : existing;
        });
        if (!found) current.items.push(item);
        current.deleted = current.deleted.filter((t) => t.id !== item.id);
        const saved = await saveState(store, current);
        return respond(200, saved);
      }

      if (body.action === "delete" && typeof body.id === "string" && body.id) {
        const now = Date.now();
        const st = await loadState(store);
        st.items = st.items.filter((existing) => existing.id !== body.id);
        st.deleted = st.deleted.filter((t) => t.id !== body.id);
        st.deleted.push({ id: body.id, deletedAt: now });
        st.deleted = st.deleted.slice(-MAX_TOMBSTONES);
        const savedDelete = await saveState(store, st);
        return respond(200, savedDelete);
      }

      return respond(400, { error: "Neznama akcia. Pouzi upsert alebo delete." });
    }

    return respond(405, { error: "Nepodporovana metoda." });
  } catch (err) {
    return respond(500, { error: "Chyba servera: " + (err && err.message ? err.message : err) });
  }
};
