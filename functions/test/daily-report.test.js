// Pruebas del reporte diario: ventana del día anterior en CDMX, exclusión de las
// cuentas del dueño, conteos, secciones de pauta y redes, y envío.

const test = require("node:test");
const assert = require("node:assert/strict");
const { previousDayWindow, summarize, collectMarketing, render, recipients, sendDailyReport, DEFAULT_RECIPIENTS } = require("../daily-report");

const NOW = new Date("2026-12-11T14:00:00Z"); // 8:00 CDMX del 11-dic

test("la ventana es el día anterior completo en hora de Ciudad de México", () => {
  const w = previousDayWindow(NOW);
  assert.equal(w.day, "2026-12-10");
  assert.equal(w.start.toISOString(), "2026-12-10T06:00:00.000Z");
  assert.equal(w.end.toISOString(), "2026-12-11T06:00:00.000Z");
});

test("destinatarios: por defecto Felipe y Aeleen; DAILY_REPORT_TO los reemplaza", () => {
  assert.deepEqual(recipients({}), DEFAULT_RECIPIENTS);
  assert.deepEqual(recipients({ DAILY_REPORT_TO: "a@x.com, b@y.mx;basura" }), ["a@x.com", "b@y.mx"]);
});

function datos() {
  return {
    visits: [
      { at: new Date("2026-12-10T15:00:00Z"), email: "ana@example.com", country: "México", method: "google" },
      { at: new Date("2026-12-10T20:00:00Z"), email: "ana@example.com", country: "México", method: "google" },
      { at: new Date("2026-12-11T03:00:00Z"), email: "beto@example.com", country: "Chile", method: "codigo" }, // 21:00 del 10 en CDMX
      { at: new Date("2026-12-10T16:00:00Z"), email: "fdealbam@gmail.com", country: "México" }, // excluida
      { at: new Date("2026-12-11T07:00:00Z"), email: "ana@example.com" }, // ya es el 11
      { at: new Date("2026-12-08T12:00:00Z"), email: "ana@example.com" }
    ],
    visitors: [
      { email: "ana@example.com", firstSeen: new Date("2026-12-10T15:00:00Z"), lastCity: "Puebla", lastCountry: "México" },
      { email: "beto@example.com", firstSeen: new Date("2026-11-01T15:00:00Z") },
      { email: "fdealbam@nni.ai", firstSeen: new Date("2026-12-10T15:00:00Z") }
    ],
    usage: [
      { day: "2026-12-10", email: "ana@example.com", count: 4 },
      { day: "2026-12-10", email: "fdealbam@gmail.com", count: 40 },
      { day: "2026-12-09", email: "ana@example.com", count: 9 }
    ],
    subscriptions: [
      { email: "ana@example.com", plan: "lanzamiento", status: "active", createdAt: new Date("2026-12-10T18:00:00Z") },
      { email: "zoe@example.com", plan: "profesional", status: "active", createdAt: new Date("2026-11-20T18:00:00Z") },
      { email: "luis@example.com", plan: "lanzamiento", status: "cancelled" }
    ],
    totals: { visits: 1234 }
  };
}

test("resume el día sin contar las cuentas del dueño", () => {
  const r = summarize(datos(), { ...previousDayWindow(NOW), env: {} });
  assert.equal(r.today.visits, 3);
  assert.equal(r.today.uniqueEmails, 2);
  assert.deepEqual(r.today.newAccounts.map((a) => a.email), ["ana@example.com"]);
  assert.equal(r.today.queries, 4);
  assert.deepEqual(r.today.newSubscriptions, [{ email: "ana@example.com", plan: "lanzamiento", status: "active" }]);
  assert.equal(r.totals.visits, 1234);
  assert.equal(r.totals.accounts, 2);
  assert.equal(r.totals.active, 2);
  assert.equal(r.totals.founderTaken, 1);
  assert.deepEqual(r.last7.map(([d]) => d), ["2026-12-08", "2026-12-10", "2026-12-11"]);
});

test("un pago pendiente cuenta como intento sin terminar, no como suscripción nueva", () => {
  const d = datos();
  d.subscriptions.push({ email: "eva@example.com", plan: "lanzamiento", status: "pending", createdAt: new Date("2026-12-10T19:00:00Z") });
  const r = summarize(d, { ...previousDayWindow(NOW), env: {} });
  assert.deepEqual(r.today.newSubscriptions.map((s) => s.email), ["ana@example.com"]);
  assert.deepEqual(r.today.unfinishedCheckouts.map((s) => s.email), ["eva@example.com"]);
  const mail = render(r);
  assert.match(mail.text, /Suscripciones nuevas \(pagadas o en prueba\): 1\n\s+- ana@example\.com · lanzamiento\n/);
  assert.match(mail.text, /Intentos de pago sin terminar: 1\n\s+- eva@example\.com · lanzamiento\n/);
});

function fakeFetch(routes) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const hit = routes.find(([pattern]) => url.includes(pattern));
    if (!hit) return { ok: false, status: 404, json: async () => ({ error: { message: "no encontrado" } }) };
    return { ok: true, status: 200, json: async () => (typeof hit[1] === "function" ? hit[1](url) : hit[1]) };
  };
  fn.calls = calls;
  return fn;
}

test("sin credenciales, cada fuente dice qué falta y no hace llamadas", async () => {
  const fetchImpl = fakeFetch([]);
  const m = await collectMarketing({ env: {}, fetchImpl, now: NOW });
  assert.equal(fetchImpl.calls.length, 0);
  for (const key of ["meta", "facebook", "instagram", "googleAds", "linkedin"]) assert.equal(m[key].configured, false);
  const mail = render(summarize(datos(), { ...previousDayWindow(NOW), env: {} }), m);
  assert.match(mail.text, /Meta Ads: sin conectar \(falta META_ACCESS_TOKEN/);
  assert.match(mail.text, /Google Ads: sin conectar \(falta el script de Google Ads\)/);
});

test("lee Meta Ads, posts de Facebook e Instagram y Google Ads; un error no tumba lo demás", async () => {
  const env = { META_ACCESS_TOKEN: "t", META_AD_ACCOUNT_ID: "123", META_PAGE_ID: "p1", META_IG_USER_ID: "ig1", WINDSOR_API_KEY: "w" };
  const fetchImpl = fakeFetch([
    ["act_123/insights", (url) => ({ data: [{ campaign_name: url.includes("yesterday") ? "Fundadores" : "Fundadores", spend: url.includes("yesterday") ? "150.5" : "2000", impressions: "1000", clicks: "40" }] })],
    ["p1/posts", { data: [{ message: "Compara 4 IAs", created_time: "2026-12-10T17:00:00+0000", permalink_url: "https://fb.com/1", reactions: { summary: { total_count: 12 } }, comments: { summary: { total_count: 2 }, data: [{ message: "¿Cuánto cuesta?", from: { name: "Rosa" } }] } }] }],
    ["ig1/media", { data: [{ caption: "Reel", timestamp: "2026-12-09T17:00:00+0000", permalink: "https://ig.com/1", like_count: 30, comments_count: 1, comments: { data: [{ text: "🔥", username: "leo" }] } }, { caption: "viejo", timestamp: "2026-11-01T00:00:00+0000", like_count: 5, comments_count: 0 }] }],
    ["connectors.windsor.ai/google_ads", { data: [{ campaign: "Search MX", spend: 231, impressions: 900, clicks: 157 }, { campaign: "Search MX", spend: 10, impressions: 10, clicks: 1 }] }]
    // linkedin sin ruta: responde error
  ]);
  const m = await collectMarketing({ env, fetchImpl, now: NOW });
  assert.equal(m.meta.yesterday[0].spend, 150.5);
  assert.equal(m.facebook.posts[0].likes, 12);
  assert.equal(m.instagram.posts.length, 1);
  assert.equal(m.googleAds.yesterday[0].spend, 241);
  assert.match(m.linkedin.error, /no encontrado/); // con clave de Windsor, LinkedIn sí aparece
  assert.ok(fetchImpl.calls.every((u) => !u.includes("token=undefined")));

  const mail = render(summarize(datos(), { ...previousDayWindow(NOW), env: {} }), m);
  assert.match(mail.subject, /10\/12\/2026 · 3 visitas, 1 cuentas nuevas, 2 suscripciones activas/);
  assert.match(mail.text, /Meta Ads · ayer: \$150\.50/);
  assert.match(mail.text, /Facebook · últimos 7 días: 1 posts · 12 me gusta · 2 comentarios/);
  assert.match(mail.text, /Rosa: ¿Cuánto cuesta\?/);
  assert.match(mail.text, /LinkedIn Ads: no se pudo leer/);
  assert.match(mail.html, /<a href="https:\/\/ig\.com\/1"/);
  assert.doesNotMatch(mail.html, /<script/);
});

test("el HTML escapa el texto que viene de redes", () => {
  const m = { facebook: { configured: true, posts: [{ at: "2026-12-10T00:00:00Z", text: "<img src=x onerror=alert(1)>", url: "https://fb.com/x", likes: 0, comments: 0, latest: [] }] } };
  const mail = render(summarize(datos(), { ...previousDayWindow(NOW), env: {} }), m);
  assert.doesNotMatch(mail.html, /<img src=x/);
  assert.match(mail.html, /&lt;img src=x/);
});

test("sin SMTP no envía y lo dice", async () => {
  await assert.rejects(sendDailyReport({ db: {}, env: {}, now: NOW }), /SMTP/);
});

test("ingestAds exige el token, valida y guarda; el reporte lee ayer y el mes", async () => {
  const { ingestAds } = require("../daily-report");
  const store = new Map();
  const db = {
    collection: () => ({
      doc: (id) => ({ set: async (v) => store.set(id, v) }),
      where: (f1, _o1, v1) => ({ where: (f2, _o2, v2) => ({ limit: () => ({ get: async () => {
        const docs = [...store.values()].filter((d) => d[f1] === v1 && d[f2] >= v2);
        return { forEach: (fn) => docs.forEach((d) => fn({ data: () => d })) };
      } }) }) })
    })
  };
  const env = { ADS_INGEST_TOKEN: "t".repeat(32) };
  await assert.rejects(ingestAds({ db, env, token: "malo", body: {} }), /No autorizado/);
  await assert.rejects(ingestAds({ db, env: {}, token: "", body: {} }), /No autorizado/);
  await assert.rejects(ingestAds({ db, env, token: env.ADS_INGEST_TOKEN, body: { source: "google_ads", date: "ayer" } }), /Fecha/);
  await ingestAds({ db, env, token: env.ADS_INGEST_TOKEN, body: { source: "google_ads", date: "2026-12-10", rows: [{ campaign: "Search MX", spend: 231.4, impressions: 900, clicks: 157 }] } });
  await ingestAds({ db, env, token: env.ADS_INGEST_TOKEN, body: { source: "google_ads", date: "2026-12-02", rows: [{ campaign: "Search MX", spend: 100, impressions: 100, clicks: 10 }] } });
  const m = await collectMarketing({ env: {}, fetchImpl: fakeFetch([]), now: NOW, db });
  assert.equal(m.googleAds.yesterday[0].spend, 231.4);
  assert.equal(m.googleAds.month[0].spend, 331.4);
  const sinDatos = await collectMarketing({ env: {}, fetchImpl: fakeFetch([]), now: NOW, db: { collection: () => ({ where: () => ({ where: () => ({ limit: () => ({ get: async () => ({ forEach: () => {} }) }) }) }) }) } });
  assert.equal(sinDatos.googleAds.configured, false);
});

test("sin META_IG_USER_ID toma el Instagram ligado a la página", async () => {
  const env = { META_ACCESS_TOKEN: "t", META_PAGE_ID: "p1" };
  const fetchImpl = fakeFetch([
    ["ig9/media", { data: [{ caption: "Hola", timestamp: "2026-12-10T17:00:00+0000", like_count: 3, comments_count: 0 }] }],
    ["p1/posts", { data: [] }],
    ["p1?", { instagram_business_account: { id: "ig9" } }]
  ]);
  const m = await collectMarketing({ env, fetchImpl, now: NOW });
  assert.equal(m.instagram.posts[0].likes, 3);
});
