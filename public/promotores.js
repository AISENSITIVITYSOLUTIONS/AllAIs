// Generador de enlaces para promotores: todo ocurre en el navegador, no se envía nada.
(function () {
  "use strict";
  var input = document.getElementById("alias");
  var out = document.getElementById("link");
  var copy = document.getElementById("copy");
  var wa = document.getElementById("wa");
  var msg = document.getElementById("msg");
  function slug(v) {
    return v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  }
  function build() {
    var id = slug(input.value);
    var ready = id.length >= 3;
    copy.disabled = !ready;
    wa.hidden = !ready;
    msg.textContent = "";
    if (!ready) { out.textContent = "Escribe al menos 3 letras para ver tu enlace."; return; }
    var url = "https://allais.nni.ai/comparar-ia.html?utm_source=promotor&utm_medium=referido&utm_campaign=" + id;
    out.textContent = url;
    wa.href = "https://wa.me/?text=" + encodeURIComponent("Haz una pregunta y compara lo que responden GPT, Claude, Gemini y DeepSeek en la misma pantalla. Se prueba gratis con tu cuenta de Google: " + url);
  }
  input.addEventListener("input", build);
  copy.addEventListener("click", function () {
    navigator.clipboard.writeText(out.textContent).then(function () { msg.textContent = "Enlace copiado."; },
      function () { msg.textContent = "No se pudo copiar. Selecciona el enlace y cópialo a mano."; });
    if (typeof window.gtag === "function") window.gtag("event", "promoter_link_copied");
  });
  build();
})();
