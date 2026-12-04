/*
 * AllAIs — lectura para cualquier dispositivo
 * ==========================================
 * Guarda y aplica el tamaño de lectura que elige la persona (compacto, normal
 * o grande). El tamaño base ya se adapta solo al ancho de la pantalla con
 * clamp(); esto es el ajuste fino, para quien lee en un teléfono pequeño o a
 * un brazo de distancia en una laptop.
 *
 * La preferencia vive en localStorage y se aplica en <html data-read="...">.
 * Módulo autónomo: si falla, la app conserva el tamaño normal.
 */
(function () {
  "use strict";

  const KEY = "allais_read";
  const STEPS = ["s", "m", "l"];
  const LABEL = { s: "Compacto", m: "Normal", l: "Grande" };

  function current() {
    try {
      const saved = localStorage.getItem(KEY);
      return STEPS.includes(saved) ? saved : "m";
    } catch (_e) {
      return "m";
    }
  }

  function apply(step, save) {
    document.documentElement.dataset.read = step;
    document.querySelectorAll(".read-step").forEach((b) => {
      const on = b.dataset.read === step;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
    if (!save) return;
    try { localStorage.setItem(KEY, step); } catch (_e) { /* sin almacenamiento */ }
  }

  function setup() {
    const group = document.getElementById("readSwitch");
    if (!group) return;
    group.addEventListener("click", (event) => {
      const button = event.target.closest(".read-step");
      if (button) apply(button.dataset.read, true);
    });
    // Flechas: el grupo se recorre con el teclado, como un radio group.
    group.addEventListener("keydown", (event) => {
      const i = STEPS.indexOf(document.documentElement.dataset.read || "m");
      let next = -1;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") next = Math.min(STEPS.length - 1, i + 1);
      if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = Math.max(0, i - 1);
      if (next < 0) return;
      event.preventDefault();
      apply(STEPS[next], true);
      const el = group.querySelector('.read-step[data-read="' + STEPS[next] + '"]');
      if (el) el.focus();
    });
    apply(current(), false);
  }

  window.AllAIsRead = { get: current, set: (s) => apply(STEPS.includes(s) ? s : "m", true), LABEL };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup, { once: true });
  else setup();
})();
