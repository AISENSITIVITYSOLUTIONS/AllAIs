// Reporte diario de AllAIs por correo (a Felipe y Aeleen).
//
// Cada mañana (8:00, hora de Ciudad de México) resume el día anterior:
//   - Visitas y cuentas nuevas, consultas y altas de suscripción, con las mismas
//     reglas del panel /admin.html (las cuentas del dueño no cuentan).
//   - Conteo general acumulado: visitas, cuentas, suscripciones por plan y estado,
//     lugares de Precio fundador.
//   - Pauta y redes, solo si hay credenciales:
//       Meta (Graph API): META_ACCESS_TOKEN + META_AD_ACCOUNT_ID para Meta Ads;
//         META_PAGE_ID (+ META_PAGE_TOKEN opcional) para posts de Facebook;
//         META_IG_USER_ID para posts de Instagram. Me gusta y comentarios por post.
//       Windsor.ai: WINDSOR_API_KEY para Google Ads y LinkedIn Ads (la API de
//         Google Ads exige un token de desarrollador aprobado; Windsor lo evita).
//     Sin credenciales, la sección dice qué falta y el correo se envía igual.
//
// Destinatarios: DAILY_REPORT_TO (lista separada por comas) o DEFAULT_RECIPIENTS.
// Correo saliente: el mismo SMTP de las campañas (SMTP_HOST, SMTP_USER, SMTP_PASS).
//
// La agregación y el render son lógica pura, probada aparte.

const { dayKey, TZ_OFFSET_HOURS, founderStatus } = require("./plans");
const { isExcludedFromReport, reportExcludedEmails } = require("./admins");

const SITE = "https://allais.nni.ai";
const DEFAULT_RECIPIENTS = ["fdealbam@gmail.com", "aeelenmirandagtz@gmail.com"];
const GRAPH_VERSION = "v26.0";

function cleanList(value) {
  return String(value || "")
    .split(/[\s,;]+/)
    .map((item) => item.trim().toLowerCase())
    .filter((item) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(item));
}

function recipients(env = process.env) {
  const list = cleanList(env.DAILY_REPORT_TO);
  return list.length ? [...new Set(list)] : DEFAULT_RECIPIENTS;
}

// Ventana del día anterior en hora de Ciudad de México (UTC-6 fijo desde 2022).
function previousDayWindow(now = new Date()) {
  const today = dayKey(now);
  const [y, m, d] = today.split("-").map(Number);
  const end = new Date(Date.UTC(y, m - 1, d, TZ_OFFSET_HOURS));
  const start = new Date(end.getTime() - 24 * 60 * 60 * 1000);
  return { day: dayKey(start), start, end };
}

const toDate = (value) => {
  if (!value) return null;
  const date = value.toDate ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const sortDesc = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]);

/**
 * Agrega los datos crudos. Todas las entradas son arreglos de objetos planos.
 * visits: visitas de los últimos 7 días (campo at). visitors: todas las cuentas.
 * usage: consumo del día. subscriptions: todas. totals: conteos acumulados ya hechos.
 */
function summarize({ visits = [], visitors = [], usage = [], subscriptions = [], totals = {} }, { day, start, end, env = process.env }) {
  const excluded = (email) => isExcludedFromReport(email, env);

  const last7 = {};
  const countries = {};
  const methods = {};
  const emails = new Set();
  let dayVisits = 0;
  for (const v of visits) {
    const at = toDate(v.at);
    if (!at || excluded(v.email)) continue;
    const key = dayKey(at);
    last7[key] = (last7[key] || 0) + 1;
    if (at >= start && at < end) {
      dayVisits += 1;
      countries[v.country || "Sin dato"] = (countries[v.country || "Sin dato"] || 0) + 1;
      methods[v.method || "otro"] = (methods[v.method || "otro"] || 0) + 1;
      if (v.email) emails.add(String(v.email).toLowerCase());
    }
  }

  const newAccounts = visitors
    .filter((v) => !excluded(v.email))
    .filter((v) => { const at = toDate(v.firstSeen); return at && at >= start && at < end; })
    .map((v) => ({ email: v.email, city: v.lastCity || "", country: v.lastCountry || "", referrer: v.firstReferrer || "" }));

  let queries = 0;
  for (const u of usage) {
    if (u.day !== day || excluded(u.email) || excluded(u.holder)) continue;
    queries += Number(u.count || 0);
  }

  const byStatus = {};
  const activeByPlan = {};
  const newSubs = [];
  // "pending" = pulsó pagar y no terminó el checkout: es un intento, no una suscripción.
  const unfinished = [];
  for (const s of subscriptions) {
    if (excluded(s.email)) continue;
    const status = s.status || "sin estado";
    byStatus[status] = (byStatus[status] || 0) + 1;
    if (status === "active") activeByPlan[s.plan || "?"] = (activeByPlan[s.plan || "?"] || 0) + 1;
    const created = toDate(s.createdAt) || toDate(s.updatedAt);
    if (created && created >= start && created < end) {
      const entry = { email: s.email || "", plan: s.plan || "", status };
      if (status === "active" || status === "authorized") newSubs.push(entry);
      else if (status === "pending") unfinished.push(entry);
    }
  }
  const founder = founderStatus(activeByPlan.lanzamiento || 0);

  return {
    day,
    today: {
      visits: dayVisits,
      uniqueEmails: emails.size,
      newAccounts,
      queries,
      newSubscriptions: newSubs,
      unfinishedCheckouts: unfinished,
      countries: sortDesc(countries).slice(0, 8),
      methods: sortDesc(methods)
    },
    totals: {
      visits: totals.visits ?? null,
      accounts: totals.accounts ?? visitors.filter((v) => !excluded(v.email)).length,
      subscriptionsByStatus: sortDesc(byStatus),
      activeByPlan: sortDesc(activeByPlan),
      active: byStatus.active || 0,
      founderTaken: founder.taken,
      founderLeft: founder.left,
      founderSeats: founder.seats
    },
    last7: Object.entries(last7).sort((a, b) => a[0].localeCompare(b[0])).slice(-7)
  };
}

// ---------- Pauta y redes ----------

async function getJson(fetchImpl, url) {
  const response = await fetchImpl(url);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) {
    const message = data.error?.message || data.message || `HTTP ${response.status}`;
    throw new Error(String(message).slice(0, 200));
  }
  return data;
}

const graph = (path, params, env) => {
  const url = new URL(`https://graph.facebook.com/${env.META_GRAPH_VERSION || GRAPH_VERSION}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
};

const unix = (date) => String(Math.floor(date.getTime() / 1000));

async function metaAds({ env, fetchImpl }) {
  if (!env.META_ACCESS_TOKEN || !env.META_AD_ACCOUNT_ID) return { configured: false, missing: "META_ACCESS_TOKEN y META_AD_ACCOUNT_ID" };
  const account = String(env.META_AD_ACCOUNT_ID).startsWith("act_") ? env.META_AD_ACCOUNT_ID : `act_${env.META_AD_ACCOUNT_ID}`;
  const fields = "campaign_name,spend,impressions,reach,clicks,ctr,cpc,actions";
  const read = async (preset) => (await getJson(fetchImpl, graph(`${account}/insights`, { level: "campaign", date_preset: preset, fields, limit: "50", access_token: env.META_ACCESS_TOKEN }, env))).data || [];
  const [yesterday, month] = await Promise.all([read("yesterday"), read("this_month")]);
  const row = (r) => ({ campaign: r.campaign_name, spend: Number(r.spend || 0), impressions: Number(r.impressions || 0), clicks: Number(r.clicks || 0), ctr: Number(r.ctr || 0) });
  return { configured: true, yesterday: yesterday.map(row), month: month.map(row) };
}

async function facebookPosts({ env, fetchImpl, since }) {
  const token = env.META_PAGE_TOKEN || env.META_ACCESS_TOKEN;
  if (!env.META_PAGE_ID || !token) return { configured: false, missing: "META_PAGE_ID y META_PAGE_TOKEN" };
  const fields = "message,created_time,permalink_url,reactions.summary(total_count).limit(0),comments.summary(total_count).order(reverse_chronological).limit(3){message,from,created_time}";
  const data = await getJson(fetchImpl, graph(`${env.META_PAGE_ID}/posts`, { fields, since: unix(since), limit: "25", access_token: token }, env));
  const posts = (data.data || []).map((p) => ({
    at: p.created_time,
    text: String(p.message || "").slice(0, 90),
    url: p.permalink_url,
    likes: Number(p.reactions?.summary?.total_count || 0),
    comments: Number(p.comments?.summary?.total_count || 0),
    latest: (p.comments?.data || []).map((c) => ({ by: c.from?.name || "", text: String(c.message || "").slice(0, 160), at: c.created_time }))
  }));
  return { configured: true, posts };
}

async function instagramPosts({ env, fetchImpl, since }) {
  const token = env.META_PAGE_TOKEN || env.META_ACCESS_TOKEN;
  if (!token || (!env.META_IG_USER_ID && !env.META_PAGE_ID)) return { configured: false, missing: "META_IG_USER_ID o META_PAGE_ID" };
  // Sin META_IG_USER_ID se toma la cuenta de Instagram ligada a la página.
  let igUser = env.META_IG_USER_ID;
  if (!igUser) {
    const page = await getJson(fetchImpl, graph(env.META_PAGE_ID, { fields: "instagram_business_account", access_token: token }, env));
    igUser = page.instagram_business_account?.id;
    if (!igUser) return { configured: false, missing: "una cuenta de Instagram ligada a la página" };
  }
  const fields = "caption,timestamp,permalink,like_count,comments_count,comments.limit(3){text,username,timestamp}";
  const data = await getJson(fetchImpl, graph(`${igUser}/media`, { fields, limit: "25", access_token: token }, env));
  const posts = (data.data || [])
    .filter((p) => toDate(p.timestamp) >= since)
    .map((p) => ({
      at: p.timestamp,
      text: String(p.caption || "").slice(0, 90),
      url: p.permalink,
      likes: Number(p.like_count || 0),
      comments: Number(p.comments_count || 0),
      latest: (p.comments?.data || []).map((c) => ({ by: c.username || "", text: String(c.text || "").slice(0, 160), at: c.timestamp }))
    }));
  return { configured: true, posts };
}

async function windsorAds(connector, { env, fetchImpl }) {
  if (!env.WINDSOR_API_KEY) return { configured: false, missing: "WINDSOR_API_KEY" };
  const read = async (preset) => {
    const url = new URL(`https://connectors.windsor.ai/${connector}`);
    url.searchParams.set("api_key", env.WINDSOR_API_KEY);
    url.searchParams.set("date_preset", preset);
    url.searchParams.set("fields", "campaign,spend,impressions,clicks,conversions");
    const data = await getJson(fetchImpl, url.toString());
    const byCampaign = {};
    for (const r of data.data || []) {
      const key = r.campaign || "(sin nombre)";
      const acc = byCampaign[key] || (byCampaign[key] = { campaign: key, spend: 0, impressions: 0, clicks: 0, conversions: 0 });
      acc.spend += Number(r.spend || 0);
      acc.impressions += Number(r.impressions || 0);
      acc.clicks += Number(r.clicks || 0);
      acc.conversions += Number(r.conversions || 0);
    }
    return Object.values(byCampaign).filter((c) => c.spend || c.impressions);
  };
  const [yesterday, month] = await Promise.all([read("last_1d"), read("this_month")]);
  return { configured: true, yesterday, month };
}

// Google Ads sin costo: un script dentro de la cuenta de Google Ads (scripts/google-ads-reporte.js)
// manda cada mañana las cifras de ayer a /api/ads-ingest, que las guarda en adsDaily/<fuente>_<día>.
const ADS_COLLECTION = "adsDaily";

function cleanAdsRows(rows) {
  return (Array.isArray(rows) ? rows : []).slice(0, 200).map((r) => ({
    campaign: String(r?.campaign || "(sin nombre)").slice(0, 120),
    spend: Math.max(0, Number(r?.spend) || 0),
    impressions: Math.max(0, Math.floor(Number(r?.impressions) || 0)),
    clicks: Math.max(0, Math.floor(Number(r?.clicks) || 0)),
    conversions: Math.max(0, Number(r?.conversions) || 0)
  }));
}

async function ingestAds({ db, body, token, env = process.env, now = new Date() }) {
  const expected = String(env.ADS_INGEST_TOKEN || "");
  if (!expected || expected.length < 24 || String(token || "") !== expected) throw Object.assign(new Error("No autorizado."), { status: 401 });
  const source = String(body?.source || "");
  if (!["google_ads"].includes(source)) throw Object.assign(new Error("Fuente no válida."), { status: 400 });
  const date = String(body?.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Object.assign(new Error("Fecha no válida."), { status: 400 });
  const rows = cleanAdsRows(body.rows);
  await db.collection(ADS_COLLECTION).doc(`${source}_${date}`).set({ source, date, rows, receivedAt: now, account: String(body.account || "").slice(0, 40) });
  return { ok: true, source, date, campaigns: rows.length };
}

async function storedAds(source, { db, now }) {
  if (!db) return { configured: false, missing: "el script de Google Ads" };
  const { day } = previousDayWindow(now);
  const monthStart = `${day.slice(0, 8)}01`;
  const snap = await db.collection(ADS_COLLECTION).where("source", "==", source).where("date", ">=", monthStart).limit(40).get();
  const docs = [];
  snap.forEach((doc) => docs.push(doc.data()));
  if (!docs.length) return { configured: false, missing: "el script de Google Ads (aún no manda datos)" };
  const sumBy = (list) => {
    const acc = {};
    for (const d of list) for (const r of d.rows || []) {
      const c = acc[r.campaign] || (acc[r.campaign] = { campaign: r.campaign, spend: 0, impressions: 0, clicks: 0, conversions: 0 });
      c.spend += r.spend; c.impressions += r.impressions; c.clicks += r.clicks; c.conversions += r.conversions;
    }
    return Object.values(acc).filter((c) => c.spend || c.impressions).sort((a, b) => b.spend - a.spend);
  };
  const inMonth = docs.filter((d) => d.date >= monthStart && d.date <= day);
  return { configured: true, yesterday: sumBy(inMonth.filter((d) => d.date === day)), month: sumBy(inMonth) };
}

// Cada fuente falla por separado: un token vencido no debe impedir el correo.
async function collectMarketing({ env = process.env, fetchImpl = globalThis.fetch, now = new Date(), db = null } = {}) {
  const since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const safe = (fn) => fn().catch((error) => ({ configured: true, error: error.message }));
  const [meta, facebook, instagram, googleAds, linkedin] = await Promise.all([
    safe(() => metaAds({ env, fetchImpl })),
    safe(() => facebookPosts({ env, fetchImpl, since })),
    safe(() => instagramPosts({ env, fetchImpl, since })),
    safe(() => (env.WINDSOR_API_KEY ? windsorAds("google_ads", { env, fetchImpl }) : storedAds("google_ads", { db, now }))),
    safe(() => windsorAds("linkedin", { env, fetchImpl }))
  ]);
  return { meta, facebook, instagram, googleAds, linkedin };
}

// ---------- Render ----------

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (n) => (n === null || n === undefined ? "—" : Number(n).toLocaleString("es-MX"));
const money = (n) => `$${Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const shortDate = (iso) => { const d = toDate(iso); return d ? dayKey(d).slice(5).split("-").reverse().join("/") : ""; };

function adsBlock(title, source) {
  const lines = [];
  if (!source || source.configured === false) {
    lines.push({ kind: "note", text: `${title}: sin conectar (falta ${source?.missing || "credencial"}).` });
    return lines;
  }
  if (source.error) {
    lines.push({ kind: "note", text: `${title}: no se pudo leer (${source.error}).` });
    return lines;
  }
  const sum = (rows, f) => rows.reduce((s, r) => s + (r[f] || 0), 0);
  const y = source.yesterday || [];
  const m = source.month || [];
  lines.push({ kind: "row", label: `${title} · ayer`, value: y.length ? `${money(sum(y, "spend"))} · ${num(sum(y, "impressions"))} impresiones · ${num(sum(y, "clicks"))} clics` : "sin gasto" });
  lines.push({ kind: "row", label: `${title} · mes en curso`, value: m.length ? `${money(sum(m, "spend"))} · ${num(sum(m, "impressions"))} impresiones · ${num(sum(m, "clicks"))} clics` : "sin gasto" });
  for (const c of y.slice(0, 5)) lines.push({ kind: "sub", text: `${c.campaign}: ${money(c.spend)}, ${num(c.clicks)} clics` });
  return lines;
}

function postsBlock(title, source) {
  const lines = [];
  if (!source || source.configured === false) return [{ kind: "note", text: `${title}: sin conectar (falta ${source?.missing || "credencial"}).` }];
  if (source.error) return [{ kind: "note", text: `${title}: no se pudo leer (${source.error}).` }];
  const posts = source.posts || [];
  const likes = posts.reduce((s, p) => s + p.likes, 0);
  const comments = posts.reduce((s, p) => s + p.comments, 0);
  lines.push({ kind: "row", label: `${title} · últimos 7 días`, value: `${posts.length} posts · ${num(likes)} me gusta · ${num(comments)} comentarios` });
  for (const p of posts.slice(0, 7)) {
    lines.push({ kind: "post", date: shortDate(p.at), text: p.text || "(sin texto)", url: p.url, likes: p.likes, comments: p.comments });
    for (const c of p.latest.slice(0, 2)) lines.push({ kind: "comment", text: `${c.by ? `${c.by}: ` : ""}${c.text}` });
  }
  return lines;
}

function render(report, marketing = null) {
  const t = report.today;
  const g = report.totals;
  const subject = `AllAIs · ${report.day.split("-").reverse().join("/")} · ${num(t.visits)} visitas, ${t.newAccounts.length} cuentas nuevas, ${num(g.active)} suscripciones activas`;

  const sections = [];
  sections.push({ title: `Ayer (${report.day})`, lines: [
    { kind: "row", label: "Visitas", value: num(t.visits) },
    { kind: "row", label: "Personas distintas con sesión", value: num(t.uniqueEmails) },
    { kind: "row", label: "Cuentas nuevas", value: num(t.newAccounts.length) },
    ...t.newAccounts.slice(0, 15).map((a) => ({ kind: "sub", text: `${a.email}${a.city || a.country ? ` · ${[a.city, a.country].filter(Boolean).join(", ")}` : ""}` })),
    { kind: "row", label: "Consultas a los modelos", value: num(t.queries) },
    { kind: "row", label: "Suscripciones nuevas (pagadas o en prueba)", value: num(t.newSubscriptions.length) },
    ...t.newSubscriptions.map((s) => ({ kind: "sub", text: `${s.email} · ${s.plan}` })),
    { kind: "row", label: "Intentos de pago sin terminar", value: num(t.unfinishedCheckouts.length) },
    ...t.unfinishedCheckouts.map((s) => ({ kind: "sub", text: `${s.email} · ${s.plan}` })),
    ...(t.countries.length ? [{ kind: "row", label: "Países", value: t.countries.map(([c, n]) => `${c} ${n}`).join(", ") }] : []),
    ...(t.methods.length ? [{ kind: "row", label: "Acceso", value: t.methods.map(([m, n]) => `${m} ${n}`).join(", ") }] : [])
  ] });
  sections.push({ title: "Conteo general", lines: [
    { kind: "row", label: "Visitas acumuladas", value: num(g.visits) },
    { kind: "row", label: "Cuentas registradas", value: num(g.accounts) },
    { kind: "row", label: "Suscripciones activas", value: num(g.active) },
    ...g.activeByPlan.map(([p, n]) => ({ kind: "sub", text: `${p}: ${n}` })),
    { kind: "row", label: "Por estado", value: g.subscriptionsByStatus.map(([s, n]) => `${s} ${n}`).join(", ") || "—" },
    { kind: "row", label: "Precio fundador", value: `${g.founderTaken} de ${g.founderSeats} lugares ocupados (quedan ${g.founderLeft})` },
    { kind: "row", label: "Visitas, últimos 7 días", value: report.last7.map(([d, n]) => `${d.slice(8)}/${d.slice(5, 7)}: ${n}`).join(" · ") || "—" }
  ] });
  if (marketing) {
    sections.push({ title: "Pauta", lines: [
      ...adsBlock("Meta Ads", marketing.meta),
      ...adsBlock("Google Ads", marketing.googleAds),
      // LinkedIn Ads solo aparece cuando hay con qué leerlo (hoy AllAIs no tiene campaña ahí).
      ...(marketing.linkedin?.configured === false ? [] : adsBlock("LinkedIn Ads", marketing.linkedin))
    ] });
    sections.push({ title: "Redes", lines: [
      ...postsBlock("Facebook", marketing.facebook),
      ...postsBlock("Instagram", marketing.instagram)
    ] });
  }

  const textLine = (l) => {
    if (l.kind === "row") return `${l.label}: ${l.value}`;
    if (l.kind === "sub") return `  - ${l.text}`;
    if (l.kind === "post") return `  • ${l.date} ${l.text} — ${l.likes} me gusta, ${l.comments} comentarios${l.url ? ` (${l.url})` : ""}`;
    if (l.kind === "comment") return `      «${l.text}»`;
    return l.text;
  };
  const text = [
    subject, "",
    ...sections.flatMap((s) => [s.title.toUpperCase(), ...s.lines.map(textLine), ""]),
    `Panel: ${SITE}/admin.html`,
    `No cuentan las visitas de: ${reportExcludedEmails().join(", ")}.`
  ].join("\n");

  const htmlLine = (l) => {
    if (l.kind === "row") return `<tr><td style="padding:4px 12px 4px 0;color:#555">${escapeHtml(l.label)}</td><td style="padding:4px 0;font-weight:600">${escapeHtml(l.value)}</td></tr>`;
    if (l.kind === "sub") return `<tr><td></td><td style="padding:2px 0;color:#444;font-size:13px">${escapeHtml(l.text)}</td></tr>`;
    if (l.kind === "post") return `<tr><td style="padding:4px 12px 4px 0;color:#555;font-size:13px">${escapeHtml(l.date)}</td><td style="padding:4px 0;font-size:13px">${l.url ? `<a href="${escapeHtml(l.url)}" style="color:#5b2bd6">${escapeHtml(l.text)}</a>` : escapeHtml(l.text)}<br><span style="color:#555">${num(l.likes)} me gusta · ${num(l.comments)} comentarios</span></td></tr>`;
    if (l.kind === "comment") return `<tr><td></td><td style="padding:0 0 4px 12px;color:#666;font-size:12px;font-style:italic">«${escapeHtml(l.text)}»</td></tr>`;
    return `<tr><td colspan="2" style="padding:4px 0;color:#888;font-size:13px">${escapeHtml(l.text)}</td></tr>`;
  };
  const html = `<!doctype html><html><body style="margin:0;background:#f5f4fa;font-family:Arial,Helvetica,sans-serif;color:#1a1a2e">
<div style="max-width:620px;margin:0 auto;padding:24px">
<h1 style="font-size:20px;margin:0 0 4px">Reporte diario de AllAIs by NNI</h1>
<p style="margin:0 0 20px;color:#555">${escapeHtml(report.day)} · ${escapeHtml(SITE.replace("https://", ""))}</p>
${sections.map((s) => `<div style="background:#fff;border-radius:10px;padding:16px 18px;margin-bottom:14px">
<h2 style="font-size:15px;margin:0 0 8px;color:#5b2bd6">${escapeHtml(s.title)}</h2>
<table style="border-collapse:collapse;width:100%;font-size:14px">${s.lines.map(htmlLine).join("")}</table></div>`).join("\n")}
<p style="font-size:12px;color:#777">Panel completo: <a href="${SITE}/admin.html" style="color:#5b2bd6">${SITE}/admin.html</a>. No cuentan las visitas de las cuentas del dueño.</p>
</div></body></html>`;

  return { subject, text, html };
}

// ---------- Lectura de Firestore y envío ----------

async function collect(db, { now = new Date(), env = process.env } = {}) {
  const window = previousDayWindow(now);
  const weekAgo = new Date(window.end.getTime() - 7 * 24 * 60 * 60 * 1000);
  const excluded = reportExcludedEmails(env);
  const [visitsSnap, visitorsSnap, usageSnap, subsSnap, visitsCount, excludedCount] = await Promise.all([
    db.collection("visits").where("at", ">=", weekAgo).where("at", "<", window.end).limit(10000).get(),
    db.collection("visitors").get(),
    db.collection("usage").where("day", "==", window.day).limit(5000).get(),
    db.collection("subscriptions").get(),
    db.collection("visits").count().get(),
    db.collection("visits").where("email", "in", excluded.slice(0, 30)).count().get()
  ]);
  const rows = (snap) => { const out = []; snap.forEach((doc) => out.push(doc.data())); return out; };
  const totalVisits = Number(visitsCount.data().count || 0) - Number(excludedCount.data().count || 0);
  return summarize(
    { visits: rows(visitsSnap), visitors: rows(visitorsSnap).map((v) => ({ email: v.email, ...v })), usage: rows(usageSnap), subscriptions: rows(subsSnap), totals: { visits: totalVisits } },
    { ...window, env }
  );
}

async function sendDailyReport({ db, env = process.env, now = new Date(), transport = null, fetchImpl = globalThis.fetch, to = null }) {
  const { isConfigured, transportFromEnv } = require("./campaign");
  if (!transport && !isConfigured(env)) throw Object.assign(new Error("Falta configurar el correo saliente (SMTP_HOST, SMTP_USER, SMTP_PASS)."), { status: 503 });
  const [report, marketing] = await Promise.all([collect(db, { now, env }), collectMarketing({ env, fetchImpl, now, db })]);
  const mail = render(report, marketing);
  const mailer = transport || transportFromEnv(env);
  const from = env.MAIL_FROM || `AllAIs by NNI <${env.SMTP_USER}>`;
  const list = to ? [to] : recipients(env);
  await mailer.sendMail({ from, to: list.join(", "), subject: mail.subject, text: mail.text, html: mail.html });
  if (typeof mailer.close === "function") mailer.close();
  return { ok: true, to: list, day: report.day, subject: mail.subject };
}

module.exports = { ingestAds, DEFAULT_RECIPIENTS, recipients, previousDayWindow, summarize, collectMarketing, render, collect, sendDailyReport };
