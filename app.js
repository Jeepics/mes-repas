import * as L from "./logic.js";

const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const KEY = "mesrepas", LINK = "mesrepas.sync";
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

let catalog, baseTable, state, offset = 0, tab = "menu";

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { say("Impossible d'enregistrer sur cet iPhone : tes changements seront perdus à la fermeture."); }
}
function week() { return state.weeks[L.mondayKey(new Date(), offset)]; }
function change(fn) { state = L.roll(state, new Date()); fn(week()); save(); render(); }
function table() {
  return Object.fromEntries(Object.entries(baseTable).map(([n, row]) => [n, { ...row, ...state.prices[n] }]));
}
function recipes() {
  const byId = new Map([...catalog, ...state.custom].map(r => [r.id, r]));
  return [...byId.values()].filter(r => !state.hidden.includes(r.id));
}
function avoid() {
  const ids = new Set(Object.values(state.history).flat());
  for (const w of Object.values(state.weeks)) for (const m of w.meals.flat()) if (m.recipe) ids.add(m.recipe.id);
  return ids;
}

function reroll(day, s) {
  change(w => {
    const inWeek = new Set(w.meals.flat().filter(m => m.recipe).map(m => m.recipe.id));
    const r = L.pick(recipes(), L.SLOTS[s], avoid(), Math.random, inWeek, w.meals[day][s].recipe?.id);
    if (r) w.meals[day][s].recipe = r; else say("Aucune recette disponible pour ce repas.");
  });
}

function mealCard(meal, day, s, t) {
  const slot = L.SLOTS[s], where = `${DAYS[day]} ${slot}`, r = meal.recipe;
  if (!r) return el("div", { className: "meal " + slot }, el("div", { className: "none" },
    el("span", { textContent: `${slot} : pas de repas` }), btn("+", `Ajouter un plat, ${where}`, () => reroll(day, s))));
  const c = L.mealCost(r, meal.people, t);
  const price = c.missing.length === r.ingredients.length ? "prix inconnu" : "≈ " + euros(c.leclerc) + (c.missing.length ? " + ?" : "");
  const people = el("select", { onchange: e => change(w => { w.meals[day][s].people = +e.target.value; }) });
  people.setAttribute("aria-label", `Convives, ${where}`);
  for (let n = 1; n <= 20; n++) people.add(new Option(`${n} pers.`, n, false, n === meal.people));
  return el("div", { className: "meal " + slot },
    el("button", { type: "button", className: "name", onclick: () => detail(r, meal.people, t) }, r.name,
      el("small", { textContent: `${slot} · ${r.minutes} min · ${price}` })),
    el("div", { className: "tools" }, people,
      btn("↻", `Autre plat, ${where}`, () => reroll(day, s)),
      btn("✕", `Pas de repas, ${where}`, () => change(w => { w.meals[day][s].recipe = null; }))));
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

function renderMenu(w, t) {
  const box = $("#view-menu");
  box.replaceChildren();
  const today = (new Date().getDay() + 6) % 7;
  w.meals.forEach((day, d) => {
    const meals = day.filter(m => m.recipe).map(m => L.nutrition(m.recipe, t));
    const info = el("span");
    if (meals.length) {
      const sum = k => Math.round(meals.reduce((a, n) => a + n[k], 0));
      info.append(el("strong", { textContent: `${Math.round(sum("kcal") / 10) * 10} kcal` }),
        ` P ${sum("p")} · G ${sum("g")} · L ${sum("l")}` + (!day[0].recipe ? " · soir seulement" : !day[1].recipe ? " · midi seulement" : ""));
    }
    box.append(el("div", { className: "day" + (offset === 0 && d === today ? " today" : "") }, el("b", { textContent: DAYS[d] }), info),
      mealCard(day[0], d, 0, t), mealCard(day[1], d, 1, t));
  });
  box.append(btn("Nouvelle semaine", "Nouvelle semaine", () => {
    if (w.meals.flat().some(m => m.recipe) && !confirm("Remplacer les repas de cette semaine ?")) return;
    change(x => { x.meals = L.generate(recipes(), avoid(), Math.random); x.checked = {}; });
    scrollTo(0, 0);
  }, { className: "primary big" }));
}

function check(text, done, toggle, ...extra) {
  const input = el("input", { type: "checkbox", checked: done, onchange: toggle });
  return el("div", { className: "item" + (done ? " done" : "") }, el("label", {}, input, el("span", { textContent: text })), ...extra);
}

function renderList(w, t) {
  const box = $("#view-list");
  box.replaceChildren();
  const planned = w.meals.flat().filter(m => m.recipe);
  const groups = L.buildList(planned.map(m => [m.recipe, m.people]));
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
  const total = items.length + w.extras.length;
  if (total) {
    const done = items.filter(i => w.checked[i.key] === i.label).length + w.extras.filter(x => x.checked).length;
    box.append(el("div", { className: "progress" },
      el("div", {}, el("i", { style: `width:${100 * done / total}%` })),
      el("small", { textContent: done === total ? "Tout est dans le panier 🥕" : `${done} / ${total} dans le caddie` })));
  } else box.append(el("p", { className: "muted", textContent: "Ajoute des repas, ou reçois ta semaine du PC, pour voir la liste." }));
  for (const g of groups) {
    box.append(el("h3", { textContent: g.aisle }));
    for (const i of g.items) box.append(check(i.label, w.checked[i.key] === i.label, () => change(x => {
      if (x.checked[i.key] === i.label) delete x.checked[i.key]; else x.checked[i.key] = i.label;
    })));
  }
  box.append(el("h3", { textContent: "Hors repas" }));
  w.extras.forEach((e, n) => box.append(check(e.name, e.checked, () => change(x => { x.extras[n].checked = !x.extras[n].checked; }),
    btn("✕", `Supprimer ${e.name}`, () => change(x => { x.extras.splice(n, 1); })))));
  const input = el("input", { placeholder: "café, lessive…" });
  input.setAttribute("aria-label", "Article à ajouter");
  box.append(el("form", { className: "add", onsubmit: ev => {
    ev.preventDefault();
    const name = input.value.trim();
    if (name) change(x => { x.extras.push({ name, checked: false, pc: false }); });
  } }, input, el("button", { className: "primary", textContent: "Ajouter" })));
}

function render() {
  $("#weeks").replaceChildren(...Array.from({ length: L.WEEKS }, (_, n) => {
    const [, m, d] = L.mondayKey(new Date(), n).split("-");
    return btn(`${d}/${m}`, `Semaine du ${d}/${m}`, () => { offset = n; render(); }, { className: n === offset ? "on" : "" });
  }));
  for (const b of document.querySelectorAll("#tabs button")) b.classList.toggle("on", b.dataset.tab === tab);
  for (const v of ["menu", "list", "settings"]) $(`#view-${v}`).hidden = v !== tab;
  $("#weeks").hidden = tab === "settings";
  const t = table();
  const linked = !!link();
  $("#sync-state").textContent = linked
    ? "Téléphone lié : les nouveautés du PC arrivent à l'ouverture de l'app."
    : "Sur le PC, clique sur « QR code mobile », puis scanne le code affiché.";
  $("#refresh").hidden = !linked;
  renderMenu(week(), t);
  renderList(week(), t);
}

// --- Synchro par internet ---
function link() {
  try { return JSON.parse(localStorage.getItem(LINK)); } catch { return null; }
}
let syncing = false;
async function sync(asked) {
  const l = link();
  if (!l || syncing) return;
  syncing = true;
  try {
    let bytes;
    try {
      const r = await fetch(l.url, { cache: "no-store" });
      if (r.status === 404) { if (asked) say("Rien n'a encore été publié depuis le PC."); return; }
      if (!r.ok) throw new Error();
      bytes = new Uint8Array(await r.arrayBuffer());
    } catch { if (asked) say("Pas de connexion : réessaie plus tard."); return; }
    const next = await L.receive(state, await L.decrypt(l.key, bytes), catalog, new Date());
    const changed = JSON.stringify(next.weeks) !== JSON.stringify(state.weeks);
    state = next;
    save(); render();
    if (changed) say("Menu mis à jour."); else if (asked) say("Déjà à jour.");
  } catch (e) {
    if (asked || !e.message.includes("passées")) say(e.message);
  } finally { syncing = false; }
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
          try { localStorage.setItem(LINK, JSON.stringify(pairing)); }
          catch { return say("Impossible d'enregistrer la liaison sur ce téléphone."); }
          render(); say("Téléphone lié au PC.");
          return sync(true);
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
  const get = async f => { const r = await fetch(f); if (!r.ok) throw new Error(f); return r.json(); };
  [catalog, baseTable] = await Promise.all([get("./data/catalog.json"), get("./data/ingredients.json")]);
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch { /* stockage indisponible */ }
  const loaded = L.load(raw);
  if (loaded.corrupt) {
    try { localStorage.setItem(KEY + ".bak", raw); } catch { /* rien de plus à faire */ }
    say("Les données de l'app étaient illisibles, elle repart de zéro. Reçois ta semaine depuis le PC.");
  }
  state = L.roll(loaded.state, new Date());
  save();
  render();
  document.querySelectorAll("#tabs button").forEach(b => b.onclick = () => { tab = b.dataset.tab; say(""); render(); scrollTo(0, 0); });
  $("#scan").onclick = scan;
  $("#refresh").onclick = () => sync(true);
  $("#scan-cancel").onclick = stopCamera;
  $("#scanner").onclose = stopCamera;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopCamera();
    else { state = L.roll(state, new Date()); save(); render(); sync(); }
  });
  navigator.storage?.persist?.();
  sync();
}

start().catch(() => say("L'app n'a pas pu se charger. Ouvre-la une première fois avec du réseau."));
if ("serviceWorker" in navigator) {
  // Une mise à jour du cache doit prendre effet tout de suite, sauf à la toute première installation.
  const controlled = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (controlled) location.reload(); });
  navigator.serviceWorker.register("./sw.js");
}
