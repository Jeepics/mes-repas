import * as L from "./logic.js";
import { connect } from "./share.js";

const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const TEST = location.pathname.includes("/test/");  // version d'essai : ses données ne touchent jamais les vraies
const KEY = TEST ? "mesrepas-test" : "mesrepas", LINK = TEST ? "mesrepas-test.sync" : "mesrepas.sync";
const $ = s => document.querySelector(s);
function el(tag, props = {}, ...children) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children);
  return n;
}
function btn(text, label, onclick, props = {}) {
  const b = el("button", { type: "button", textContent: text, onclick, ...props });
  b.setAttribute("aria-label", label);
  return b;
}
function say(text) { $("#message").textContent = text || ""; $("#message").hidden = !text; }
const euros = x => x.toLocaleString("fr", { style: "currency", currency: "EUR" });

let catalog, baseTable, state, offset = 0, tab = "today";

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { say("Impossible d'enregistrer sur cet iPhone : tes changements seront perdus à la fermeture."); }
}
function week() { return state.weeks[L.mondayKey(new Date(), offset)]; }
function table() {
  return Object.fromEntries(Object.entries(baseTable).map(([n, row]) => [n, { ...row, ...state.prices[n] }]));
}
// --- Changer un repas : le changement part aux autres téléphones du foyer ---
function recipes() {
  const byId = new Map([...catalog, ...state.custom].map(r => [r.id, r]));
  return [...byId.values()].filter(r => !state.hidden.includes(r.id));
}
function avoid() {
  const ids = new Set(Object.values(state.history).flat());
  for (const w of Object.values(state.weeks)) for (const m of w.meals.flat()) if (m.recipe) ids.add(m.recipe.id);
  return ids;
}
function good() {
  if (!state.seasonal) return null;
  const [y, m, d] = L.mondayKey(new Date(), offset).split("-").map(Number);
  const month = new Date(y, m - 1, d + 3).getMonth() + 1, t = table();
  return r => L.inSeason(r, t, month);
}
function mealRecord(date, s, meal) {
  const shipped = new Set(catalog.map(r => r.id)), r = meal.recipe;
  return { t: "m", date, slot: L.SLOTS[s], id: r?.id ?? null, p: meal.people, at: Date.now(),
           ...r && !shipped.has(r.id) ? { recipe: r } : {} };
}
const peopleFor = meal => meal.recipe ? meal.people : L.householdSize(state);
function setMeal(date, s, meal) { put(mealRecord(date, s, meal)); }
function fillWeeks() {
  state = L.roll(state, new Date());
  const found = L.fillEmpty(state, recipes(), table(), new Date());
  if (!found.length) return say("Les 4 semaines sont déjà remplies.");
  put(...found.map(f => mealRecord(f.date, f.s, f)));
  say(`${found.length} repas ajoutés.`);
}

let undoTimer = null;
function toast(message, undo) {
  clearTimeout(undoTimer);
  $("#toast span").textContent = message;
  $("#toast button").onclick = () => { $("#toast").hidden = true; undo(); };
  $("#toast").hidden = false;
  undoTimer = setTimeout(() => $("#toast").hidden = true, 8000);
}
function changeMeal(day, s, recipe, message) {
  const date = dateKey(day), before = structuredClone(week().meals[day][s]);
  setMeal(date, s, { recipe, people: peopleFor(before) });
  toast(message, () => setMeal(date, s, before));
}
function reroll(day, s, wanted) {
  const meals = week().meals, now = meals[day][s].recipe;
  const inWeek = new Set(meals.flat().filter(m => m.recipe).map(m => m.recipe.id));
  const t = table();
  // Type demandé à la main : libre, même si l'autre repas du jour est du même type. Sinon la règle s'applique.
  const fitting = wanted ? recipes().filter(r => L.kind(r, t) === wanted) : L.compatible(recipes(), meals[day][1 - s].recipe, t);
  const r = L.pick(fitting, L.SLOTS[s], avoid(), Math.random, inWeek, now?.id, good());
  if (!r) return say("Aucune recette disponible pour ce repas.");
  changeMeal(day, s, r, now ? "Plat remplacé." : "Plat ajouté.");
}

const ICONS = { "végé": ["🥦", "végétarien"], poisson: ["🐟", "poisson"], viande: ["🥩", "viande"] };
function kindIcon(r, t) {
  const [icon, label] = ICONS[L.kind(r, t)];
  const i = el("i", { className: "k", textContent: icon, title: label });
  i.setAttribute("role", "img");
  i.setAttribute("aria-label", label);
  return i;
}

function dateKey(day) {
  const [y, m, d] = L.mondayKey(new Date(), offset).split("-").map(Number);
  const date = new Date(y, m - 1, d + day);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}
const me = () => state.profile ?? null;

// Ce que la personne a fait à la place du plat du foyer : resto, jeûne, ou rien (null).
function setOut(day, s, value) {
  const date = dateKey(day), slot = L.SLOTS[s];
  state = L.roll(state, new Date());
  const entry = state.resto[date] ??= {};
  if (value) entry[slot] = value; else delete entry[slot];
  save(); render();
}

function restoDialog(day, s) {
  const date = dateKey(day), slot = L.SLOTS[s], d = $("#resto");
  const now = state.resto[date]?.[slot]?.type === "jeune" ? null : state.resto[date]?.[slot];
  const types = Object.entries(L.RESTOS).map(([key, r], n) => el("label", { className: "pick" },
    el("input", { type: "radio", name: "type", value: key, checked: now ? now.type === key : n === 1 }), " " + r.label));
  const dishes = L.DISHES.map(x => el("label", { className: "pick" },
    el("input", { type: "checkbox", name: "item", value: x, checked: now ? now.items.includes(x) : x === "plat" }), " " + x));
  const total = el("p", { className: "nutri" });
  const read = () => ({ type: d.querySelector("[name=type]:checked").value, items: [...d.querySelectorAll("[name=item]:checked")].map(i => i.value) });
  const update = () => { const r = read(); total.textContent = `Environ ${L.restoKcal(r.type, r.items)} kcal (estimation)`; };
  const done = value => {
    d.close();
    setOut(day, s, value);
  };
  d.replaceChildren(el("h2", { textContent: `Au resto, ${DAYS[day]} ${slot}` }), el("div", { onchange: update }, ...types, el("h3", { textContent: "Pris" }), ...dishes), total,
    btn("Enregistrer", "Enregistrer le resto", () => done(read()), { className: "primary big" }),
    ...now ? [btn("Pas de resto", "Retirer le resto", () => done(null), { className: "big" })] : [],
    btn("Annuler", "Annuler", () => d.close(), { className: "big" }));
  update();
  d.showModal();
}

function sheet(meal, day, s, t) {
  const d = $("#actions"), r = meal.recipe;
  const act = (text, run, props = {}) => btn(text, text, () => { d.close(); run(); }, { className: "big", ...props });
  const items = [el("h2", { textContent: `${DAYS[day]} ${L.SLOTS[s]}` })];
  if (r) items.push(act("Voir la recette", () => detail(r, meal.people, t)));
  const kinds = [["végé", "🥦 Végé"], ["viande", "🥩 Viande"], ["poisson", "🐟 Poisson"]].map(([k, text]) =>
    act(text, () => reroll(day, s, k), { className: "" }));
  items.push(act("Choisir un autre plat", () => reroll(day, s)), el("div", { className: "kinds" }, ...kinds));
  {
    const out = state.resto[dateKey(day)]?.[L.SLOTS[s]];
    items.push(act("Au resto", () => restoDialog(day, s)));
    if (out?.type !== "jeune") items.push(act("Je jeûne", () => setOut(day, s, { type: "jeune", items: [] })));
    if (out) items.push(act(out.type === "jeune" ? "Annuler le jeûne" : "Annuler le resto", () => setOut(day, s, null)));
  }
  if (r) {
    const people = el("select", { onchange: e => { d.close(); setMeal(dateKey(day), s, { recipe: r, people: +e.target.value }); } });
    for (let n = 1; n <= 20; n++) people.add(new Option(`${n} pers.`, n, false, n === meal.people));
    items.push(el("label", { className: "field" }, "Nombre de personnes", people));
  }
  if (r) items.push(act("Retirer ce repas", () => changeMeal(day, s, null, "Repas retiré."), { className: "big danger" }));
  d.replaceChildren(...items, act("Fermer", () => {}));
  d.showModal();
}

function mealCard(meal, day, s, t) {
  const slot = L.SLOTS[s], where = `${DAYS[day]} ${slot}`, r = meal.recipe;
  const out = state.resto[dateKey(day)]?.[slot];
  const more = btn("⋯", `Actions, ${where}`, () => sheet(meal, day, s, t), { className: "more" });
  if (!r && !out) return el("div", { className: "meal " + slot }, el("div", { className: "none" },
    el("span", { textContent: `${slot} : pas de repas` }), btn("+", `Ajouter un plat, ${where}`, () => reroll(day, s)), more));
  let title, info;
  if (out?.type === "jeune") {
    title = "Je jeûne";
    info = `${slot} · 0 kcal`;
  } else if (out) {
    title = `Au resto : ${L.RESTOS[out.type]?.label}`;
    info = `${slot} · ${L.restoKcal(out.type, out.items)} kcal`;
  } else {
    const c = L.mealCost(r, meal.people, t);
    title = r.name;
    info = `${slot} · ${r.minutes} min · ` + (c.missing.length === r.ingredients.length ? "prix inconnu" : "≈ " + euros(c.leclerc) + (c.missing.length ? " + ?" : ""));
  }
  const open = () => out?.type === "jeune" ? sheet(meal, day, s, t) : out ? restoDialog(day, s) : detail(r, meal.people, t);
  const card = el("div", { className: "meal full " + slot }, ...out ? [] : [kindIcon(r, t)],
    el("button", { type: "button", className: "name", textContent: title }),
    el("div", { className: "meta" }, el("span", { textContent: info }), more));
  card.onclick = e => { if (!e.target.closest("button.more")) open(); };
  return card;
}

function detail(r, people, t) {
  const n = L.nutrition(r, t), d = $("#detail");
  d.replaceChildren(el("h2", { textContent: r.name }),
    el("p", { className: "nutri", textContent: `Par personne : ${Math.round(n.kcal)} kcal · P ${Math.round(n.p)} g · G ${Math.round(n.g)} g · L ${Math.round(n.l)} g` + (n.missing.length ? ` (non comptés : ${n.missing.join(", ")})` : "") }),
    el("h3", { textContent: `Ingrédients pour ${people} pers.` }),
    el("ul", {}, ...r.ingredients.map(i => el("li", { textContent: `${i.name} : ${(Math.round(i.qty * people * 100) / 100).toLocaleString("fr")} ${i.unit}` }))),
    el("h3", { textContent: "Étapes" }),
    el("ol", {}, ...r.steps.map(x => el("li", { textContent: x }))),
    btn("Fermer", "Fermer", () => d.close(), { className: "big" }));
  d.showModal();
  d.scrollTop = 0;
}

// En-tête d'un jour : le total du foyer, ou le suivi de la personne avec sa jauge.
function dayHead(day, d, t, label = DAYS[d]) {
  const info = el("span"), profile = me() ?? (state.resto[dateKey(d)] && Object.keys(state.resto[dateKey(d)]).length ? { name: "Moi" } : null);
  const head = el("div", { className: "day" + (offset === 0 && d === (new Date().getDay() + 6) % 7 ? " today" : "") }, el("b", { textContent: label }), info);
  if (profile) {
    const total = L.dayTotal(day, state.resto[dateKey(d)], t), goal = L.target(profile), part = goal && Math.round(goal * 0.7);
    info.append(el("strong", { textContent: `${profile.name} : ${total.kcal} kcal` }),
      (part ? ` sur ${part}` : "") + (total.missing.length ? ` · sans ${total.missing.join(" ni ")}` : ""));
    if (part) head.append(el("div", { className: "gauge" + (total.kcal > part ? " over" : "") },
      el("i", { style: `width:${Math.min(100, 100 * total.kcal / part)}%` })));
    return head;
  }
  const meals = day.filter(m => m.recipe).map(m => L.nutrition(m.recipe, t));
  if (meals.length) {
    const sum = k => Math.round(meals.reduce((a, n) => a + n[k], 0));
    info.append(el("strong", { textContent: `${Math.round(sum("kcal") / 10) * 10} kcal` }),
      ` P ${sum("p")} · G ${sum("g")} · L ${sum("l")}` + (!day[0].recipe ? " · soir seulement" : !day[1].recipe ? " · midi seulement" : ""));
  }
  return head;
}

function renderToday(w, t) {
  const d = (new Date().getDay() + 6) % 7, day = w.meals[d];
  $("#view-today").replaceChildren(
    dayHead(day, d, t, new Date().toLocaleDateString("fr", { weekday: "long", day: "numeric", month: "long" })),
    mealCard(day[0], d, 0, t), mealCard(day[1], d, 1, t));
}

function renderMenu(w, t) {
  const box = $("#view-menu");
  box.replaceChildren();
  box.append(btn("Remplir les semaines", "Remplir les cases vides des 4 semaines", fillWeeks, { className: "primary big" }),
    btn("Renouveler les 3 prochaines semaines", "Renouveler les 3 prochaines semaines", renew, { className: "big" }),
    btn("Frigo", "Cuisiner avec ce qui reste", fridgeDialog, { className: "big" }));
  w.meals.forEach((day, d) => box.append(dayHead(day, d, t), mealCard(day[0], d, 0, t), mealCard(day[1], d, 1, t)));
}

function check(text, done, toggle, ...extra) {
  const input = el("input", { type: "checkbox", checked: done, onchange: toggle });
  return el("div", { className: "item" + (done ? " done" : "") }, el("label", {}, input, el("span", { textContent: text })), ...extra);
}

// --- Liste partagée entre les téléphones ---
let channel = null, online = false, flushing = false;
async function flush() {
  if (!channel || flushing) return;
  flushing = true;
  try {
    for (const id of Object.keys(state.pending)) {
      const record = state.shared[id];
      if (record) await channel.send(record);
      L.markSent(state, id, record);  // modifié entre-temps : il repart
    }
    save();
  } catch { online = false; }
  finally { flushing = false; }
}
function put(...records) {
  for (const record of records) {
    const id = L.recordId(record);
    state.shared[id] = record;
    state.pending[id] = true;
  }
  if (records.some(r => r.t === "m")) state = L.applyMeals(state, catalog);
  save(); render(); flush();
}
async function share() {
  channel?.close();
  channel = null;
  const l = link();
  if (!l) return;
  channel = await connect(l.key, records => {
    state.shared = L.mergeShared(state.shared, state.pending, records);
    state = L.applyMeals(state, catalog);
    if (!state.taken) {  // première lecture du foyer : on y verse ce que ce téléphone avait et qui y manque
      state.taken = true;
      const missing = L.takeover(state, catalog, new Date());
      if (missing.length) return put(...missing);
    }
    save(); render(); flush();
  }, ok => { if (ok !== online) { online = ok; render(); } if (ok) flush(); });
}

let listDay = 0;  // vue « Jour » : 0 = aujourd'hui
let draft = "";  // saisie en cours, gardée quand l'autre téléphone fait rafraîchir la liste
function renderList(w, t) {
  const box = $("#view-list");
  box.replaceChildren(btn(state.shop ? "Quitter le mode magasin" : "Mode magasin", "Mode magasin",
    () => { state.shop = !state.shop; save(); render(); }, { className: state.shop ? "big primary" : "big" }));
  box.classList.toggle("shop", !!state.shop);
  box.append(el("p", { className: "muted", textContent: !link() ? "Liste propre à ce téléphone : crée ou rejoins un foyer (Réglages) pour la partager."
    : online ? "Liste partagée ✓" : "Hors ligne : tes coches partiront au retour du réseau." }));
  const inCart = [];
  // Trois vues : un jour, les 7 prochains jours (les deux suivent les achats jour par jour), ou une semaine.
  const rolling = !state.byWeek, byDay = rolling && !!state.byDay, today = new Date();
  const inDays = n => new Date(today.getFullYear(), today.getMonth(), today.getDate() + n);
  const days = (byDay ? [listDay] : [0, 1, 2, 3, 4, 5, 6]).map(n => {
    const date = inDays(n);
    const meals = state.weeks[L.mondayKey(date)].meals[(date.getDay() + 6) % 7];
    return [L.dayKey(date), meals.filter(m => m.recipe).map(m => [m.recipe, m.people])];
  });
  const long = date => date.toLocaleDateString("fr", { day: "numeric", month: "long" });
  const mode = (text, byWeek, day, on) => btn(text, text, () => { state.byWeek = byWeek; state.byDay = day; save(); render(); }, { className: on ? "on" : "" });
  box.append(el("nav", { className: "seg" }, mode("Jour", false, true, byDay), mode("7 jours", false, false, rolling && !byDay), mode("Semaine", true, false, !rolling)));
  if (byDay) box.append(el("nav", { className: "seg days" }, ...[0, 1, 2, 3, 4, 5, 6].map(n =>
    btn(inDays(n).toLocaleDateString("fr", { weekday: "short", day: "numeric" }), long(inDays(n)), () => { listDay = n; render(); }, { className: n === listDay ? "on" : "" }))));
  if (rolling) box.append(el("h3", { textContent: byDay ? `Courses du ${inDays(listDay).toLocaleDateString("fr", { weekday: "long", day: "numeric", month: "long" })}`
    : `Courses du ${long(today)} au ${long(inDays(6))}` }));
  const planned = rolling ? days.flatMap(([, meals]) => meals.map(([recipe, people]) => ({ recipe, people }))) : w.meals.flat().filter(m => m.recipe);
  // En vue « 7 jours », le frais qui ne tiendrait pas jusqu'au repas passe dans « Plus tard ».
  const split = rolling && !byDay ? L.freshSplit(days, table()) : null;
  const nowDays = split?.now ?? days;
  const groups = rolling ? L.needList(nowDays, L.boughtOf(state.shared)) : L.buildList(planned.map(m => [m.recipe, m.people]));
  const later = split ? L.needList(split.later, L.boughtOf(state.shared)).flatMap(g => g.items) : [];
  const monday = L.mondayKey(new Date(), offset), current = L.mondayKey(new Date());
  const isDone = i => rolling ? i.done : state.shared[`w|${monday}|${i.key}`]?.label === i.label;
  const tick = (i, shown = nowDays) => put(!rolling ? { t: "w", w: monday, k: i.key, label: isDone(i) ? null : i.label }
    : { t: "b", k: i.key, d: bought(i, shown) });
  // Cocher ne touche que les jours affichés : ce qui a été acheté pour d'autres jours reste.
  function bought(i, shown) {
    const d = { ...L.boughtOf(state.shared)[i.key] };
    for (const [date, meals] of shown) {
      const q = L.quantities(meals)[i.key];
      if (!q) continue;
      if (i.done) delete d[date]; else d[date] = q;
    }
    return d;
  }
  const extras = L.sharedExtras(state.shared, w.extras.filter(e => e.pc).map(e => e.name), rolling ? current : monday);
  const extra = (name, changes) => {
    const known = state.shared[`x|${name.toLowerCase()}`];
    put({ t: "x", name, added: known?.added ?? false, done: known?.done ?? null, gone: known?.gone ?? null, ...changes });
  };
  const today_ = L.dayKey(new Date());
  if (planned.length) {
    const costs = planned.map(m => L.mealCost(m.recipe, m.people, t));
    const sum = k => costs.reduce((a, c) => a + c[k], 0);
    const [lec, car] = [sum("leclerc"), sum("carrefour")];
    const missing = new Set(costs.flatMap(c => c.missing.map(x => x.toLowerCase()))).size;
    box.append(el("div", { id: "budget" },
      el("div", { className: lec < car ? "best" : "" }, el("span", { textContent: "Leclerc" }), el("b", { textContent: "≈ " + euros(lec) })),
      el("div", { className: car < lec ? "best" : "" }, el("span", { textContent: "Carrefour" }), el("b", { textContent: "≈ " + euros(car) })),
      el("small", { textContent: "Estimation sur les quantités utilisées, hors « hors repas »" + (missing ? ` · ${missing} ingrédient(s) non compté(s)` : "") })));
  }
  const items = groups.flatMap(g => g.items);
  const total = items.length + extras.length;
  if (total) {
    const done = items.filter(isDone).length + extras.filter(x => x.checked).length;
    box.append(el("div", { className: "progress" },
      el("div", {}, el("i", { style: `width:${100 * done / total}%` })),
      el("small", { textContent: done === total ? "Tout est dans le panier 🥕" : `${done} / ${total} dans le caddie` })));
  } else box.append(el("p", { className: "muted", textContent: "Ajoute des repas pour voir la liste." }));
  for (const g of groups) {
    const rows = [];
    for (const i of g.items) {
      const done = isDone(i);
      (state.shop && done ? inCart : rows).push(check(i.label, done, () => tick(i)));
    }
    if (rows.length) box.append(el("h3", { textContent: g.aisle }), ...rows);
  }
  if (later.length) {
    const t = table();
    box.append(el("h3", { textContent: "Plus tard (frais)" }),
      el("p", { className: "muted", textContent: "Acheté aujourd'hui, ça ne tiendrait pas jusqu'au repas. Coche quand même si tu congèles." }),
      ...later.map(i => {
        const [y, m, d] = split.from[i.key].split("-").map(Number);
        const when = new Date(y, m - 1, d).toLocaleDateString("fr", { weekday: "long", day: "numeric" });
        const freeze = t[i.key.split("|")[0]]?.kind ? " (ou à congeler)" : "";
        return check(`${i.label} · dès ${when}${freeze}`, i.done, () => tick(i, split.later));
      }));
  }
  box.append(el("h3", { textContent: "Hors repas" }));
  for (const e of extras) box.append(check(e.name, e.checked, () => extra(e.name, { done: e.checked ? null : today_ }),
    btn("✕", `Supprimer ${e.name}`, () => extra(e.name, { gone: today_ }))));
  const input = el("input", { placeholder: "café, lessive…", value: draft, maxLength: 200, oninput: e => { draft = e.target.value; } });
  input.setAttribute("aria-label", "Article à ajouter");
  box.append(el("form", { className: "add", onsubmit: ev => {
    ev.preventDefault();
    const name = input.value.trim();
    if (name) { draft = ""; extra(name, { added: true, done: null, gone: null }); }
  } }, input, el("button", { className: "primary", textContent: "Ajouter" })));
  if (inCart.length) box.append(el("h3", { textContent: "Dans le caddie" }), ...inCart);
}

function renderProfile() {
  const box = $("#view-profile");
  const p = state.profile ?? L.cleanProfile({});
  const set = (key, value) => {
    const next = L.cleanProfile({ ...p, [key]: value });
    say(value !== "" && next[key] === null ? "Valeur hors limites." : "");
    state.profile = next;
    save(); render();
  };
  box.replaceChildren(el("p", { className: "muted", textContent: "Ton profil reste sur ce téléphone." }));
  const field = (label, key, props = {}) => el("label", { className: "field" }, label,
    el("input", { value: p[key] ?? "", onchange: e => set(key, e.target.value), ...props }));
  const choice = (label, key, options) => {
    const s = el("select", { onchange: e => set(key, e.target.value) });
    for (const [value, text] of options) s.add(new Option(text, value));
    s.value = p[key];
    return el("label", { className: "field" }, label, s);
  };
  const goal = L.target(p);
  box.append(field("Prénom", "name", { maxLength: 20 }),
    choice("Sexe", "sex", [["", "à choisir"], ["f", "femme"], ["h", "homme"]]),
    field("Âge", "age", { inputMode: "numeric" }), field("Taille (cm)", "height", { inputMode: "numeric" }),
    field("Poids (kg)", "weight", { inputMode: "decimal" }),
    choice("Activité", "activity", Object.keys(L.ACTIVITIES).map(x => [x, x])),
    choice("Objectif", "goal", Object.keys(L.GOALS).map(x => [x, x === "maintenir" ? "maintenir le poids" : x + " du poids"])),
    el("p", { className: "nutri", textContent: goal ? `Repère : ${goal} kcal par jour, dont ${Math.round(goal * 0.7)} pour le midi et le soir (estimation, pas un avis médical).` : "Complète sexe, âge, taille et poids pour voir ton repère." }));
}

function render() {
  $("#weeks").replaceChildren(...Array.from({ length: L.WEEKS }, (_, n) => {
    const [, m, d] = L.mondayKey(new Date(), n).split("-");
    return btn(`${d}/${m}`, `Semaine du ${d}/${m}`, () => { offset = n; render(); }, { className: n === offset ? "on" : "" });
  }));
  if (tab === "today" || (tab === "list" && !state.byWeek)) offset = 0;
  for (const b of document.querySelectorAll("#tabs button")) b.classList.toggle("on", b.dataset.tab === tab);
  for (const v of ["today", "menu", "list", "profile", "settings"]) $(`#view-${v}`).hidden = v !== tab;
  $("#weeks").hidden = tab !== "menu" && !(tab === "list" && state.byWeek);
  const t = table();
  const l = link();
  $("#sync-state").textContent = l
    ? "Foyer partagé : repas et courses sont communs aux téléphones qui ont scanné ton code."
    : "Crée ton foyer, ou scanne le code d'un foyer existant.";
  $("#home-create").hidden = !!l || !window.qrcode;
  $("#home-show").hidden = !l || !window.qrcode;
  $("#seasonal").checked = state.seasonal !== false;
  $("#household").value = L.householdSize(state);
  if (tab === "today") renderToday(week(), t); else renderMenu(week(), t);
  renderList(week(), t);
  renderProfile();
}

// --- Liaison du foyer ---
function link() {
  try { return JSON.parse(localStorage.getItem(LINK)); } catch { return null; }
}
function renew() {
  if (!confirm("Remplacer les repas des 3 prochaines semaines ? La semaine en cours ne change pas.")) return;
  state = L.roll(state, new Date());
  const found = L.renewNext(state, recipes(), table(), new Date());
  const before = found.map(f => {
    const [y, m, d] = f.date.split("-").map(Number), date = new Date(y, m - 1, d);
    return [f.date, f.s, structuredClone(state.weeks[L.mondayKey(date)].meals[(date.getDay() + 6) % 7][f.s])];
  });
  put(...found.map(f => mealRecord(f.date, f.s, f)));
  toast("3 semaines renouvelées.", () => put(...before.map(([date, s, meal]) => mealRecord(date, s, meal))));
}

const stock = new Set();  // ce qui reste dans le frigo, le temps de la visite
function fridgeDialog() {
  const d = $("#fridge"), today = new Date();
  const aisles = new Map(catalog.flatMap(r => r.ingredients.map(i => [i.name, i.aisle])));
  const when = el("select"), slot = el("select"), results = el("div"), boxes = el("div", { className: "stock" });
  for (let n = 0; n < 7; n++) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + n);
    when.add(new Option(date.toLocaleDateString("fr", { weekday: "long", day: "numeric" }), L.dayKey(date)));
  }
  L.SLOTS.forEach(x => slot.add(new Option(x, x)));
  slot.value = "soir";
  const show = () => {
    const found = L.fridge(recipes(), [...stock]).slice(0, 12);
    results.replaceChildren(...found.length ? found.map(({ recipe, used }) => btn(`${recipe.name} · ${used.join(", ")}`, `Placer ${recipe.name}`, () => {
      const [y, m, day] = when.value.split("-").map(Number), date = new Date(y, m - 1, day), s = L.SLOTS.indexOf(slot.value);
      const people = peopleFor(state.weeks[L.mondayKey(date)].meals[(date.getDay() + 6) % 7][s]);
      d.close();
      setMeal(when.value, s, { recipe, people });
      say(`${recipe.name} placé.`);
    }, { className: "big" })) : [el("p", { className: "muted", textContent: stock.size ? "Aucune recette ne les utilise." : "Coche au moins un ingrédient." })]);
  };
  const search = el("input", { type: "search", placeholder: "Chercher un ingrédient…", oninput: () => list() });
  search.setAttribute("aria-label", "Chercher un ingrédient");
  const list = () => {
    const q = search.value.trim().toLowerCase();
    boxes.replaceChildren(...L.AISLES.flatMap(aisle => {
      const names = [...aisles].filter(([n, a]) => a === aisle && n.includes(q)).map(([n]) => n).sort((a, b) => a.localeCompare(b, "fr"));
      return names.length ? [el("h3", { textContent: aisle }), ...names.map(n => el("label", { className: "pick" },
        el("input", { type: "checkbox", checked: stock.has(n), onchange: e => { e.target.checked ? stock.add(n) : stock.delete(n); show(); } }), " " + n))] : [];
    }));
  };
  list(); show();
  d.replaceChildren(el("h2", { textContent: "Dans le frigo" }), search, boxes,
    el("label", { className: "field" }, "Jour", when), el("label", { className: "field" }, "Repas", slot), results,
    btn("Fermer", "Fermer", () => d.close(), { className: "big" }));
  d.showModal();
  d.scrollTop = 0;
}

// --- Foyer ---
function showHome() {
  const l = link(), d = $("#home");
  const qr = window.qrcode(0, "M");
  qr.addData(`${location.origin}${location.pathname}#foyer=${l.key}`);
  qr.make();
  d.replaceChildren(el("h2", { textContent: "Mon foyer" }),
    el("p", { className: "muted", textContent: "Nouveau téléphone : scanne avec l'appareil photo pour ouvrir l'app et l'installer. App déjà installée : Réglages, « Scanner un QR code ». Ce code donne accès à tes repas : ne le montre qu'à ton foyer." }),
    el("img", { src: qr.createDataURL(6, 24), alt: "QR code du foyer", className: "qr" }),
    btn("Fermer", "Fermer", () => d.close(), { className: "big" }));
  d.showModal();
}
function createHome() {
  const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  try { localStorage.setItem(LINK, JSON.stringify({ key, url: null })); }
  catch { return say("Impossible d'enregistrer le foyer sur ce téléphone."); }
  // Ce qui est déjà sur ce téléphone part dans le foyer.
  const meals = [];
  for (const [monday, w] of Object.entries(state.weeks)) {
    const [y, m, d] = monday.split("-").map(Number);
    w.meals.forEach((day, i) => day.forEach((meal, s) => { if (meal.recipe) meals.push(mealRecord(L.dayKey(new Date(y, m - 1, d), i), s, meal)); }));
  }
  state.taken = true;
  put(...meals);
  share();
  showHome();
}

function joinHome(key) {
  if (link()?.key === key) return say("Ce téléphone est déjà dans ce foyer.");
  const busy = link() || Object.values(state.weeks).some(w => w.meals.flat().some(m => m.recipe));
  if (busy && !confirm("Rejoindre ce foyer ? Tes repas et ta liste seront remplacés par les siens.")) return;
  state = L.joinHousehold(state);
  save();
  try { localStorage.setItem(LINK, JSON.stringify({ key, url: null })); }
  catch { return say("Impossible d'enregistrer la liaison sur ce téléphone."); }
  render(); say("Tu as rejoint le foyer.");
  share();
}

// Arrivée par le QR scanné avec l'appareil photo : l'adresse porte le code du foyer.
function joinFromAddress() {
  const found = L.parsePairing(location.href);
  if (!found) return;
  // Sur iPhone, l'icône installée ne reçoit rien de ce que Safari enregistre : il faut rescanner depuis l'app.
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone)
    return say("Ajoute d'abord Mes repas à l'écran d'accueil (bouton Partager), ouvre l'icône, puis rescanne ce même code : Réglages, « Scanner un QR code ».");
  history.replaceState(null, "", location.pathname);
  joinHome(found.key);
}

// --- Réception par QR code ---
let stream = null, scanToken = 0;
function stopCamera() {
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  if ($("#scanner").open) $("#scanner").close();
}

async function accept(frames) {
  try {
    const blob = L.readFrames(frames);
    const p = await L.decode(blob);
    const next = await L.receive(state, blob, catalog, new Date());
    const today = new Date();
    const sent = p.weeks.filter(w => w.monday >= L.mondayKey(today));
    const meals = sent.reduce((n, w) => n + (w.meals?.flat().filter(Boolean).length ?? 0), 0);
    const has = sent.some(w => w.meals && state.weeks[w.monday]?.meals.flat().some(m => m.recipe));
    const target = Math.max(0, Array.from({ length: L.WEEKS }, (_, n) => L.mondayKey(today, n)).indexOf(sent[0].monday));
    const question = `Recevoir ${sent.length} semaine(s), ${meals} repas ?`
      + (has ? "\n\nLes repas de ces semaines sur l'iPhone seront remplacés. Tes articles ajoutés et tes coches sont gardés." : "");
    if (!confirm(question)) return;
    state = next; offset = target; tab = "menu";
    save(); render(); say("Semaine reçue.");
  } catch (e) { say(e.message); }
}

async function scan() {
  say("");
  const status = $("#scan-status"), video = $("#scanner video");
  status.textContent = "";
  $("#scanner").showModal();
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } });
  } catch {
    stopCamera();
    return say("Impossible d'ouvrir la caméra. Autorise-la pour Mes repas, puis réessaie.");
  }
  if (!$("#scanner").open) return stopCamera();
  video.srcObject = stream;
  video.play().catch(() => {});
  const mine = ++scanToken;
  const canvas = el("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
  let id = null, got = new Map();
  const tick = () => {
    if (!stream || mine !== scanToken) return;
    if (video.readyState >= 2 && video.videoWidth) {
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0);
      const code = window.jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" });
      if (code?.binaryData.length) {
        const bytes = Uint8Array.from(code.binaryData);
        const pairing = L.parsePairing(new TextDecoder().decode(bytes));
        if (pairing) {
          stopCamera();
          return joinHome(pairing.key);
        }
        try {
          const f = L.parseFrame(bytes);
          if (f.id !== id) { id = f.id; got = new Map(); }
          got.set(f.index, bytes);
          status.textContent = f.total > 1 ? `${got.size} / ${f.total} parties lues, garde le téléphone en face` : "";
          if (got.size >= f.total) { const frames = [...got.values()]; stopCamera(); return accept(frames); }
        } catch (e) { status.textContent = e.message; }
      }
    }
    setTimeout(tick, 120);
  };
  tick();
}

async function start() {
  if (TEST) document.querySelector("h1").textContent = "Mes repas · TEST";
  const get = async f => { const r = await fetch(f); if (!r.ok) throw new Error(f); return r.json(); };
  [catalog, baseTable] = await Promise.all([get("./data/catalog.json"), get("./data/ingredients.json")]);
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch { /* stockage indisponible */ }
  const loaded = L.load(raw);
  if (loaded.corrupt) {
    try { localStorage.setItem(KEY + ".bak", raw); } catch { /* rien de plus à faire */ }
    say("Les données de l'app étaient illisibles, elle repart de zéro. Touche « Remplir les semaines », ou rejoins ton foyer.");
  }
  state = L.migrateShared(L.roll(loaded.state, new Date()), new Date());
  // Ancienne liaison au PC : la même clé devient le code du foyer, sans rien rescanner.
  const old = link();
  if (old?.url) localStorage.setItem(LINK, JSON.stringify({ key: old.key, url: null }));
  save();
  render();
  document.querySelectorAll("#tabs button").forEach(b => b.onclick = () => { tab = b.dataset.tab; say(""); render(); scrollTo(0, 0); });
  $("#scan").onclick = scan;
  for (let n = 1; n <= 20; n++) $("#household").add(new Option(`${n} pers.`, n));
  $("#household").onchange = e => { put(...L.resize(state, +e.target.value, catalog, new Date())); say("Repas à venir ajustés."); };
  $("#seasonal").onchange = e => { state.seasonal = e.target.checked; save(); render(); };
  $("#home-create").onclick = createHome;
  $("#home-show").onclick = showHome;
  $("#scan-cancel").onclick = stopCamera;
  $("#scanner").onclose = stopCamera;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopCamera();
    else { state = L.roll(state, new Date()); save(); render(); share(); }
  });
  navigator.storage?.persist?.();
  addEventListener("online", () => { share(); });
  share();
  joinFromAddress();
  addEventListener("hashchange", joinFromAddress);
}

start().catch(() => say("L'app n'a pas pu se charger. Ouvre-la une première fois avec du réseau."));
if ("serviceWorker" in navigator) {
  // Une mise à jour du cache doit prendre effet tout de suite, sauf à la toute première installation.
  const controlled = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (controlled) location.reload(); });
  navigator.serviceWorker.register("./sw.js");
}
