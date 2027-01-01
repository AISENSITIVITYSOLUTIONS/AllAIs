# Difusión

- Páginas: `/comparar-ia.html`, `/en/`, `/guia-comparar-ia.html`, `/ia-para-docentes.html`, `/prensa.html`, `/promotores.html`. Los textos se editan en `scripts/paginas.mjs`; luego `node scripts/paginas.mjs` regenera las páginas y el sitemap.
- Enlaces medidos: `?utm_source=<canal>&utm_medium=<directorio|boletin|comunidad|prensa|referido>&utm_campaign=difusion_ene27`. `public/utm.js` pasa esos datos a los enlaces internos para que lleguen al registro de visitas de la app.
- Promotores: `/promotores.html` crea un enlace con `utm_source=promotor` y el nombre del canal en `utm_campaign`. Sin comisión por ahora.
- Después de publicar: `node scripts/indexnow.mjs` avisa a Bing y otros buscadores. La clave es pública y vive en `public/<clave>.txt`; no borrarla.
- Marca: decir que AllAIs usa modelos GPT de OpenAI, no que da acceso a ChatGPT (https://openai.com/brand/).
