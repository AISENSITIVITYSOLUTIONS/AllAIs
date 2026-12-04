/*
 * AllAIs — efectos de interfaz
 * ============================
 * 1) Entrada: lluvia de caracteres que arma el logo de AllAIs, con destello,
 *    barrido de luz y chispas.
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
  // Secuencia (segundos): lluvia en dos profundidades -> el logo se arma con
  // caracteres de arriba abajo -> destello y onda -> logo real con barrido de
  // luz, chispas y flotación -> salida con acercamiento.
  function runIntro() {
    const root = document.documentElement;
    if (!root.classList.contains("fx-intro")) return;
    const finish = () => root.classList.remove("fx-intro");
    if (reduced()) { finish(); return; }

    const BG = "#08070f";
    const layer = document.createElement("div");
    layer.className = "fx-intro-layer";
    layer.setAttribute("aria-hidden", "true");
    const rainCv = document.createElement("canvas");
    rainCv.className = "fx-intro-rain";
    const halo = document.createElement("div");
    halo.className = "fx-intro-halo";
    const logo = new Image();
    logo.className = "fx-intro-logo";
    logo.alt = "";
    logo.decoding = "async";
    logo.src = "/assets/allais-logo-lockup.png";
    const fxCv = document.createElement("canvas");
    fxCv.className = "fx-intro-fx";
    layer.append(rainCv, halo, logo, fxCv);
    document.body.append(layer);

    const rain = rainCv.getContext("2d");
    const fx = fxCv.getContext("2d");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
    const NEAR = 16, FAR = 11, CELL = 7;
    let w = 0, h = 0, near = [], far = [];
    // Geometría del logo en pantalla (coincide con el <img> centrado por CSS).
    let lw = 0, lh = 0, lx = 0, ly = 0;
    let cells = [], cutout = null, sheen = null, ready = false, failed = false;

    const column = (step, min, max) => ({ y: -Math.random() * h * 0.9, v: min + Math.random() * (max - min), row: -1, step });
    const size = () => {
      w = window.innerWidth; h = window.innerHeight;
      for (const cv of [rainCv, fxCv]) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      rain.setTransform(dpr, 0, 0, dpr, 0, 0);
      fx.setTransform(dpr, 0, 0, dpr, 0, 0);
      rain.fillStyle = BG; rain.fillRect(0, 0, w, h);
      near = Array.from({ length: Math.ceil(w / NEAR) }, () => column(NEAR, 420, 820));
      far = Array.from({ length: Math.ceil(w / FAR) }, () => column(FAR, 150, 330));
      lw = Math.min(w * 0.88, 620); lh = lw / 2; lx = (w - lw) / 2; ly = (h - lh) / 2;
      if (ready) sample();
    };

    // Lee el logo: mosaico de celdas con su color y silueta para el barrido de luz.
    function sample() {
      const cols = Math.max(8, Math.round(lw / CELL)), rows = Math.max(4, Math.round(lh / CELL));
      const tiny = document.createElement("canvas");
      tiny.width = cols; tiny.height = rows;
      const tc = tiny.getContext("2d", { willReadFrequently: true });
      tc.drawImage(logo, 0, 0, cols, rows);
      const px = tc.getImageData(0, 0, cols, rows).data;
      cells = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = (r * cols + c) * 4, R = px[i], G = px[i + 1], B = px[i + 2];
          const lum = Math.max(R, G, B);
          if (lum < 70) continue;
          const k = Math.min(1.9, 255 / lum);
          cells.push({
            x: lx + (c + 0.5) * (lw / cols), y: ly + (r + 0.5) * (lh / rows),
            color: `rgb(${Math.min(255, R * k) | 0},${Math.min(255, G * k) | 0},${Math.min(255, B * k) | 0})`,
            at: (r / rows) * 0.72 + Math.random() * 0.26, g: glyph()
          });
        }
      }
      const cw = Math.round(lw), ch = Math.round(lh);
      cutout = document.createElement("canvas");
      cutout.width = cw; cutout.height = ch;
      const cc = cutout.getContext("2d", { willReadFrequently: true });
      cc.drawImage(logo, 0, 0, cw, ch);
      const img = cc.getImageData(0, 0, cw, ch), d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = Math.max(d[i], d[i + 1], d[i + 2]);
        const a = Math.max(0, Math.min(1, (lum - 60) / 110));
        d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = a * a * 255;
      }
      cc.putImageData(img, 0, 0);
      sheen = document.createElement("canvas");
      sheen.width = cw; sheen.height = ch;
    }
    logo.addEventListener("load", () => { try { ready = true; sample(); } catch (_e) { failed = true; } }, { once: true });
    logo.addEventListener("error", () => { failed = true; }, { once: true });
    size();
    if (logo.complete && logo.naturalWidth && !ready) { try { ready = true; sample(); } catch (_e) { failed = true; } }
    window.addEventListener("resize", size);

    const sparks = [];
    const ease = (x) => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);

    function drawRain(list, dt, font, headColor, tailColor, boost) {
      rain.font = font;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        c.y += c.v * dt * boost;
        const row = Math.floor(c.y / c.step);
        if (row !== c.row) {
          const x = i * c.step + 1;
          if (c.row >= 0) {
            rain.fillStyle = BG; rain.fillRect(x - 1, (c.row - 1) * c.step + 3, c.step, c.step);
            rain.fillStyle = tailColor; rain.fillText(glyph(), x, c.row * c.step);
          }
          rain.fillStyle = headColor; rain.fillText(glyph(), x, row * c.step);
          c.row = row;
        }
        if (c.y > h + 60) { c.y = -Math.random() * h * 0.5; c.row = -1; }
      }
    }

    let raf = 0, start = 0, prev = 0, t1 = -1, done = false, stage = 0;
    const leave = () => {
      if (done) return;
      done = true;
      layer.classList.add("is-leaving");
      finish();
      window.removeEventListener("resize", size);
      window.removeEventListener("keydown", leave);
      setTimeout(() => { cancelAnimationFrame(raf); layer.remove(); }, 650);
    };

    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      if (!start) { start = prev = now; }
      const t = (now - start) / 1000, dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      if (t1 < 0 && t >= 0.85 && ready) t1 = t;
      if (t1 < 0 && (failed ? t > 2.6 : t > 5)) { leave(); return; }
      const u = t1 < 0 ? -1 : t - t1;            // tiempo desde que empieza a armarse el logo

      // Lluvia: estela por desvanecimiento; acelera justo antes del destello.
      rain.globalAlpha = 1 - Math.exp(-dt * 6);
      rain.fillStyle = BG; rain.fillRect(0, 0, w, h);
      rain.globalAlpha = 0.5;
      const boost = u > 0.75 && u < 1.25 ? 2.6 : 1;
      drawRain(far, dt, `${FAR}px ${MONO}`, "#8b7cff", "#4a3fb0", boost);
      rain.globalAlpha = 1;
      drawRain(near, dt, `600 ${NEAR}px ${MONO}`, "#d9fffb", "#8b7cff", boost);

      fx.clearRect(0, 0, w, h);
      if (u < 0) return;

      // 1) El logo se arma con caracteres, de arriba abajo.
      const mosaic = u < 1.05 ? 1 : Math.max(0, 1 - (u - 1.05) / 0.45);
      if (mosaic > 0) {
        fx.font = `700 ${CELL + 2}px ${MONO}`;
        fx.textAlign = "center"; fx.textBaseline = "middle";
        for (let i = 0; i < cells.length; i++) {
          const c = cells[i], age = u - c.at;
          if (age < 0) continue;
          if (Math.random() < 0.12) c.g = glyph();
          fx.globalAlpha = mosaic * Math.min(1, age / 0.12);
          fx.fillStyle = age < 0.09 ? "#ffffff" : c.color;
          fx.fillText(c.g, c.x, c.y);
        }
        fx.textAlign = "start"; fx.textBaseline = "alphabetic";
        fx.globalAlpha = 1;
      }

      // 2) Destello y onda; entra el logo real.
      if (u >= 1.05 && stage < 1) { stage = 1; layer.classList.add("is-logo"); }
      if (u >= 1.05 && u < 1.9) {
        const k = (u - 1.05) / 0.85, cx = w / 2, cy = h / 2, R = Math.max(w, h) * 0.75;
        fx.globalCompositeOperation = "lighter";
        const bloom = Math.max(0, 1 - k * 2.2);
        if (bloom > 0) {
          const g = fx.createRadialGradient(cx, cy, 0, cx, cy, lw * 0.75);
          g.addColorStop(0, `rgba(190,180,255,${0.5 * bloom})`);
          g.addColorStop(0.5, `rgba(46,230,214,${0.14 * bloom})`);
          g.addColorStop(1, "rgba(0,0,0,0)");
          fx.fillStyle = g; fx.fillRect(0, 0, w, h);
        }
        fx.strokeStyle = `rgba(139,124,255,${0.7 * (1 - k)})`;
        fx.lineWidth = 2 + 10 * (1 - k);
        fx.beginPath(); fx.ellipse(cx, cy, ease(k) * R, ease(k) * R * 0.62, 0, 0, Math.PI * 2); fx.stroke();
        fx.strokeStyle = `rgba(46,230,214,${0.5 * (1 - k)})`;
        fx.lineWidth = 1.5;
        fx.beginPath(); fx.ellipse(cx, cy, ease(k * 0.8) * R, ease(k * 0.8) * R * 0.62, 0, 0, Math.PI * 2); fx.stroke();
        fx.globalCompositeOperation = "source-over";
      }

      // 3) Barrido de luz sobre la silueta (dos pasadas) y chispas que suben.
      if (u >= 1.2 && cutout) {
        const pass = u < 2.0 ? (u - 1.2) / 0.7 : (u - 2.15) / 0.8;
        if (pass > 0 && pass < 1) {
          const sc = sheen.getContext("2d"), cw = sheen.width, ch = sheen.height;
          const bx = -0.35 * cw + pass * 1.7 * cw, bw = cw * 0.22;
          sc.globalCompositeOperation = "source-over";
          sc.clearRect(0, 0, cw, ch);
          const g = sc.createLinearGradient(bx - bw, 0, bx + bw, ch * 0.5);
          g.addColorStop(0, "rgba(255,255,255,0)");
          g.addColorStop(0.5, "rgba(255,255,255,0.85)");
          g.addColorStop(1, "rgba(255,255,255,0)");
          sc.fillStyle = g; sc.fillRect(0, 0, cw, ch);
          sc.globalCompositeOperation = "destination-in";
          sc.drawImage(cutout, 0, 0);
          fx.globalCompositeOperation = "lighter";
          fx.drawImage(sheen, lx, ly + Math.sin(u * 2.1) * 3, lw, lh);
          fx.globalCompositeOperation = "source-over";
        }
      }
      if (u >= 1.05 && u < 2.5 && cells.length) {
        for (let n = 0; n < 3; n++) {
          const c = cells[(Math.random() * cells.length) | 0];
          sparks.push({ x: c.x, y: c.y, vx: (Math.random() - 0.5) * 34, vy: -(26 + Math.random() * 70), life: 0, max: 0.7 + Math.random() * 0.8, s: 1 + Math.random() * 1.6, c: Math.random() < 0.5 ? "#2ee6d6" : (Math.random() < 0.5 ? "#b9afff" : "#ffffff") });
        }
      }
      if (sparks.length) {
        fx.globalCompositeOperation = "lighter";
        for (let i = sparks.length - 1; i >= 0; i--) {
          const p = sparks[i];
          p.life += dt;
          if (p.life >= p.max) { sparks.splice(i, 1); continue; }
          p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= 18 * dt;
          fx.globalAlpha = 1 - p.life / p.max;
          fx.fillStyle = p.c;
          fx.fillRect(p.x, p.y, p.s, p.s);
        }
        fx.globalAlpha = 1;
        fx.globalCompositeOperation = "source-over";
      }

      // 4) Salida.
      if (u >= 3.0) leave();
    };
    raf = requestAnimationFrame(frame);

    layer.addEventListener("pointerdown", leave);
    window.addEventListener("keydown", leave);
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
