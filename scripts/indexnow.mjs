// Avisa a Bing, Yandex y otros buscadores (IndexNow) de las páginas del sitemap.
// Google no usa IndexNow: para Google cuenta el sitemap en Search Console.
// Correr después de cada publicación con páginas nuevas: node scripts/indexnow.mjs
const KEY = "10abcdf91dd270885c1349aebd1a5861"; // pública por diseño: vive en public/<clave>.txt
const SITE = "https://allais.nni.ai";

const xml = await (await fetch(`${SITE}/sitemap.xml`)).text();
const urlList = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
if (!urlList.length) throw new Error("El sitemap no trae direcciones");
const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify({ host: new URL(SITE).host, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList })
});
console.log(`IndexNow: ${urlList.length} direcciones, HTTP ${res.status}`);
if (!res.ok) process.exit(1);
