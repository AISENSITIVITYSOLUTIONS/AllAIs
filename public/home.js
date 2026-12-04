// AllAIs · pantalla inicial: titular que pasa de «repetitivo» a «automático»
// y motor que muestra tareas manuales resueltas en segundos.
// Solo corre mientras la pantalla inicial está visible y la pestaña activa.
(() => {
  "use strict";

  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s) => document.querySelector(s);

  const TASKS = {
    es: {
      saved: "Tiempo devuelto a tu equipo",
      items: [
        ["Clasificar 312 correos de clientes", 200, 4],
        ["Conciliar 86 facturas CFDI", 310, 11],
        ["Resumir un contrato de 48 páginas", 160, 9],
        ["Traducir el catálogo al inglés", 360, 14],
        ["Responder 140 mensajes de WhatsApp", 270, 6],
        ["Preparar el reporte semanal de ventas", 110, 5],
        ["Redactar 20 propuestas comerciales", 435, 18],
        ["Extraer datos de 60 CV", 185, 8],
        ["Comparar 4 cotizaciones de proveedores", 130, 7],
        ["Minuta de una reunión de 90 min", 75, 3]
      ]
    },
    en: {
      saved: "Time given back to your team",
      items: [
        ["Sort 312 customer emails", 200, 4],
        ["Reconcile 86 invoices", 310, 11],
        ["Summarize a 48-page contract", 160, 9],
        ["Translate the product catalog", 360, 14],
        ["Answer 140 WhatsApp messages", 270, 6],
        ["Build the weekly sales report", 110, 5],
        ["Draft 20 sales proposals", 435, 18],
        ["Extract data from 60 résumés", 185, 8],
        ["Compare 4 supplier quotes", 130, 7],
        ["Minutes of a 90-min meeting", 75, 3]
      ]
    },
    fr: {
      saved: "Temps rendu à votre équipe",
      items: [
        ["Trier 312 courriels clients", 200, 4],
        ["Rapprocher 86 factures", 310, 11],
        ["Résumer un contrat de 48 pages", 160, 9],
        ["Traduire le catalogue", 360, 14],
        ["Répondre à 140 messages WhatsApp", 270, 6],
        ["Rapport hebdomadaire des ventes", 110, 5],
        ["Rédiger 20 propositions commerciales", 435, 18],
        ["Extraire les données de 60 CV", 185, 8],
        ["Comparer 4 devis fournisseurs", 130, 7],
        ["Compte rendu d'une réunion de 90 min", 75, 3]
      ]
    }
  };
  const MODELS = ["ChatGPT", "Claude", "Gemini", "DeepSeek"];

  const lang = () => {
    const l = (document.documentElement.lang || "es").slice(0, 2);
    return TASKS[l] ? l : "es";
  };
  const fmtLong = (m) => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
  const fmtManual = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`);
  const active = () => document.body.classList.contains("is-empty") && !document.hidden;

  /* ---------- titular ---------- */
  const GLYPHS = "01<>/#{}=*+";
  let morphTimers = [];

  function scramble(w, to, done) {
    const len = to.length;
    const total = 24;
    let f = 0;
    const tick = () => {
      f += 1;
      let out = "";
      for (let i = 0; i < len; i += 1) {
        const p = f / total;
        const edge = i / len;
        if (p > edge + 0.25) out += to[i];
        else out += `<span class="glyph">${GLYPHS[(Math.random() * GLYPHS.length) | 0]}</span>`;
      }
      w.innerHTML = out;
      if (f < total + 8) requestAnimationFrame(tick);
      else { w.textContent = to; if (done) done(); }
    };
    tick();
  }

  function heroCycle() {
    morphTimers.forEach(clearTimeout);
    morphTimers = [];
    const rep = $("#heroTitle .rep");
    const morph = $("#heroTitle .morph");
    const w = morph && morph.querySelector(".w");
    if (!rep || !w) return;
    const word = morph.dataset.word || w.textContent;
    if (reduce) { rep.classList.add("is-struck"); w.textContent = word; return; }
    if (active()) {
      rep.classList.remove("is-struck");
      morphTimers.push(setTimeout(() => rep.classList.add("is-struck"), 900));
      morphTimers.push(setTimeout(() => scramble(w, word), 1400));
    }
    morphTimers.push(setTimeout(heroCycle, 9000));
  }

  /* ---------- motor ---------- */
  let k = 0;
  let saved = 0;
  let shownSaved = 0;
  let engineTimer = null;

  function fill(chip, item, done) {
    chip.querySelector(".ae-t").textContent = item[0];
    chip.querySelector(".ae-m").textContent = done ? `${item[2]} s` : fmtManual(item[1]);
  }

  function animateSaved(el) {
    const from = shownSaved;
    const to = saved;
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / 800);
      shownSaved = Math.round(from + (to - from) * p);
      el.textContent = fmtLong(shownSaved);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function engineStep() {
    const engine = $("#autoEngine");
    if (!engine || !active()) return;
    const chipIn = engine.querySelector(".ae-in");
    const chipOut = engine.querySelector(".ae-out");
    const hub = engine.querySelector(".ae-hub");
    const model = engine.querySelector(".ae-model");
    const savedEl = $("#aeSaved");
    const items = TASKS[lang()].items;
    const current = items[k % items.length];

    chipIn.classList.add("is-leaving");
    setTimeout(() => {
      hub.classList.add("is-hit");
      model.textContent = MODELS[k % MODELS.length];
    }, 300);
    setTimeout(() => {
      hub.classList.remove("is-hit");
      fill(chipOut, current, true);
      chipOut.classList.add("is-entering");
      void chipOut.offsetWidth;
      chipOut.classList.remove("is-entering");
      saved += current[1];
      if (savedEl) animateSaved(savedEl);

      k += 1;
      chipIn.classList.remove("is-leaving");
      chipIn.classList.add("is-entering");
      fill(chipIn, items[k % items.length], false);
      void chipIn.offsetWidth;
      chipIn.classList.remove("is-entering");
    }, 950);
  }

  function engineInit() {
    const engine = $("#autoEngine");
    if (!engine) return;
    const L = TASKS[lang()];
    fill(engine.querySelector(".ae-in"), L.items[k % L.items.length], false);
    const prev = L.items[(k + L.items.length - 1) % L.items.length];
    fill(engine.querySelector(".ae-out"), prev, true);
    const label = $(".ae-saved-k");
    if (label) label.textContent = L.saved;
    if (!saved) { saved = prev[1]; shownSaved = saved; }
    const savedEl = $("#aeSaved");
    if (savedEl) savedEl.textContent = fmtLong(shownSaved);
  }

  function start() {
    engineInit();
    heroCycle();
    if (!reduce && !engineTimer) engineTimer = setInterval(engineStep, 2600);
  }

  // Se reinicia cuando app.js vuelve a escribir el titular (cambio de idioma).
  document.addEventListener("allais:hero", () => { engineInit(); heroCycle(); });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
