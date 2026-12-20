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

export function quantities(meals) {
  const out = {};
  for (const [recipe, people] of meals)
    for (const i of recipe.ingredients) {
      const key = `${i.name.toLowerCase()}|${i.unit}`;
      out[key] = (out[key] ?? 0) + i.qty * people;
    }
  return out;
}

// Sépare ce qui tiendra jusqu'au repas, acheté aujourd'hui (days[0]), de ce qu'il faudra acheter plus tard.
export function freshSplit(days, table) {
  const from = {};
  const part = later => days.map(([date, meals], n) => [date, meals.map(([r, people]) => [{ ...r, ingredients: r.ingredients.filter(i => {
    const keep = table[i.name.toLowerCase()]?.keep;
    if ((keep !== undefined && n > keep) !== later) return false;
    if (later) {
      const [y, m, d] = date.split("-").map(Number);
      from[`${i.name.toLowerCase()}|${i.unit}`] ??= dayKey(new Date(y, m - 1, d), -keep);
    }
    return true;
  }) }, people])]);
  return { now: part(false), later: part(true), from };
}

// Liste glissante, miroir de shopping.need_list : ce qui a été acheté pour un jour ne compte plus pour ce jour.
export function needList(days, bought) {
  const all = days.flatMap(([, meals]) => meals), wanted = quantities(all), left = {}, units = {};
  for (const [day, meals] of days)
    for (const [key, qty] of Object.entries(quantities(meals))) left[key] = (left[key] ?? 0) + Math.max(0, qty - (bought[key]?.[day] ?? 0));
  for (const [r] of all) for (const i of r.ingredients) units[`${i.name.toLowerCase()}|${i.unit}`] ??= i;
  return buildList(all).map(g => ({ ...g, items: g.items.map(item => {
    const done = left[item.key] < 1e-6, u = units[item.key];
    return { ...item, done, label: !done && wanted[item.key] - left[item.key] > 1e-6 ? label(u.name, left[item.key], u.unit) : item.label };
  }) }));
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

// Miroir de costs.kind.
const MEAT = /(?<![\p{L}])(poulet|dinde|b(?:œ|oe)uf|porc|veau|agneau|canard|lardon|jambon|saucisse|chorizo|merguez|viande)s?(?![\p{L}])/u;
const FISH = /(?<![\p{L}])(poisson|saumon|thon|cabillaud|crevette|merlu|colin|sardine|anchois|moule|truite|maquereau|crabe)s?(?![\p{L}])/u;
export function kind(recipe, table) {
  const found = new Set();
  for (const i of recipe.ingredients) {
    const name = i.name.toLowerCase();
    if (name.includes("bouillon")) continue;
    const row = table[name];
    if (row) found.add(row.kind);
    else if (FISH.test(name)) found.add("poisson");
    else if (MEAT.test(name) || i.aisle === "Viandes et poissons") found.add("viande");
  }
  return found.has("viande") ? "viande" : found.has("poisson") ? "poisson" : "végé";
}

export function compatible(recipes, other, table) {
  const taken = other && kind(other, table);
  return taken === "viande" || taken === "poisson" ? recipes.filter(r => kind(r, table) !== taken) : recipes;
}

export function inSeason(recipe, table, month) {
  return recipe.ingredients.every(i => table[i.name.toLowerCase()]?.months?.includes(month) ?? true);
}

export function pick(recipes, slot, avoid, random, week = new Set(), current = null, good = null) {
  const fitting = recipes.filter(r => r.slots.includes(slot));
  const preferred = good ? fitting.filter(good) : [];
  for (const pool of [preferred.filter(r => !avoid.has(r.id) && !week.has(r.id)), preferred.filter(r => !week.has(r.id)),
                      fitting.filter(r => !avoid.has(r.id) && !week.has(r.id)), fitting.filter(r => !week.has(r.id)),
                      fitting.filter(r => r.id !== current), fitting])
    if (pool.length) return pool[Math.floor(random() * pool.length)];
  return null;
}

export function generate(recipes, avoid, random, good = null, table = {}) {
  const used = new Set();
  return Array.from({ length: 7 }, () => {
    let midi = null;
    return SLOTS.map(slot => {
      const recipe = pick(compatible(recipes, midi, table), slot, avoid, random, used, null, good);
      if (recipe) used.add(recipe.id);
      midi = recipe;
      return { recipe, people: 2 };
    });
  });
}

// --- Profils et resto. target() est le miroir de mesrepas/profiles.py ---
export const ACTIVITIES = { "sédentaire": 1.2, "léger": 1.375, "modéré": 1.55, "intense": 1.725 };
export const GOALS = { "perdre": -400, "maintenir": 0, "prendre": 300 };
const NUMBERS = { age: [10, 110], height: [100, 230], weight: [30, 250] };
export function cleanProfile(data) {
  const d = isObject(data) ? data : {};
  const p = {
    name: String(d.name ?? "").trim().slice(0, 20) || "Moi",
    sex: ["f", "h"].includes(d.sex) ? d.sex : "",
    activity: Object.hasOwn(ACTIVITIES, d.activity) ? d.activity : "léger",
    goal: Object.hasOwn(GOALS, d.goal) ? d.goal : "maintenir",
  };
  for (const [key, [low, high]] of Object.entries(NUMBERS)) {
    const x = d[key] === "" || d[key] == null ? NaN : Number(String(d[key]).replace(",", "."));
    p[key] = x >= low && x <= high ? x : null;
  }
  return p;
}
export function target(p) {
  if (!p.sex || !p.age || !p.height || !p.weight) return null;
  const base = 10 * p.weight + 6.25 * p.height - 5 * p.age + (p.sex === "h" ? 5 : -161);
  return Math.max(1200, Math.round(base * ACTIVITIES[p.activity ?? "léger"] + GOALS[p.goal ?? "maintenir"]));
}

export const DISHES = ["apéritif", "entrée", "plat", "dessert", "café"];
// kcal moyennes estimées, dans l'ordre de DISHES.
export const RESTOS = {
  fastfood: { label: "Fast-food", kcal: [200, 300, 900, 350, 5] },
  bistro: { label: "Bistro", kcal: [250, 250, 800, 400, 5] },
  gastro: { label: "Gastro", kcal: [300, 200, 700, 400, 100] },
  pouce: { label: "Sur le pouce", kcal: [150, 150, 550, 350, 5] },
};
export function restoKcal(type, items) {
  return DISHES.reduce((sum, d, n) => sum + (items.includes(d) ? RESTOS[type]?.kcal[n] ?? 0 : 0), 0);
}
// Midi et soir d'une personne : le resto noté remplace le plat du foyer.
export function dayTotal(meals, resto, table) {
  let kcal = 0;
  const missing = [];
  SLOTS.forEach((slot, s) => {
    const out = resto?.[slot];
    if (out) kcal += restoKcal(out.type, out.items);
    else if (meals[s].recipe) kcal += nutrition(meals[s].recipe, table).kcal;
    else missing.push(slot);
  });
  return { kcal: Math.round(kcal), missing };
}

// Dates locales : toISOString() donnerait la veille entre minuit et 1h ou 2h en France.
export function mondayKey(date, offsetWeeks = 0) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() - (date.getDay() + 6) % 7 + 7 * offsetWeeks);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

export function dayKey(date, offset = 0) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

const emptyWeek = () => ({ meals: Array.from({ length: 7 }, () => [{ recipe: null, people: 2 }, { recipe: null, people: 2 }]), checked: {}, extras: [] });

export function roll(state, today) {
  state.v = 1;
  state.weeks ??= {}; state.history ??= {}; state.hidden ??= []; state.custom ??= []; state.prices ??= {};
  const current = mondayKey(today);
  const carried = [];
  for (const key of Object.keys(state.weeks).filter(k => k < current)) {
    carried.push(...(state.weeks[key].extras ?? []).filter(e => !e.checked));
    const ids = state.weeks[key].meals.flat().filter(m => m.recipe).map(m => m.recipe.id);
    if (ids.length) state.history[key] = ids;
    delete state.weeks[key];
  }
  for (const key of Object.keys(state.history).sort().slice(0, -3)) delete state.history[key];
  state.resto ??= {};
  state.seasonal ??= true;
  // Anciennes places « Personne 1 / 2 » : il ne reste que le profil de ce téléphone.
  const mine = state.profiles?.[state.me];
  if (mine) state.profile ??= cleanProfile({ ...mine, name: /^Personne [12]$/.test(mine.name) ? "" : mine.name });
  delete state.profiles; delete state.me; delete state.profileSeen;
  for (const key of Object.keys(state.resto).filter(k => k < current)) delete state.resto[key];
  for (let n = 0; n < WEEKS; n++) state.weeks[mondayKey(today, n)] ??= emptyWeek();
  state.weeks[current].extras.push(...carried);
  const day = dayKey(today);
  state.bought = Object.fromEntries(Object.entries(state.bought ?? {})
    .map(([k, days]) => [k, Object.fromEntries(Object.entries(days ?? {}).filter(([d]) => d >= day))])
    .filter(([, days]) => Object.keys(days).length));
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
    if (ok) {
      // Ajouts récents : une valeur abîmée est écartée sans perdre les repas.
      if (s.profiles !== undefined && !Array.isArray(s.profiles)) delete s.profiles;
      if (s.profile !== undefined) s.profile = cleanProfile(s.profile);
      if (s.bought !== undefined && !isObject(s.bought)) delete s.bought;
      if (s.shared !== undefined) s.shared = isObject(s.shared) ? mergeShared({}, {}, Object.values(s.shared)) : {};
      if (s.pending !== undefined && !isObject(s.pending)) delete s.pending;
      if (s.profiles) s.profiles = [0, 1].map(n => cleanProfile(s.profiles[n], n));
      if (s.resto !== undefined && !(isObject(s.resto) && Object.values(s.resto).every(d => isObject(d)
        && Object.values(d).every(o => isObject(o) && Array.isArray(o.items))))) delete s.resto;
      return { state: s, corrupt: false };
    }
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
    if (m.id === null && !m.recipe) return { recipe: null, people: 2, at: Number(m.at) || 0 };
    const recipe = m.recipe ?? known.get(m.id);
    if (!validRecipe(recipe)) throw new Error("Cet envoi contient un plat que l'iPhone ne connaît pas. Ferme complètement l'app, rouvre-la avec du réseau pour la mettre à jour, puis réessaie.");
    if (m.recipe) next.custom = [...next.custom.filter(r => r.id !== recipe.id), recipe];
    return { recipe, people: Math.max(1, Math.min(20, Math.trunc(m.p) || 2)), ...m.at ? { at: Number(m.at) } : {} };
  };
  for (const sent of incoming) {
    const week = next.weeks[sent.monday];
    let meals = sent.meals;
    if (!week) continue;  // semaine hors du calendrier : le téléphone ne change pas les repas, il reflète le PC
    if (meals) week.meals = meals.map(day => day.map(mealFrom));
    const before = week.extras;
    week.extras = [
      ...sent.extras.map(name => ({ name: String(name), checked: before.find(e => e.pc && e.name === name)?.checked ?? false, pc: true })),
      ...before.filter(e => !e.pc),
    ];
  }
  next.prices = p.prices;
  next.hidden = p.hidden.map(String);
  Object.assign(next, applyMeals(next, catalog));
  next.seasonal = !!p.seasonal;
  return next;
}

// --- Synchro : fichier chiffré publié par le PC sur GitHub ---
export function parsePairing(text) {
  // Le QR du foyer est l'adresse de l'app suivie du code (après "#", jamais envoyé au serveur).
  const home = /^(?:MRF1\||https?:\/\/[^#\s]+#foyer=)([A-Za-z0-9_-]{43})$/.exec(text);  // foyer créé sur un téléphone : pas de PC à lire
  if (home) return { key: home[1], url: null };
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

// --- Liste de courses partagée : un enregistrement chiffré par article, le dernier qui écrit gagne ---
export const recordId = r => r.t === "h" ? "h|people" : r.t === "m" ? `m|${r.date}|${r.slot}` : r.t === "x" ? `x|${r.name.toLowerCase()}` : r.t === "b" ? `b|${r.k}` : `w|${r.w}|${r.k}`;

const text = x => typeof x === "string" && x.length > 0 && x.length <= 200;
const dayOrNull = x => x === null || text(x);
function validRecord(r) {
  if (!isObject(r)) return false;
  if (r.t === "h") return Number.isInteger(r.n) && r.n >= 1 && r.n <= 20;
  if (r.t === "m") return /^\d{4}-\d\d-\d\d$/.test(r.date) && SLOTS.includes(r.slot) && Number.isFinite(r.at)
    && Number.isFinite(r.p) && dayOrNull(r.id) && (r.recipe === undefined || validRecipe(r.recipe));
  if (r.t === "x") return text(r.name) && dayOrNull(r.done) && dayOrNull(r.gone);
  if (r.t === "b") return text(r.k) && isObject(r.d) && Object.values(r.d).every(Number.isFinite);
  return r.t === "w" && text(r.w) && text(r.k) && dayOrNull(r.label);
}

// Comparaison par contenu : l'état est souvent recopié pendant l'envoi.
export function markSent(state, id, record) {
  if (JSON.stringify(state.shared[id]) === JSON.stringify(record)) delete state.pending[id];
}

export function mergeShared(shared, pending, records) {
  const next = { ...shared };
  for (const r of records) if (validRecord(r) && !pending[recordId(r)]) next[recordId(r)] = r;
  return next;
}

// Repas changés sur un téléphone : appliqués s'ils sont plus récents que ce qu'on a (le dernier gagne).
export function applyMeals(state, catalog) {
  const next = structuredClone(state);
  const known = new Map([...catalog, ...(next.custom ?? [])].map(r => [r.id, r]));
  for (const r of Object.values(next.shared ?? {})) {
    if (r.t !== "m") continue;
    const [y, m, d] = r.date.split("-").map(Number), date = new Date(y, m - 1, d);
    const meals = next.weeks[mondayKey(date)]?.meals[(date.getDay() + 6) % 7], s = SLOTS.indexOf(r.slot);
    if (!meals || !(r.at > (meals[s].at ?? 0))) continue;
    const recipe = r.id === null ? null : r.recipe ?? known.get(r.id);
    if (recipe === undefined) continue;
    if (r.recipe) next.custom = [...(next.custom ?? []).filter(x => x.id !== recipe.id), recipe];
    meals[s] = { recipe, people: Math.max(1, Math.min(20, Math.trunc(r.p) || 2)), at: r.at };
  }
  return next;
}

// Hors repas : ceux du PC pour la semaine, plus ceux ajoutés sur un téléphone. Coches et retraits expirent le lundi.
export function sharedExtras(shared, pcNames, monday) {
  const names = new Map(Object.values(shared).filter(r => r.t === "x" && r.added).map(r => [r.name.toLowerCase(), r.name]));
  for (const name of pcNames) names.set(name.toLowerCase(), name);
  const pc = new Set(pcNames.map(n => n.toLowerCase()));
  return [...names].flatMap(([low, name]) => {
    const r = shared[`x|${low}`];
    const old = r?.done && r.done < monday;
    if (r?.gone && (!pc.has(low) || r.gone >= monday)) return [];
    if (old && !pc.has(low)) return [];
    return [{ name, checked: !!r?.done && !old }];
  }).sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

export function boughtOf(shared) {
  return Object.fromEntries(Object.values(shared).filter(r => r.t === "b").map(r => [r.k, r.d]));
}

// Cases vides des 4 semaines à partir d'aujourd'hui. Une case vide datée ("at") a été retirée exprès.
export function fillEmpty(state, recipes, table, today, random = Math.random, first = 0, avoid = []) {
  const used = new Set([...Object.values(state.history ?? {}).flat(), ...avoid]);
  for (const w of Object.values(state.weeks)) for (const m of w.meals.flat()) if (m.recipe) used.add(m.recipe.id);
  const out = [];
  for (let n = first; n < WEEKS; n++) {
    const meals = state.weeks[mondayKey(today, n)].meals;
    const [y, mo, d] = mondayKey(today, n).split("-").map(Number);
    const month = new Date(y, mo - 1, d + 3).getMonth() + 1;
    const good = state.seasonal === false ? null : r => inSeason(r, table, month);
    const inWeek = new Set(meals.flat().filter(m => m.recipe).map(m => m.recipe.id));
    meals.forEach((day, i) => {
      if (n === 0 && i < (today.getDay() + 6) % 7) return;
      const chosen = day.map(m => m.recipe);
      day.forEach((meal, s) => {
        if (meal.recipe || meal.at) return;
        const r = pick(compatible(recipes, chosen[1 - s], table), SLOTS[s], used, random, inWeek, null, good);
        if (!r) return;
        chosen[s] = r; used.add(r.id); inWeek.add(r.id);
        out.push({ date: dayKey(new Date(y, mo - 1, d), i), s, recipe: r, people: meal.kept ?? householdSize(state) });
      });
    });
  }
  return out;
}

// Nouveaux plats pour les 3 semaines à venir ; les repas retirés exprès restent vides.
export function renewNext(state, recipes, table, today, random = Math.random) {
  const next = structuredClone(state), old = [];
  for (let n = 1; n < WEEKS; n++)
    for (const day of next.weeks[mondayKey(today, n)].meals)
      day.forEach((meal, s) => { if (meal.recipe) { old.push(meal.recipe.id); day[s] = { recipe: null, people: meal.people, kept: meal.people }; } });
  return fillEmpty(next, recipes, table, today, random, 1, old);
}

// Recettes qui utilisent ce qui reste, les plus utiles d'abord.
export function fridge(recipes, names) {
  const have = new Set(names.map(n => n.toLowerCase()));
  return recipes.map(recipe => ({ recipe, used: recipe.ingredients.map(i => i.name).filter(n => have.has(n.toLowerCase())) }))
    .filter(r => r.used.length).sort((a, b) => b.used.length - a.used.length);
}

// Une fois, à la coupure du PC, après avoir lu le foyer : on y ajoute ce qui n'y est pas encore, sans rien écraser.
export function takeover(state, catalog, today) {
  const shipped = new Set(catalog.map(r => r.id)), records = [];
  state.shared ??= {};
  for (const [monday, week] of Object.entries(state.weeks)) {
    const [y, m, d] = monday.split("-").map(Number);
    week.meals.forEach((day, i) => day.forEach((meal, s) => {
      const date = dayKey(new Date(y, m - 1, d), i), r = meal.recipe;
      if ((!r && !meal.at) || state.shared[`m|${date}|${SLOTS[s]}`]) return;
      records.push({ t: "m", date, slot: SLOTS[s], id: r?.id ?? null, p: meal.people, at: meal.at || 1,
                     ...r && !shipped.has(r.id) ? { recipe: r } : {} });
    }));
    for (const e of week.extras) {
      const known = state.shared[`x|${e.name.toLowerCase()}`];
      if (known?.added) continue;
      records.push({ t: "x", name: e.name, added: true, done: known?.done ?? null, gone: known?.gone ?? null });
    }
    week.extras = [];
  }
  return records;
}

export const householdSize = state => state.shared?.["h|people"]?.n ?? 2;

// Nouveau nombre de personnes : les repas à venir qui suivaient l'ancien sont ajustés ; un nombre choisi à la main reste.
export function resize(state, n, catalog, today) {
  const old = householdSize(state), shipped = new Set(catalog.map(r => r.id)), from = dayKey(today);
  const records = [{ t: "h", n }];
  for (const [monday, week] of Object.entries(state.weeks)) {
    const [y, m, d] = monday.split("-").map(Number);
    week.meals.forEach((day, i) => day.forEach((meal, s) => {
      const date = dayKey(new Date(y, m - 1, d), i), r = meal.recipe;
      if (!r || date < from || meal.people !== old) return;
      records.push({ t: "m", date, slot: SLOTS[s], id: r.id, p: n, at: Date.now(), ...shipped.has(r.id) ? {} : { recipe: r } });
    }));
  }
  return records;
}

// Rejoindre un foyer : on repart de ses repas et de sa liste (le profil du téléphone reste).
export function joinHousehold(state) {
  const next = structuredClone(state);
  next.shared = {}; next.pending = {};
  for (const week of Object.values(next.weeks)) {
    week.meals = emptyWeek().meals;
    week.extras = []; week.checked = {};
  }
  return next;
}

// Une fois : les articles ajoutés sur ce téléphone avant le partage rejoignent la liste commune.
export function migrateShared(state, today) {
  const next = structuredClone(state);
  next.shared ??= {}; next.pending ??= {};
  for (const week of Object.values(next.weeks)) {
    for (const e of week.extras.filter(e => !e.pc)) {
      const r = { t: "x", name: String(e.name), added: true, done: e.checked ? dayKey(today) : null, gone: null };
      next.shared[recordId(r)] = r;
      next.pending[recordId(r)] = true;
    }
    week.extras = week.extras.filter(e => e.pc);
  }
  return next;
}

const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const hash = async s => b64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
const aesKey = key => crypto.subtle.importKey("raw", unb64(key), "AES-GCM", false, ["encrypt", "decrypt"]);
// L'adresse du foyer et des articles découle de la clé de liaison : rien de nouveau à scanner, aucun nom en clair.
export const roomOf = key => hash(`foyer|${key}`);
export const itemOf = (key, id) => hash(`${key}|${id}`);
export async function seal(key, record) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  let plain = new TextEncoder().encode(JSON.stringify(record));
  if (plain.length > 1200)  // la base refuse les valeurs de plus de 2000 caractères
    plain = new Uint8Array(await new Response(new Blob([plain]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(key), plain);
  return b64(new Uint8Array([...iv, ...new Uint8Array(data)]));
}
export async function unseal(key, sealed) {
  try {
    const raw = unb64(sealed);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, await aesKey(key), raw.slice(12)));
    if (plain[0] === 123) return JSON.parse(new TextDecoder().decode(plain));  // "{" : non compressé
    return await decode(new Blob([plain]));
  } catch { return null; }
}

