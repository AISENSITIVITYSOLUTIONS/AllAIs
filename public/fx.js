/*
 * AllAIs — efectos de interfaz
 * ============================
 * 1) Entrada: lluvia de caracteres que se resuelve en el logo de AllAIs.
 *    Una vez por sesión; se omite con «reducir movimiento» y en los regresos
 *    de pago o de inicio de sesión. Un toque la salta.
 * 2) Decodificación: el texto que llega por streaming se revela con una cola
 *    de caracteres en movimiento (window.AllAIsFX.decode / stopDecode).
 * 3) Composer móvil: una línea en reposo, se abre al escribir y vuelve a una
 *    línea al enviar o al tocar fuera.
 *
 * Módulo autónomo: si falla, la app sigue funcionando sin efectos.
 */
(function () {
  "use strict";

  const GLYPHS = "01ALLAIS01アイウエオカキクケコサシスセソ<>/{}=+*";
  const reduced = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const glyph = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
  const noise = (n) => { let s = ""; for (let i = 0; i < n; i++) s += glyph(); return s; };

  // --------------------------------------------------------------------------
  //  1. Entrada
  // --------------------------------------------------------------------------
  function runIntro() {
    const root = document.documentElement;
    if (!root.classList.contains("fx-intro")) return;
    const finish = () => root.classList.remove("fx-intro");
    if (reduced()) { finish(); return; }

    const layer = document.createElement("div");
    layer.className = "fx-intro-layer";
    layer.setAttribute("aria-hidden", "true");
    const canvas = document.createElement("canvas");
    const logo = new Image();
    logo.className = "fx-intro-logo";
    logo.alt = "";
    logo.decoding = "async";
    logo.src = "/assets/allais-logo-lockup.png";
    layer.append(canvas, logo);
    document.body.append(layer);

    const ctx = canvas.getContext("2d");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const STEP = 18;
    let w = 0, h = 0, cols = [];
    const size = () => {
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#08070f"; ctx.fillRect(0, 0, w, h);
      const n = Math.ceil(w / STEP);
      cols = Array.from({ length: n }, () => ({ y: -Math.random() * 40, v: 0.7 + Math.random() * 1.1 }));
    };
    size();
    window.addEventListener("resize", size);

    let raf = 0, last = 0, done = false;
    const draw = (now) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 45) return;
      last = now;
      ctx.globalAlpha = 0.14; ctx.fillStyle = "#08070f"; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1;
      ctx.font = "16px ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i], x = i * STEP + 3, y = c.y * STEP;
        ctx.fillStyle = "#2ee6d6"; ctx.fillText(glyph(), x, y);
        ctx.fillStyle = "#8b7cff"; ctx.fillText(glyph(), x, y - STEP);
        c.y += c.v;
        if (y > h + 40 && Math.random() > 0.9) c.y = -Math.random() * 10;
      }
    };
    raf = requestAnimationFrame(draw);

    const timers = [];
    const leave = () => {
      if (done) return;
      done = true;
      timers.forEach(clearTimeout);
      layer.classList.add("is-leaving");
      finish();
      window.removeEventListener("resize", size);
      setTimeout(() => { cancelAnimationFrame(raf); layer.remove(); }, 520);
    };
    const showLogo = () => layer.classList.add("is-logo");
    timers.push(setTimeout(() => { if (logo.complete) showLogo(); else logo.addEventListener("load", showLogo, { once: true }); }, 1300));
    timers.push(setTimeout(leave, 3400));
    layer.addEventListener("pointerdown", leave);
    window.addEventListener("keydown", leave, { once: true });
  }

  // --------------------------------------------------------------------------
  //  2. Decodificación del texto en streaming
  // --------------------------------------------------------------------------
  const decoders = new WeakMap();

  function paint(el, st, grew) {
    const shown = st.target.slice(0, st.shown);
    if (st.render) el.innerHTML = st.render(shown); else el.textContent = shown;
    const tail = document.createElement("span");
    tail.className = "fx-noise";
    tail.setAttribute("aria-hidden", "true");
    tail.textContent = noise(Math.max(4, Math.min(14, st.target.length - st.shown + 4)));
    el.append(tail);
    if (grew && st.onTick) st.onTick();
  }

  function stopDecode(el) {
    const st = el && decoders.get(el);
    if (!st) return;
    clearInterval(st.timer);
    decoders.delete(el);
  }

  // decode(el, textoCompletoHastaAhora, { render, alive, onTick })
  //   render: convierte texto a HTML seguro (si falta se usa textContent).
  //   alive:  devuelve false cuando la respuesta ya se cerró; detiene el efecto.
  function decode(el, text, opts) {
    if (!el) return;
    const o = opts || {};
    if (reduced()) {
      if (o.render) el.innerHTML = o.render(text); else el.textContent = text;
      if (o.onTick) o.onTick();
      return;
    }
    let st = decoders.get(el);
    if (!st) {
      st = { target: "", shown: 0, render: o.render, alive: o.alive, onTick: o.onTick, timer: 0 };
      decoders.set(el, st);
      st.timer = setInterval(() => {
        if (!el.isConnected || (st.alive && !st.alive())) { stopDecode(el); return; }
        const left = st.target.length - st.shown;
        if (left > 0) st.shown += Math.max(2, Math.ceil(left / 5));
        paint(el, st, left > 0);
      }, 45);
    }
    st.target = text;
    if (st.shown > text.length) st.shown = text.length;
  }

  // --------------------------------------------------------------------------
  //  3. Composer móvil
  // --------------------------------------------------------------------------
  function setupComposer() {
    const form = document.getElementById("promptForm");
    const input = document.getElementById("promptInput");
    if (!form || !input) return;
    const summary = document.getElementById("composerSummary");
    const resize = () => { try { window.AllAIsApp && window.AllAIsApp.resizePrompt && window.AllAIsApp.resizePrompt(); } catch (_e) { /* */ } };

    const open = () => {
      if (form.classList.contains("is-open")) return;
      form.classList.add("is-open");
      resize();
    };
    const close = () => {
      if (!form.classList.contains("is-open")) return;
      form.classList.remove("is-open");
      input.scrollTop = 0;
    };

    form.addEventListener("focusin", open);
    document.addEventListener("pointerdown", (event) => {
      if (form.contains(event.target)) return;
      close();
    }, true);
    // En captura sobre el documento: compare.js detiene el evento en el formulario.
    document.addEventListener("submit", (event) => {
      if (event.target !== form || !input.value.trim()) return;
      close();
      if (window.matchMedia("(max-width: 640px)").matches) input.blur();
    }, true);
    if (summary) {
      summary.addEventListener("click", () => { open(); input.focus({ preventScroll: true }); });
    }
    if (document.activeElement === input) open();
    if ("MutationObserver" in window) {
      new MutationObserver(syncPlaceholder).observe(input, { attributes: true, attributeFilter: ["placeholder"] });
      new MutationObserver(syncPlaceholder).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    }
  }

  // La app deja vacío el texto de ayuda; en teléfono la píldora lo necesita.
  const HINTS = {
    es: ["Pregunta lo que quieras", "Pregunta a varias IA"],
    en: ["Ask anything", "Ask several AIs"],
    fr: ["Posez votre question", "Demandez à plusieurs IA"]
  };
  function syncPlaceholder() {
    const input = document.getElementById("promptInput");
    if (!input || !window.matchMedia("(max-width: 640px)").matches) return;
    const all = [].concat(HINTS.es, HINTS.en, HINTS.fr);
    if (input.placeholder && !all.includes(input.placeholder)) return;
    const lang = (document.documentElement.lang || "es").slice(0, 2).toLowerCase();
    const pair = HINTS[lang] || HINTS.es;
    const next = pair[document.body.classList.contains("compare-mode") ? 1 : 0];
    if (input.placeholder !== next) input.placeholder = next;
  }

  // Resumen «N IA» de la píldora en reposo (lo actualiza compare.js).
  function syncSummary() {
    syncPlaceholder();
    const summary = document.getElementById("composerSummary");
    if (!summary) return;
    const on = document.body.classList.contains("compare-mode");
    const chips = on ? Array.from(document.querySelectorAll("#compareChips .compare-chip.is-on")) : [];
    if (!chips.length) { summary.hidden = true; return; }
    const dots = chips.map((chip) => {
      const dot = chip.querySelector(".compare-chip-dot");
      return `<i style="background:${dot ? dot.style.background : "#8b7cff"}"></i>`;
    }).join("");
    summary.innerHTML = `<span class="composer-summary-dots" aria-hidden="true">${dots}</span><span>${chips.length} IA</span>`;
    summary.setAttribute("aria-label", `${chips.length} IA`);
    summary.hidden = false;
  }

  // Tema desde el panel lateral (en teléfono el botón de la barra superior se oculta).
  function setupPrefs() {
    const side = document.getElementById("themeToggleSidebar");
    const main = document.getElementById("themeToggle");
    if (side && main) side.addEventListener("click", () => main.click());
  }

  window.AllAIsFX = { decode, stopDecode, syncSummary };

  const boot = () => { runIntro(); setupComposer(); setupPrefs(); syncSummary(); };
  try { boot(); } catch (_e) { document.documentElement.classList.remove("fx-intro"); }
})();
