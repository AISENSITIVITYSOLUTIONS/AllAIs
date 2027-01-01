// Genera las páginas públicas de difusión en public/ y el sitemap.
//   node scripts/paginas.mjs
// Edita los textos aquí, no en los .html generados.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const SITE = "https://allais.nni.ai";
const UPDATED = "2027-01-01";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;

const UI = {
  es: { cta: "Probar gratis", links: [["/precios.html", "Precios"], ["/guia-comparar-ia.html", "Guía"]],
    foot: [["/comparar-ia.html", "Comparar IA"], ["/guia-comparar-ia.html", "Guía para comparar"], ["/ia-para-docentes.html", "IA para docentes"], ["/precios.html", "Precios"], ["/prensa.html", "Prensa"], ["/promotores.html", "Promotores"], ["/privacidad.html", "Aviso de privacidad"], ["/en/", "English"]],
    legal: "AllAIs usa modelos de OpenAI, Anthropic, Google y DeepSeek a través de sus servicios. No está afiliada a esas empresas ni cuenta con su patrocinio; sus nombres y marcas son de sus dueños." },
  en: { cta: "Try it free", links: [["/precios.html", "Pricing (Spanish)"]],
    foot: [["/en/", "Compare AI models"], ["/precios.html", "Pricing (Spanish)"], ["/prensa.html", "Press (Spanish)"], ["/privacidad.html", "Privacy (Spanish)"], ["/comparar-ia.html", "Español"]],
    legal: "AllAIs uses models from OpenAI, Anthropic, Google and DeepSeek through their services. It is not affiliated with or endorsed by those companies; their names and marks belong to their owners." }
};

const faqBlock = (title, items) => `<section><h2>${title}</h2>${items.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}</section>`;
const faqLd = (items) => ({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: items.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a.replace(/<[^>]+>/g, "") } })) });
const close = (title, text, cta) => `<section class="close"><h2>${title}</h2><p>${text}</p><p><a class="btn" href="/" data-cta="close">${cta}</a></p></section>`;
const demo = (ask, cols, note) => `<figure class="demo"><p class="ask">${ask}</p><div class="cols">${cols.map(([n, t]) => `<div><b>${n}</b><p>${t}</p></div>`).join("")}</div><figcaption>${note}</figcaption></figure>`;

const faqEs = [
  ["¿Cuánto cuesta probarla?", "Nada. Entras con tu cuenta de Google y tienes 12 consultas de cortesía (hasta 10 al día), sin registrar tarjeta. Cada modelo que responde cuenta como una consulta, así que una comparación de cuatro modelos usa cuatro."],
  ["¿Es lo mismo que tener una cuenta de ChatGPT?", "No. AllAIs usa modelos GPT de OpenAI, la empresa que hace ChatGPT, junto con Claude, Gemini y DeepSeek. No da acceso a tu cuenta de ChatGPT ni a sus funciones propias."],
  ["¿Cuántos modelos puedo comparar a la vez?", "De dos a cuatro por pregunta. Después puedes pedir una síntesis que reúna las respuestas en una sola."],
  ["¿Cómo se paga?", 'En pesos mexicanos, con Mercado Pago o PayPal. Los planes y precios vigentes están en la <a href="/precios.html">página de precios</a>.'],
  ["¿Necesito instalar algo?", "No. Funciona en el navegador del celular y de la computadora, y puedes agregarla a la pantalla de inicio."]
];
const faqEn = [
  ["How much does it cost to try?", "Nothing. Sign in with your Google account and you get 12 free queries (up to 10 a day), no card needed. Each model that answers counts as one query, so comparing four models uses four."],
  ["Is this the same as a ChatGPT account?", "No. AllAIs uses GPT models from OpenAI, the company behind ChatGPT, together with Claude, Gemini and DeepSeek. It does not give access to your ChatGPT account or its own features."],
  ["How many models can I compare at once?", "Two to four per question. You can then ask for one summary that brings the answers together."],
  ["How do I pay?", "Plans are charged in Mexican pesos through Mercado Pago or PayPal. Current prices are on the pricing page."],
  ["Which languages does the app support?", "The interface is available in Spanish, English and French."]
];

const PAGES = [
  { path: "/comparar-ia.html", file: "comparar-ia.html", lang: "es", alt: { es: "/comparar-ia.html", en: "/en/" }, priority: "0.9",
    title: "Comparar GPT, Claude, Gemini y DeepSeek en una pantalla | AllAIs by NNI",
    desc: "Haz una pregunta y compara lado a lado lo que responden GPT, Claude, Gemini y DeepSeek. Pruébalo gratis con tu cuenta de Google, sin tarjeta.",
    ld: [faqLd(faqEs)],
    body: `<h1>Una pregunta, cuatro IA, una mejor decisión</h1>
<p class="lead">AllAIs manda tu pregunta a GPT, Claude, Gemini y DeepSeek al mismo tiempo y te muestra las respuestas juntas, para que elijas con criterio.</p>
<div class="row"><a class="btn" href="/" data-cta="hero">Probar gratis</a><span class="small">12 consultas de cortesía, sin tarjeta</span></div>
${demo("Mi contrato de renta vence en marzo. ¿Qué reviso antes de renovarlo?", [["GPT", "Ordena la revisión en una lista: monto, aumento, depósito y plazo."], ["Claude", "Pide leer la cláusula de renovación y explica qué significa."], ["Gemini", "Sugiere comparar la renta con otras de la misma zona."], ["DeepSeek", "Calcula cuánto cambia el gasto anual con cada aumento."]], "Ejemplo ilustrativo. Las respuestas reales cambian con cada pregunta y cada modelo.")}
<section><h2>Cuándo conviene comparar</h2>
<p>Una sola IA puede sonar segura y estar equivocada. Ver varias respuestas juntas deja a la vista dónde coinciden, dónde se contradicen y qué falta verificar.</p>
<div class="scroll"><table><thead><tr><th>Lo que necesitas</th><th>Qué mirar en la comparación</th></tr></thead><tbody>
<tr><td>Redactar un correo o un texto</td><td>El tono que más se parece al tuyo</td></tr>
<tr><td>Entender un tema nuevo</td><td>Las ideas en que todas coinciden y las que solo menciona una</td></tr>
<tr><td>Revisar un cálculo</td><td>Si llegan al mismo resultado por caminos distintos</td></tr>
<tr><td>Tomar una decisión</td><td>Los riesgos que una ve y las demás pasan por alto</td></tr></tbody></table></div>
<p>La <a href="/guia-comparar-ia.html">guía para comparar respuestas de IA</a> trae un método corto y preguntas listas para copiar.</p></section>
<section><h2>Cómo funciona</h2><ol><li>Entras con tu cuenta de Google.</li><li>Eliges «Usa varios modelos al mismo tiempo» y marcas de dos a cuatro.</li><li>Escribes la pregunta y lees las respuestas juntas.</li><li>Si quieres, pulsas «Consolidar respuestas» para obtener una síntesis.</li></ol></section>
${faqBlock("Preguntas frecuentes", faqEs)}
${close("Haz la prueba con una pregunta tuya", "Usa una cuya respuesta ya conozcas: es la forma más rápida de ver qué modelo te sirve más.", "Probar gratis")}` },

  { path: "/en/", file: "en/index.html", lang: "en", alt: { es: "/comparar-ia.html", en: "/en/" }, priority: "0.8",
    title: "Compare GPT, Claude, Gemini and DeepSeek side by side | AllAIs by NNI",
    desc: "Ask once and read the answers from GPT, Claude, Gemini and DeepSeek side by side. Free to try with your Google account, no card needed.",
    ld: [faqLd(faqEn)],
    body: `<h1>One question, four AIs, a better decision</h1>
<p class="lead">AllAIs sends your question to GPT, Claude, Gemini and DeepSeek at the same time and shows the answers together, so you can judge for yourself.</p>
<div class="row"><a class="btn" href="/" data-cta="hero">Try it free</a><span class="small">12 free queries, no card needed</span></div>
${demo("My lease ends in March. What should I check before renewing?", [["GPT", "Turns the review into a checklist: rent, increase, deposit, term."], ["Claude", "Asks to read the renewal clause and explains what it means."], ["Gemini", "Suggests comparing the rent with others in the area."], ["DeepSeek", "Works out the yearly cost of each possible increase."]], "Illustrative example. Real answers change with every question and model.")}
<section><h2>Why compare</h2><p>A single AI can sound confident and still be wrong. Reading several answers together shows where they agree, where they contradict each other and what you still need to check.</p></section>
<section><h2>How it works</h2><ol><li>Sign in with your Google account.</li><li>Choose several models and pick two to four.</li><li>Ask your question and read the answers together.</li><li>Ask for a synthesis if you want a single text.</li></ol>
<p>AllAIs is made in Mexico City by NNI – Neural Network Initiative. The app is available in Spanish, English and French.</p></section>
${faqBlock("Questions", faqEn)}
${close("Try it with a question of your own", "Pick one you already know the answer to. It is the fastest way to see which model works best for you.", "Try it free")}` },

  { path: "/guia-comparar-ia.html", file: "guia-comparar-ia.html", lang: "es", priority: "0.7", article: true,
    title: "Cómo comparar respuestas de IA: método y 5 preguntas listas | AllAIs by NNI",
    desc: "Un método de cuatro pasos para saber qué respuesta de IA conviene usar, con cinco preguntas listas para copiar y probar en GPT, Claude, Gemini y DeepSeek.",
    body: `<h1>Cómo comparar respuestas de IA</h1>
<p class="lead">Un método de cuatro pasos que puedes usar en cualquier herramienta, y cinco preguntas para probarlo hoy.</p>
<h2>El método</h2>
<h3>1. Haz la misma pregunta, palabra por palabra</h3><p>Si cambias la redacción, ya no comparas modelos: comparas preguntas. Incluye el contexto, el formato que quieres y para quién es.</p>
<h3>2. Busca primero las coincidencias</h3><p>Si varias respuestas coinciden, tienes un buen punto de partida, no una prueba. Los modelos pueden repetir el mismo error.</p>
<h3>3. Ve directo a las diferencias</h3><p>Una cifra distinta, una ley que solo cita una, un paso que otra omite: ahí está lo que debes verificar en la fuente original.</p>
<h3>4. Elige por uso, no por costumbre</h3><p>Anota qué modelo te ahorró más correcciones en cada tipo de tarea. En una semana tendrás tu propia tabla.</p>
<h2>Cinco preguntas para copiar</h2>
<h3>Para decidir</h3><p class="prompt">Tengo que elegir entre [opción A] y [opción B]. Mi prioridad es [prioridad]. Dame el mejor argumento a favor de cada una, el riesgo que suelo pasar por alto y qué dato cambiaría tu recomendación.</p>
<h3>Para entender</h3><p class="prompt">Explícame [tema] en 150 palabras para alguien que nunca lo ha estudiado. Después dime qué parte de tu explicación es una simplificación.</p>
<h3>Para escribir</h3><p class="prompt">Reescribe este correo para que sea más breve y amable sin perder ninguna petición. Al final, enumera lo que quitaste: [pega el correo]</p>
<h3>Para revisar números</h3><p class="prompt">Revisa este cálculo paso a paso. Señala el primer error que encuentres y no corrijas nada más hasta explicarlo: [pega el cálculo]</p>
<h3>Para verificar</h3><p class="prompt">Enumera las afirmaciones de este texto que se pueden comprobar. Para cada una, dime en qué tipo de fuente la buscarías: [pega el texto]</p>
<h2>Lo que ninguna comparación resuelve</h2><p>En temas de salud, leyes o dinero, las respuestas sirven para preparar mejores preguntas para un profesional. No sustituyen su opinión. Tampoco pegues datos personales de otras personas.</p>
${close("Compáralas en la misma pantalla", "AllAIs envía tu pregunta a los modelos que elijas y te deja leer las respuestas juntas.", "Probar gratis")}` },

  { path: "/ia-para-docentes.html", file: "ia-para-docentes.html", lang: "es", priority: "0.7", article: true,
    title: "IA para docentes: 4 actividades para comparar respuestas en clase | AllAIs by NNI",
    desc: "Cuatro actividades de clase para enseñar pensamiento crítico comparando respuestas de GPT, Claude, Gemini y DeepSeek. Con preguntas listas para copiar.",
    body: `<h1>IA en clase: que comparen antes de creer</h1>
<p class="lead">Cuatro actividades para que el grupo discuta respuestas de IA en lugar de copiarlas. Tú haces la consulta y proyectas; nadie más necesita cuenta.</p>
<h2>1. ¿En qué no coinciden?</h2><p>Proyecta las respuestas de varios modelos a la misma pregunta. Por equipos, el grupo marca una coincidencia, una contradicción y un dato por verificar.</p>
<p class="prompt">¿Cuáles fueron las tres causas principales de [acontecimiento histórico]? Ordénalas por importancia y justifica el orden en una línea cada una.</p>
<h2>2. Cazar el error</h2><p>Cada equipo revisa una respuesta y la contrasta con el libro de texto o una fuente confiable. Gana el equipo que mejor documenta un error, o que demuestra que no lo hay.</p>
<p class="prompt">Explica [concepto de ciencias] para estudiantes de secundaria con un ejemplo de la vida diaria y un error común al explicarlo.</p>
<h2>3. El mismo texto, cuatro voces</h2><p>El grupo compara tono, vocabulario y estructura, y argumenta cuál texto funciona mejor para cada público.</p>
<p class="prompt">Escribe un aviso de 80 palabras para invitar a las familias a la feria de ciencias de la escuela.</p>
<h2>4. Mejorar la pregunta</h2><p>Empieza con una pregunta vaga y deja que el grupo la reescriba dos veces. Comparen cuánto cambian las respuestas y por qué.</p>
<p class="prompt">Háblame del agua.</p>
<h2>Antes de empezar</h2><ul><li>Revisa las reglas de tu escuela sobre el uso de IA.</li><li>No escribas nombres, calificaciones ni datos de tus estudiantes.</li><li>Haz la consulta antes de la clase y guarda las respuestas por si falla la conexión.</li><li>Cada modelo que responde usa una consulta: las tres primeras actividades con cuatro modelos ocupan las 12 de cortesía, que se usan en al menos dos días.</li></ul>
${close("Prepara la primera actividad", "Entra con tu cuenta de Google y compara las respuestas antes de llevarlas al grupo.", "Probar gratis")}` },

  { path: "/prensa.html", file: "prensa.html", lang: "es", priority: "0.5",
    title: "Prensa y recursos de marca | AllAIs by NNI",
    desc: "Datos, descripción, logotipos y contacto de AllAIs by NNI para periodistas, boletines, creadores y directorios.",
    body: `<h1>Prensa y recursos</h1>
<p class="lead">Lo necesario para escribir sobre AllAIs: datos, textos listos para usar, imágenes y contacto directo.</p>
<h2>Datos</h2><div class="scroll"><table><tbody>
<tr><th>Nombre</th><td>AllAIs by NNI</td></tr><tr><th>Qué es</th><td>Aplicación web para hacer una pregunta a varios modelos de IA y comparar sus respuestas</td></tr>
<tr><th>Modelos principales</th><td>GPT (OpenAI), Claude (Anthropic), Gemini (Google) y DeepSeek</td></tr><tr><th>Idiomas</th><td>Español, inglés y francés</td></tr>
<tr><th>Prueba gratuita</th><td>12 consultas con cuenta de Google, sin tarjeta</td></tr><tr><th>Precios</th><td><a href="/precios.html">Planes vigentes, en pesos mexicanos</a></td></tr>
<tr><th>Empresa</th><td>AI Sensitivity Solutions, S.A.S. de C.V. (NNI – Neural Network Initiative), Ciudad de México</td></tr><tr><th>Contacto</th><td>Felipe de Alba, <a href="mailto:fdealbam@nni.ai?subject=Prensa%20AllAIs">fdealbam@nni.ai</a></td></tr></tbody></table></div>
<h2>Descripción corta</h2><p class="prompt">AllAIs by NNI es una aplicación web hecha en México que envía una misma pregunta a GPT, Claude, Gemini y DeepSeek y muestra las respuestas juntas para compararlas.</p>
<h2>Descripción larga</h2><p class="prompt">AllAIs by NNI reúne en una sola pantalla las respuestas de varios modelos de inteligencia artificial. La persona escribe una pregunta, elige de dos a cuatro modelos y lee las respuestas juntas; después puede pedir una síntesis. Así se ve en qué coinciden, en qué se contradicen y qué falta verificar. Está disponible en español, inglés y francés, se prueba gratis con una cuenta de Google y se paga en pesos mexicanos. La desarrolla NNI – Neural Network Initiative en la Ciudad de México.</p>
<h2>Imágenes</h2><ul class="assets">
<li><a href="/assets/allais-logo-icon-v2.png" download><img src="/assets/allais-logo-icon-v2.png" alt="Símbolo de AllAIs" />Símbolo (PNG)</a></li>
<li><a href="/assets/allais-wordmark-dark.svg" download><img src="/assets/allais-wordmark-dark.svg" alt="Nombre AllAIs" />Nombre (SVG)</a></li>
<li><a href="/assets/og-preview-v2.png" download><img src="/assets/og-preview-v2.png" alt="Imagen de presentación de AllAIs" />Imagen para compartir (1200 × 630)</a></li></ul>
<h2>Al mencionarnos</h2><p>Escribe «AllAIs», con A, A e I mayúsculas. Puedes decir que usa modelos de OpenAI, Anthropic, Google y DeepSeek; no que sea socia de esas empresas ni que cuente con su respaldo.</p>` },

  { path: "/promotores.html", file: "promotores.html", lang: "es", priority: "0.6", script: "/promotores.js?v=1",
    title: "Recomienda AllAIs con tu propio enlace | AllAIs by NNI",
    desc: "Crea tu enlace para recomendar AllAIs en tu boletín, grupo, clase o canal. Incluye textos listos para copiar.",
    body: `<h1>Recomienda AllAIs con tu propio enlace</h1>
<p class="lead">Para quien tiene un boletín, un grupo, una clase o un canal. Tu enlace nos dice cuántas personas llegaron gracias a ti.</p>
<section><h2>Crea tu enlace</h2>
<label for="alias">Tu nombre o el de tu canal</label><input type="text" id="alias" maxlength="60" autocomplete="off" placeholder="Por ejemplo: boletin-tec-puebla" />
<p class="small">Se ve en el enlace, así que no pongas tu correo ni tu teléfono.</p>
<output class="out" id="link" for="alias">Escribe al menos 3 letras para ver tu enlace.</output>
<div class="row"><button class="btn" id="copy" type="button" disabled>Copiar enlace</button><a class="btn alt" id="wa" target="_blank" rel="noopener" hidden>Compartir por WhatsApp</a><span id="msg" class="small" role="status"></span></div></section>
<section><h2>Textos para copiar</h2>
<h3>Boletín</h3><p class="prompt">AllAIs envía tu pregunta a GPT, Claude, Gemini y DeepSeek y te muestra las respuestas juntas. Sirve para ver en qué coinciden y qué conviene verificar. Está hecha en México y se prueba gratis con una cuenta de Google: [tu enlace]</p>
<h3>Grupo o comunidad</h3><p class="prompt">Les comparto una herramienta para comparar respuestas de varias IA en la misma pantalla. Son 12 consultas gratis, sin tarjeta. Si la prueban, cuéntenme con qué pregunta vieron más diferencia: [tu enlace]</p>
<h3>Video corto</h3><p class="prompt">Le hice la misma pregunta a cuatro inteligencias artificiales y no contestaron lo mismo. Mira en qué se contradicen.</p></section>
<section><h2>Reglas</h2><ul><li>Comparte solo donde el grupo lo permita y con personas que esperan tus mensajes. Nada de envíos masivos no solicitados.</li><li>No prometas resultados ni digas que AllAIs es de OpenAI, Anthropic, Google o DeepSeek.</li><li>Este enlace sirve para medir. Hoy no genera una comisión.</li></ul>
<p>¿Tienes una audiencia grande o quieres proponer una colaboración? Escribe a <a href="mailto:fdealbam@nni.ai?subject=Promotor%20de%20AllAIs">fdealbam@nni.ai</a>.</p></section>` }
];

function render(p) {
  const ui = UI[p.lang], url = SITE + p.path;
  const alts = p.alt ? Object.entries(p.alt).map(([l, h]) => `<link rel="alternate" hreflang="${l}" href="${SITE}${h}" />`).join("\n    ") + `\n    <link rel="alternate" hreflang="x-default" href="${SITE}${p.alt.es}" />` : "";
  const blocks = [...(p.ld || [])];
  if (p.article) blocks.push({ "@context": "https://schema.org", "@type": "Article", headline: p.title.split(" | ")[0], description: p.desc, inLanguage: "es-MX", datePublished: UPDATED, dateModified: UPDATED, mainEntityOfPage: url, image: `${SITE}/assets/og-preview-v2.png`, author: { "@type": "Organization", name: "NNI – Neural Network Initiative", url: "https://www.nni.ai/" }, publisher: { "@type": "Organization", name: "AllAIs by NNI", url: SITE } });
  return `<!doctype html>
<html lang="${p.lang === "es" ? "es-MX" : "en"}">
  <head>
    <!-- Generada por scripts/paginas.mjs: edita los textos ahí. -->
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-N00TZN76TS"></script>
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());
      gtag('config', 'G-N00TZN76TS');
    </script>
    <script src="/promo.js?v=6"></script>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${esc(p.title)}</title>
    <meta name="description" content="${esc(p.desc)}" />
    <meta name="theme-color" content="#08070F" />
    <link rel="canonical" href="${url}" />
    ${alts}
    <link rel="icon" href="/favicon.ico" sizes="any" />
    <link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon.png?v=2" />
    <meta property="og:type" content="${p.article ? "article" : "website"}" />
    <meta property="og:site_name" content="AllAIs by NNI" />
    <meta property="og:title" content="${esc(p.title.split(" | ")[0])}" />
    <meta property="og:description" content="${esc(p.desc)}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${SITE}/assets/og-preview-v2.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,500&family=Schibsted+Grotesk:wght@400;600&display=swap" />
    <link rel="stylesheet" href="/paginas.css?v=1" />
    ${blocks.map(ld).join("\n    ")}
  </head>
  <body>
    <header class="top"><a class="brand" href="${p.lang === "en" ? "/en/" : "/comparar-ia.html"}"><img src="/assets/apple-touch-icon.png" alt="" width="32" height="32" />AllAIs by NNI</a>
      <nav>${ui.links.map(([h, t]) => `<a href="${h}">${t}</a>`).join("")}<a class="btn" href="/" data-cta="top">${ui.cta}</a></nav></header>
    <main>
${p.body}
    </main>
    <footer><p>${ui.foot.map(([h, t]) => `<a href="${h}">${t}</a>`).join(" · ")}</p><p>${ui.legal}</p><p>© 2027 AI Sensitivity Solutions, S.A.S. de C.V. · NNI – Neural Network Initiative</p></footer>
    <script src="/utm.js?v=1"></script>
    <script>
      document.addEventListener("click", function (e) {
        var a = e.target.closest && e.target.closest("a[data-cta]");
        if (a && typeof window.gtag === "function") window.gtag("event", "landing_cta_click", { page: location.pathname, location: a.dataset.cta });
      });
    </script>${p.script ? `\n    <script src="${p.script}"></script>` : ""}
  </body>
</html>
`.replace(/^\s+\n/gm, "");
}

for (const p of PAGES) writeFileSync(join(OUT, p.file), render(p));

const urls = [["/", "2026-12-31", "1.0"], ["/precios.html", UPDATED, "0.9"], ...PAGES.map((p) => [p.path, UPDATED, p.priority]), ["/privacidad.html", "2026-11-28", "0.3"]];
writeFileSync(join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, d, r]) => `  <url><loc>${SITE}${u}</loc><lastmod>${d}</lastmod><priority>${r}</priority></url>`).join("\n")}
</urlset>
`);
console.log(`${PAGES.length} páginas y sitemap con ${urls.length} direcciones`);
