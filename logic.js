// Logique de l'app, sans DOM. Miroir de mesrepas/*.py, vérifié par tests/test_mobile_logic.py.
export const AISLES = ["Fruits et légumes", "Viandes et poissons", "Crèmerie", "Épicerie", "Boulangerie", "Surgelés", "Divers"];
export const WEEKS = 4; // semaine en cours + 3
export const SLOTS = ["midi", "soir"];
const STORES = ["leclerc", "carrefour"];

const ceil = x => Math.ceil(Math.round(x * 1e6) / 1e6);
function label(name, qty, unit) {
  qty = ceil(qty);
  if (unit === "pièce") return `${name} x${qty}`;
  if (qty >= 1000) return `${name} ${(qty / 1000).toFixed(2).replace(/0+$/, "").replace(/\.$/, "").replace(".", ",")} ${unit === "g" ? "kg" : "l"}`;
  return `${name} ${qty} ${unit}`;
}

export function buildList(meals) {
  const totals = new Map();
  for (const [recipe, people] of meals)
    for (const i of recipe.ingredients) {
      const key = `${i.name.toLowerCase()}|${i.unit}`;
      if (!totals.has(key)) totals.set(key, { name: i.name, unit: i.unit, aisle: i.aisle, qty: 0 });
      totals.get(key).qty += i.qty * people;
    }
  return AISLES.map(aisle => ({
    aisle,
    items: [...totals.keys()].filter(k => totals.get(k).aisle === aisle).sort()
      .map(k => ({ key: k, label: label(totals.get(k).name, totals.get(k).qty, totals.get(k).unit) })),
  })).filter(g => g.items.length);
}

function* rows(recipe, table, missing) {
  for (const i of recipe.ingredients) {
    const row = table[i.name.toLowerCase()];
    if (row && row.unit === i.unit) yield [i.qty, row];
    else missing.push(i.name);
  }
}

export function mealCost(recipe, people, table) {
  const out = { leclerc: 0, carrefour: 0, missing: [] };
  for (const [qty, row] of rows(recipe, table, out.missing))
    for (const s of STORES) out[s] += qty * people / (row.unit === "pièce" ? 1 : 1000) * row[s];
  return out;
}

export function nutrition(recipe, table) {
  const out = { kcal: 0, p: 0, g: 0, l: 0, missing: [] };
  for (const [qty, row] of rows(recipe, table, out.missing)) {
    const grams = qty * (row.unit === "pièce" ? row.piece_g : 1);
    for (const k of ["kcal", "p", "g", "l"]) out[k] += grams / 100 * row[k];
  }
  return out;
}

export function pick(recipes, slot, avoid, random, week = new Set(), current = null) {
  const fitting = recipes.filter(r => r.slots.includes(slot));
  for (const pool of [fitting.filter(r => !avoid.has(r.id) && !week.has(r.id)), fitting.filter(r => !week.has(r.id)),
                      fitting.filter(r => r.id !== current), fitting])
    if (pool.length) return pool[Math.floor(random() * pool.length)];
  return null;
}

export function generate(recipes, avoid, random) {
  const used = new Set();
  return Array.from({ length: 7 }, () => SLOTS.map(slot => {
    const recipe = pick(recipes, slot, avoid, random, used);
    if (recipe) used.add(recipe.id);
    return { recipe, people: 2 };
  }));
}

// Dates locales : toISOString() donnerait la veille entre minuit et 1h ou 2h en France.
export function mondayKey(date, offsetWeeks = 0) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() - (date.getDay() + 6) % 7 + 7 * offsetWeeks);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

const emptyWeek = () => ({ meals: Array.from({ length: 7 }, () => [{ recipe: null, people: 2 }, { recipe: null, people: 2 }]), checked: {}, extras: [] });

export function roll(state, today) {
  state.v = 1;
  state.weeks ??= {}; state.history ??= {}; state.hidden ??= []; state.custom ??= []; state.prices ??= {};
  const current = mondayKey(today);
  for (const key of Object.keys(state.weeks).filter(k => k < current)) {
    const ids = state.weeks[key].meals.flat().filter(m => m.recipe).map(m => m.recipe.id);
    if (ids.length) state.history[key] = ids;
    delete state.weeks[key];
  }
  for (const key of Object.keys(state.history).sort().slice(0, -3)) delete state.history[key];
  state.synced ??= {};
  for (const key of Object.keys(state.synced).filter(k => k < current)) delete state.synced[key];
  for (let n = 0; n < WEEKS; n++) state.weeks[mondayKey(today, n)] ??= emptyWeek();
  return state;
}

const isObject = x => x !== null && typeof x === "object" && !Array.isArray(x);
function validRecipe(r) {
  return isObject(r) && typeof r.id === "string" && typeof r.name === "string" && Array.isArray(r.slots)
    && Array.isArray(r.steps) && Array.isArray(r.ingredients) && r.ingredients.every(i => isObject(i)
      && typeof i.name === "string" && Number.isFinite(i.qty) && i.qty > 0 && typeof i.unit === "string" && AISLES.includes(i.aisle));
}
function validPrices(p) {
  return isObject(p) && Object.values(p).every(o => isObject(o) && Object.entries(o).every(([s, x]) => STORES.includes(s) && Number.isFinite(x) && x > 0 && x < 1000));
}

export function load(raw) {
  if (raw === null) return { state: {}, corrupt: false };
  try {
    const s = JSON.parse(raw);
    const ok = isObject(s) && s.v === 1 && isObject(s.weeks) && isObject(s.history) && Array.isArray(s.hidden)
      && Array.isArray(s.custom) && s.custom.every(validRecipe) && validPrices(s.prices)
      && Object.values(s.weeks).every(w => isObject(w) && isObject(w.checked) && Array.isArray(w.extras)
        && Array.isArray(w.meals) && w.meals.length === 7 && w.meals.every(d => Array.isArray(d) && d.length === 2
          && d.every(m => isObject(m) && Number.isFinite(m.people) && (m.recipe === null || validRecipe(m.recipe)))));
    if (ok) return { state: s, corrupt: false };
  } catch { /* traité ci-dessous */ }
  return { state: {}, corrupt: true };
}

const NOT_OURS = "Ce QR code ne vient pas de Mes repas.";
export function parseFrame(bytes) {
  let bars = 0, i = 0;
  while (i < bytes.length && i < 40 && bars < 4) if (bytes[i++] === 124) bars++;
  const m = /^MR1\|([0-9a-f]+)\|(\d+)\|(\d+)\|$/.exec(String.fromCharCode(...bytes.slice(0, i)));
  if (!m) throw new Error(NOT_OURS);
  return { id: m[1], index: +m[2], total: +m[3], data: bytes.slice(i) };
}

export function readFrames(frames) {
  const parts = frames.map(parseFrame);
  if (new Set(parts.map(p => p.id)).size > 1) throw new Error("Ces QR codes viennent de deux envois différents. Recommence le scan.");
  parts.sort((a, b) => a.index - b.index);
  if (parts.length !== parts[0].total || parts.some((p, n) => p.index !== n + 1)) throw new Error("Il manque une partie du QR code.");
  return new Blob(parts.map(p => p.data));
}

export async function decode(blob) {
  if (typeof DecompressionStream === "undefined") throw new Error("Cet iPhone est trop ancien : il faut iOS 16.4 ou plus récent.");
  try {
    return JSON.parse(await new Response(blob.stream().pipeThrough(new DecompressionStream("deflate"))).text());
  } catch { throw new Error("QR code illisible. Recommence le scan."); }
}

// Renvoie un nouvel état ; lève sans rien modifier si l'envoi ne peut pas être reçu.
export async function receive(state, blob, catalog, today) {
  const p = await decode(blob);
  if (!isObject(p) || !Array.isArray(p.weeks) || !validPrices(p.prices) || !Array.isArray(p.hidden)
      || !p.weeks.every(w => isObject(w) && typeof w.monday === "string" && Array.isArray(w.extras)
        && (w.meals === null || (Array.isArray(w.meals) && w.meals.length === 7 && w.meals.every(d => Array.isArray(d) && d.length === 2)))))
    throw new Error(NOT_OURS);
  const next = roll(structuredClone(state), today);
  const incoming = p.weeks.filter(w => w.monday >= mondayKey(today));
  if (!incoming.length) throw new Error("Cet envoi ne contient que des semaines déjà passées.");
  const open = Array.from({ length: WEEKS }, (_, n) => mondayKey(today, n));
  if (incoming.some(w => !w.h && !open.includes(w.monday))) throw new Error("Ces semaines ne correspondent pas au calendrier de l'iPhone. Vérifie sa date.");
  const known = new Map([...catalog, ...next.custom].map(r => [r.id, r]));
  const mealFrom = m => {
    if (m === null) return { recipe: null, people: 2 };
    const recipe = m.recipe ?? known.get(m.id);
    if (!validRecipe(recipe)) throw new Error("Cet envoi contient un plat que l'iPhone ne connaît pas. Ferme complètement l'app, rouvre-la avec du réseau pour la mettre à jour, puis réessaie.");
    if (m.recipe) next.custom = [...next.custom.filter(r => r.id !== recipe.id), recipe];
    return { recipe, people: Math.max(1, Math.min(20, Math.trunc(m.p) || 2)) };
  };
  for (const sent of incoming) {
    const week = next.weeks[sent.monday];
    let meals = sent.meals;
    if (sent.h) {
      // Synchro : une semaine inchangée sur le PC garde les modifications faites sur le téléphone.
      const last = next.synced[sent.monday];
      if (!week || last === sent.h) continue;
      next.synced[sent.monday] = sent.h;
      if (!last && meals?.every(d => d.every(m => m === null))) meals = null;
    }
    if (meals) week.meals = meals.map(day => day.map(mealFrom));
    const before = week.extras;
    week.extras = [
      ...sent.extras.map(name => ({ name: String(name), checked: before.find(e => e.pc && e.name === name)?.checked ?? false, pc: true })),
      ...before.filter(e => !e.pc),
    ];
  }
  next.prices = p.prices;
  next.hidden = p.hidden.map(String);
  return next;
}

// --- Synchro : fichier chiffré publié par le PC sur GitHub ---
export function parsePairing(text) {
  const m = /^MRK1\|([A-Za-z0-9_-]{43})\|([A-Za-z0-9-]{1,39})$/.exec(text);
  // L'adresse est construite ici : un QR étranger ne peut pas faire lire un autre site.
  return m && { key: m[1], url: `https://raw.githubusercontent.com/${m[2]}/mes-repas/sync/semaines.bin` };
}

export async function decrypt(key, bytes) {
  try {
    const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
    const aes = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    return new Blob([await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, aes, bytes.slice(12))]);
  } catch { throw new Error("Impossible de lire la mise à jour : rescanne le QR de liaison sur le PC."); }
}
