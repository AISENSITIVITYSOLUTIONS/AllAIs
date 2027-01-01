// Conserva el origen de la visita: copia los utm_* de la página de llegada a los
// enlaces internos, para que la app registre de qué canal o promotor vino la persona.
// El enlace que ya trae su propio utm_source no se toca. No guarda nada en el navegador.
(function () {
  "use strict";
  var KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content"];
  var here = new URLSearchParams(location.search);
  if (!here.get("utm_source")) return;
  function apply() {
    document.querySelectorAll("a[href]").forEach(function (a) {
      var url;
      try { url = new URL(a.getAttribute("href"), location.href); } catch (_e) { return; }
      if (url.origin !== location.origin || a.getAttribute("href").charAt(0) === "#") return;
      if (url.searchParams.get("utm_source") || a.hasAttribute("download")) return;
      KEYS.forEach(function (k) { if (here.get(k)) url.searchParams.set(k, here.get(k).slice(0, 80)); });
      a.href = url.pathname + url.search + url.hash;
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply);
  else apply();
})();
