const { onRequest } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const { getAppCheck } = require("firebase-admin/app-check");
const { getStorage } = require("firebase-admin/storage");
const crypto = require("node:crypto");
const { listProviders, callProvider, openRouterCatalogFor, openRouterModelAllowed, openRouterPlanMeta } = require("./providers");
const { dayKey, nextDailyResetIso } = require("./plans");
const { resolveEntitlement, adminEntitlement } = require("./entitlements");
const { adminEmails: adminEmailList, isAdminEmail, isExcludedFromReport } = require("./admins");
const videoModels = require("./video-models");
const { consumeUsage, readUsage, refundUsage, consumeMedia, readMedia } = require("./quota");
const { applyFreeTier, setQuotaExhausted, COLLECTION: FREE_USAGE_COLLECTION, limitsFromEnv: freeLimitsFromEnv } = require("./free-tier");
const adminInsights = require("./admin-insights");
const campaign = require("./campaign");
const dailyReport = require("./daily-report");
const { founderStatus } = require("./plans");
const { parseOwnStorageUrl } = require("./media-download");
const emailGuard = require("./email-guard");

initializeApp();
const db = getFirestore();

const DAILY_QUERY_LIMIT = Number(process.env.DAILY_QUERY_LIMIT || 10);
const PROMO_DEFAULT_DAILY_LIMIT = Number(process.env.PROMO_DEFAULT_DAILY_LIMIT || 50);
const QUOTA_TIME_ZONE = "America/Mexico_City";

const runtimeOptions = {
  region: "us-central1",
  timeoutSeconds: 300,
  secrets: [
    "NNI_ACCESS_CODE",
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_WORKSPACE_ID",
    "GEMINI_API_KEY",
    "DEEPSEEK_API_KEY",
    "QWEN_API_KEY",
    "QWEN_BASE_URL",
    "QWEN_MODEL",
    "OPENROUTER_API_KEY",
    "SHEETS_WEBHOOK_TOKEN"
  ]
};

function sendJson(response, status, body) {
  response.status(status).set({
    "cache-control": "no-store",
    "content-type": "application/json; charset=utf-8"
  }).json(body);
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_ATTACHMENT_TOTAL_BYTES = 12 * 1024 * 1024;

function attachmentByteSize(attachment) {
  const declaredSize = Number(attachment?.size || 0);
  const base64 = String(attachment?.data || "");
  const estimatedSize = base64 ? Math.ceil((base64.length * 3) / 4) : 0;
  return Math.max(declaredSize, estimatedSize);
}

function validateAttachments(attachments) {
  let totalBytes = 0;
  for (const attachment of attachments) {
    const size = attachmentByteSize(attachment);
    if (size > MAX_ATTACHMENT_BYTES) {
      return "Each attachment must be 10 MB or smaller.";
    }
    totalBytes += size;
  }
  if (totalBytes > MAX_ATTACHMENT_TOTAL_BYTES) {
    return "Attachments must total 12 MB or less per request.";
  }
  return "";
}

const allowedOrigins = new Set([
  "https://allais.nni.ai",
  "https://allais-nni.web.app",
  "https://allais-nni.firebaseapp.com"
]);

// ---------- Acceso por email, visitas y límite diario ----------

// dayKey y nextDailyResetIso viven en plans.js: son la misma regla de fechas que
// usan las cuotas por plan, y duplicarlas aquí haría que se desalinearan.
const nextResetIso = () => nextDailyResetIso();

function clientIp(request) {
  const forwarded = String(request.get("x-forwarded-for") || "");
  return (forwarded.split(",")[0] || request.ip || "").trim();
}

function cleanText(value, max = 300) {
  return String(value || "").replace(/[\u0000-\u001f]/g, " ").slice(0, max);
}

// Ubicación aproximada a partir de la IP (país, estado, ciudad). La IP no se guarda.
async function lookupGeo(ip) {
  if (!ip || ip === "127.0.0.1" || ip === "::1") return {};
  const template = process.env.GEO_LOOKUP_URL || "https://ipapi.co/{ip}/json/";
  try {
    const response = await fetch(template.replace("{ip}", encodeURIComponent(ip)), {
      signal: AbortSignal.timeout(1500)
    });
    if (!response.ok) return {};
    const data = await response.json();
    if (data.error) return {};
    return {
      country: cleanText(data.country_name || data.country, 80),
      countryCode: cleanText(data.country_code || data.countryCode, 8),
      region: cleanText(data.region || data.regionName, 80),
      city: cleanText(data.city, 80)
    };
  } catch {
    return {};
  }
}

async function verifyEmailUser(request) {
  const match = String(request.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  try {
    const token = await getAuth().verifyIdToken(match[1]);
    if (!token.email || !token.email_verified) return null;
    // Correos temporales o desechables no cuentan como cuenta real.
    if (!emailGuard.checkEmail(token.email).ok) return null;
    const signIn = token.firebase?.sign_in_provider || "";
    return { uid: token.uid, email: token.email.toLowerCase(), name: token.name || "", provider: signIn === "google.com" ? "google" : "email" };
  } catch {
    return null;
  }
}

async function recordVisit({ method, email, code, request, consent }) {
  // Las visitas del dueño no se registran: solo inflarían el reporte de visitas.
  if (isExcludedFromReport(email)) return { excluded: true };
  const client = request.body?.client || {};
  const geo = await lookupGeo(clientIp(request));
  const now = FieldValue.serverTimestamp();
  const visit = {
    method,
    email: email || null,
    code: code || null,
    at: now,
    country: geo.country || "",
    countryCode: geo.countryCode || "",
    region: geo.region || "",
    city: geo.city || "",
    userAgent: cleanText(request.get("user-agent"), 400),
    referrer: cleanText(client.referrer),
    utm: cleanText(client.utm),
    browserTimeZone: cleanText(client.timeZone, 64),
    browserLanguage: cleanText(client.language, 32)
  };
  await db.collection("visits").add(visit);
  const summary = { pais: visit.country, estado: visit.region, ciudad: visit.city, navegador: visit.userAgent, referencia: visit.referrer, utm: visit.utm };
  if (!email) return summary;
  const visitor = db.collection("visitors").doc(email);
  await visitor.create({ email, firstSeen: now, firstReferrer: visit.referrer }).catch(() => {});
  await visitor.set({
    email,
    lastSeen: now,
    visits: FieldValue.increment(1),
    lastCountry: visit.country,
    lastRegion: visit.region,
    lastCity: visit.city,
    lastUserAgent: visit.userAgent,
    lastMethod: method,
    ...(consent ? { privacyConsentAt: now } : {})
  }, { merge: true });
  return summary;
}

function quotaPayload(used, limit = DAILY_QUERY_LIMIT) {
  return {
    limit,
    remaining: Math.max(0, limit - used),
    resetAt: nextResetIso()
  };
}

// La cuota se lleva por "titular": el email de la cuenta o "code:CODIGO" para los códigos promocionales.
async function readQuota(holder, limit = DAILY_QUERY_LIMIT) {
  const snapshot = await db.collection("usage").doc(`${holder}_${dayKey()}`).get();
  return quotaPayload(snapshot.exists ? Number(snapshot.get("count") || 0) : 0, limit);
}

async function consumeQuota(holder, limit = DAILY_QUERY_LIMIT) {
  const day = dayKey();
  const ref = db.collection("usage").doc(`${holder}_${day}`);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const used = snapshot.exists ? Number(snapshot.get("count") || 0) : 0;
    if (used >= limit) return { ok: false, quota: quotaPayload(used, limit) };
    transaction.set(ref, { holder, email: holder.startsWith("code:") ? null : holder, day, count: used + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { ok: true, ref, quota: quotaPayload(used + 1, limit) };
  });
}

// ---------- Protección contra abuso ----------
// Límite de solicitudes por IP (la IP se guarda cifrada con hash, nunca en claro).
const RATE_LIMITS = {
  session: { max: Number(process.env.RATE_SESSION_PER_15MIN || 10), windowMs: 15 * 60 * 1000 },
  chat: { max: Number(process.env.RATE_CHAT_PER_MIN || 20), windowMs: 60 * 1000 },
  waitlist: { max: Number(process.env.RATE_WAITLIST_PER_15MIN || 5), windowMs: 15 * 60 * 1000 }
};

async function rateLimited(request, kind) {
  const rule = RATE_LIMITS[kind];
  const ip = clientIp(request);
  if (!rule || !ip) return false;
  const bucket = Math.floor(Date.now() / rule.windowMs);
  const id = `${kind}_${crypto.createHash("sha256").update(ip).digest("hex").slice(0, 24)}_${bucket}`;
  const ref = db.collection("rateLimits").doc(id);
  try {
    const count = await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const next = (snapshot.exists ? Number(snapshot.get("count") || 0) : 0) + 1;
      transaction.set(ref, { count: next, expiresAt: new Date(Date.now() + rule.windowMs * 2) }, { merge: true });
      return next;
    });
    return count > rule.max;
  } catch (error) {
    console.warn("AllAIs rate limit check failed", error?.message);
    return false;
  }
}

// Firebase App Check (reCAPTCHA v3). Se activa al definir APPCHECK_SITE_KEY; se exige con APPCHECK_ENFORCE=true.
async function appCheckOk(request) {
  const token = String(request.get("x-firebase-appcheck") || "");
  if (!token) return process.env.APPCHECK_ENFORCE !== "true";
  try {
    await getAppCheck().verifyToken(token);
    return true;
  } catch {
    return process.env.APPCHECK_ENFORCE !== "true";
  }
}

// ---------- Panel de administración ----------
function adminEmails() {
  return adminEmailList();
}

async function requireAdmin(request) {
  const user = await verifyEmailUser(request);
  if (!user || !adminEmails().includes(user.email)) return null;
  return user;
}

function toIso(value) {
  if (!value) return null;
  const date = value.toDate ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// Conteo agregado que no tumba el panel si falta un índice o un campo.
async function safeCount(query) {
  try {
    const snapshot = await query.count().get();
    return snapshot.data().count;
  } catch (error) {
    console.warn("AllAIs admin count failed", error?.message);
    return null;
  }
}

// Comparativos contra el periodo anterior de igual duración y evaluación del embudo.
async function adminPeriodInsights({ days, since, sinceDay, totals }) {
  const prevSince = new Date(since.getTime() - days * 24 * 60 * 60 * 1000);
  const prevSinceDay = dayKey(prevSince);
  const courtesyTotal = freeLimitsFromEnv().courtesyTotal;
  const [prevVisitsSnap, prevUsageSnap, subsSnap, newAccounts, prevNewAccounts, freeAccounts, courtesyExhausted] = await Promise.all([
    db.collection("visits").where("at", ">=", prevSince).where("at", "<", since).select("email").limit(10000).get(),
    db.collection("usage").where("day", ">=", prevSinceDay).where("day", "<", sinceDay).select("email", "holder", "count").limit(10000).get(),
    db.collection("subscriptions").limit(2000).get(),
    safeCount(db.collection("visitors").where("firstSeen", ">=", since)),
    safeCount(db.collection("visitors").where("firstSeen", ">=", prevSince).where("firstSeen", "<", since)),
    safeCount(db.collection(FREE_USAGE_COLLECTION)),
    safeCount(db.collection(FREE_USAGE_COLLECTION).where("count", ">=", courtesyTotal))
  ]);

  let prevVisits = 0;
  const prevEmails = new Set();
  prevVisitsSnap.forEach((doc) => {
    const email = doc.get("email");
    if (isExcludedFromReport(email)) return;
    prevVisits += 1;
    if (email) prevEmails.add(email);
  });
  let prevQueries = 0;
  prevUsageSnap.forEach((doc) => {
    const u = doc.data();
    const holder = u.holder || u.email || "";
    if (isExcludedFromReport(u.email) || isExcludedFromReport(holder)) return;
    prevQueries += Number(u.count || 0);
  });

  const subs = adminInsights.summarizeSubscriptions(subsSnap.docs.map((doc) => doc.data()), isExcludedFromReport);
  const compare = adminInsights.compareTotals(
    { visits: totals.visits, uniqueEmails: totals.uniqueEmails, queries: totals.queries, newAccounts },
    { visits: prevVisits, uniqueEmails: prevEmails.size, queries: prevQueries, newAccounts: prevNewAccounts }
  );
  const funnel = { people: totals.uniqueEmails, freeAccounts, courtesyExhausted, courtesyTotal, subscriptions: subs };
  const evaluation = adminInsights.buildEvaluation({
    days,
    people: totals.uniqueEmails,
    queries: totals.queries,
    newAccounts,
    compare,
    freeAccounts,
    courtesyExhausted,
    courtesyTotal,
    subs
  });
  return { previousFrom: prevSince.toISOString(), compare, funnel, evaluation };
}

async function adminStats(days) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const sinceDay = dayKey(since);
  const [visitsSnap, usageSnap, codesSnap] = await Promise.all([
    db.collection("visits").where("at", ">=", since).orderBy("at", "desc").limit(5000).get(),
    db.collection("usage").where("day", ">=", sinceDay).limit(5000).get(),
    db.collection("promoCodes").limit(500).get()
  ]);

  const byDay = {};
  const byCountry = {};
  const byMethod = {};
  const emails = new Set();
  const recent = [];
  let visitCount = 0;
  let excludedVisits = 0;
  visitsSnap.forEach((doc) => {
    const v = doc.data();
    const at = v.at?.toDate ? v.at.toDate() : null;
    if (!at) return;
    // Las visitas del dueño (pruebas propias) no cuentan en el reporte.
    if (isExcludedFromReport(v.email)) { excludedVisits += 1; return; }
    visitCount += 1;
    const day = dayKey(at);
    byDay[day] = (byDay[day] || 0) + 1;
    const country = v.country || "Sin dato";
    byCountry[country] = (byCountry[country] || 0) + 1;
    const method = v.method || "otro";
    byMethod[method] = (byMethod[method] || 0) + 1;
    if (v.email) emails.add(v.email);
    if (recent.length < 50) recent.push({ at: at.toISOString(), email: v.email || "", code: v.code || "", method, country: v.country || "", city: v.city || "" });
  });

  const byHolder = {};
  const queriesByDay = {};
  usageSnap.forEach((doc) => {
    const u = doc.data();
    const holder = u.holder || u.email || doc.id.replace(/_\d{4}-\d{2}-\d{2}$/, "");
    if (isExcludedFromReport(u.email) || isExcludedFromReport(holder)) return;
    const count = Number(u.count || 0);
    byHolder[holder] = (byHolder[holder] || 0) + count;
    queriesByDay[u.day] = (queriesByDay[u.day] || 0) + count;
  });

  const codes = [];
  codesSnap.forEach((doc) => {
    const c = doc.data();
    codes.push({ code: doc.id, label: c.label || "", active: c.active !== false, uses: Number(c.uses || 0), maxUses: c.maxUses || null, dailyLimit: c.dailyLimit || PROMO_DEFAULT_DAILY_LIMIT, expiresAt: toIso(c.expiresAt), createdAt: toIso(c.createdAt) });
  });
  codes.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  const sortDesc = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]);
  const totals = {
    visits: visitCount,
    excludedVisits,
    uniqueEmails: emails.size,
    queries: Object.values(byHolder).reduce((sum, n) => sum + n, 0)
  };
  const insights = await adminPeriodInsights({ days, since, sinceDay, totals }).catch((error) => {
    console.warn("AllAIs admin insights failed", error?.message);
    return null;
  });
  return {
    days,
    insights,
    totals,
    visitsByDay: byDay,
    queriesByDay,
    countries: sortDesc(byCountry).slice(0, 15),
    methods: sortDesc(byMethod),
    topUsers: sortDesc(byHolder).slice(0, 20),
    recent,
    codes
  };
}

async function saveCode(body, adminUser) {
  const id = cleanCode(body.code).toUpperCase().replace(/\s+/g, "-");
  if (!/^[A-Z0-9-]{4,40}$/.test(id)) throw Object.assign(new Error("El código debe tener de 4 a 40 letras, números o guiones."), { status: 400 });
  if (id === cleanCode(process.env.NNI_ACCESS_CODE || "NNI-DEMO-2026").toUpperCase()) throw Object.assign(new Error("Ese código está reservado."), { status: 400 });
  const ref = db.collection("promoCodes").doc(id);
  const existing = await ref.get();
  const data = {
    label: cleanText(body.label, 120),
    active: body.active !== false,
    maxUses: body.maxUses ? Math.max(1, Math.floor(Number(body.maxUses))) : null,
    dailyLimit: body.dailyLimit ? Math.max(1, Math.floor(Number(body.dailyLimit))) : PROMO_DEFAULT_DAILY_LIMIT,
    expiresAt: body.expiresAt ? new Date(`${body.expiresAt}T23:59:59-06:00`) : null,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: adminUser.email
  };
  if (!existing.exists) Object.assign(data, { uses: 0, createdAt: FieldValue.serverTimestamp(), createdBy: adminUser.email });
  await ref.set(data, { merge: true });
  return id;
}

// ---------- Registro en Google Sheets (Apps Script) ----------
// SHEETS_WEBHOOK_URL se configura en functions/.env. SHEETS_WEBHOOK_TOKEN va en Secret Manager
// (firebase functions:secrets:set SHEETS_WEBHOOK_TOKEN). Si falta la URL, no se envía nada.
async function logToSheet(type, row) {
  const url = process.env.SHEETS_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: process.env.SHEETS_WEBHOOK_TOKEN || "", type, at: new Date().toISOString(), ...row }),
      signal: AbortSignal.timeout(2500),
      redirect: "follow"
    });
  } catch (error) {
    console.warn("AllAIs sheet log failed", error?.message);
  }
}

// ---------- Códigos de acceso ----------
// El código maestro (secreto NNI_ACCESS_CODE) no tiene límite. Los códigos promocionales viven en
// Firestore (promoCodes/{CODIGO}): active, maxUses, uses, expiresAt, dailyLimit, label.
function cleanCode(value) {
  return String(value || "").replace(/[^\x20-\x7E]/g, "").trim();
}

async function resolveCode(rawCode, { activate = false } = {}) {
  const code = cleanCode(rawCode);
  if (!code) return null;
  const master = process.env.NNI_ACCESS_CODE || "NNI-DEMO-2026";
  if (code === master) return { kind: "master", code: "MAESTRO", limit: null };

  const id = code.toUpperCase();
  const ref = db.collection("promoCodes").doc(id);
  const check = (data) => {
    if (!data || data.active === false) return "invalid";
    const expires = data.expiresAt?.toDate ? data.expiresAt.toDate() : (data.expiresAt ? new Date(data.expiresAt) : null);
    if (expires && expires.getTime() < Date.now()) return "expired";
    if (activate && data.maxUses && Number(data.uses || 0) >= Number(data.maxUses)) return "exhausted";
    return "";
  };

  if (!activate) {
    const snapshot = await ref.get();
    const data = snapshot.exists ? snapshot.data() : null;
    if (check(data)) return null;
    return { kind: "promo", code: id, limit: Number(data.dailyLimit || PROMO_DEFAULT_DAILY_LIMIT), label: data.label || "" };
  }

  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.exists ? snapshot.data() : null;
    const problem = check(data);
    if (problem) return { kind: "rejected", reason: problem };
    transaction.update(ref, { uses: FieldValue.increment(1), lastUsedAt: FieldValue.serverTimestamp() });
    return { kind: "promo", code: id, limit: Number(data.dailyLimit || PROMO_DEFAULT_DAILY_LIMIT), label: data.label || "" };
  });
}

// Una consulta que no llegó a entregarse se devuelve en todos los contadores
// que la registraron: el del ciclo y, si aplica, el del día.
// La resta vive en quota.js para no tener dos implementaciones del mismo descuento.
async function refundQuota(refs, units = 1) {
  await refundUsage([].concat(refs || []).filter(Boolean), FieldValue.increment, units);
}

// ---------- Generación de videos (MiniMax H3-Lite / T2V-01-Director) ----------
// API asíncrona: submit → poll hasta completar → download URL → subir a Storage.
const MINIMAX_SUBMIT_URL = "https://api.minimaxi.chat/v1/video_generation";
const MINIMAX_QUERY_URL  = "https://api.minimaxi.chat/v1/query/video_generation";
const MINIMAX_FILE_URL   = "https://api.minimaxi.chat/v1/files/retrieve";
const MINIMAX_MODEL      = process.env.MINIMAX_VIDEO_MODEL || "T2V-01-Director";
// Duración fija por generación (segundos). MiniMax cobra por segundo de video.
// MiniMax acepta duraciones de 6 o 10 segundos.
const VIDEO_DURATION_SECONDS = 6;
// Una tarea que no termina en este tiempo se da por fallida y se reembolsa.
const VIDEO_JOB_MAX_AGE_MS = 15 * 60 * 1000;

function minimaxKey() {
  const apiKey = String(process.env.MINIMAX_API_KEY || "").replace(/^\uFEFF/, "").trim();
  if (!apiKey) throw new Error("Falta configurar MINIMAX_API_KEY.");
  return apiKey;
}

// El video tarda minutos y Firebase Hosting corta las peticiones a los 60 s, así
// que la generación es asíncrona: se crea la tarea, el navegador consulta su estado
// con GET /video/status y, cuando MiniMax termina, el video se copia a Storage.
async function submitVideoTask(prompt) {
  const apiKey = minimaxKey();
  const resp = await fetch(MINIMAX_SUBMIT_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MINIMAX_MODEL, prompt: String(prompt).slice(0, 2000), duration: VIDEO_DURATION_SECONDS }),
    signal: AbortSignal.timeout(30_000)
  });
  const text = await resp.text();
  if (!resp.ok) throw new Error(`MiniMax submit ${resp.status}: ${text.slice(0, 300)}`);
  let data = {};
  try { data = JSON.parse(text); } catch { /* respuesta no JSON */ }
  const taskId = data?.task_id;
  if (!taskId) throw new Error(`MiniMax no devolvió task_id: ${text.slice(0, 300)}`);
  return String(taskId);
}

// Estado de la tarea en MiniMax: processing | success | failed.
async function queryVideoTask(taskId) {
  const apiKey = minimaxKey();
  const resp = await fetch(`${MINIMAX_QUERY_URL}?task_id=${encodeURIComponent(taskId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(20_000)
  });
  const text = await resp.text();
  if (!resp.ok) throw new Error(`MiniMax query ${resp.status}: ${text.slice(0, 300)}`);
  let data = {};
  try { data = JSON.parse(text); } catch { /* */ }
  const status = String(data?.status || "");
  if (status === "Success") return { state: "success", fileId: data.file_id, raw: status };
  if (status === "Fail") return { state: "failed", raw: text.slice(0, 300) };
  if (data?.base_resp && Number(data.base_resp.status_code) !== 0) {
    return { state: "failed", raw: text.slice(0, 300) };
  }
  return { state: "processing", raw: status || "unknown" };
}

// Guarda un video en Firebase Storage con token de descarga (URL durable).
async function saveVideoBuffer(buffer, holder, contentType = "video/mp4") {
  const bucket = getStorage().bucket(process.env.STORAGE_BUCKET || undefined);
  const safeHolder = String(holder || "anon").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  const token = crypto.randomUUID();
  const objectPath = `videos/${safeHolder}/${Date.now()}-${token.slice(0, 8)}.mp4`;
  await bucket.file(objectPath).save(buffer, {
    resumable: false,
    metadata: { contentType, metadata: { firebaseStorageDownloadTokens: token } }
  });
  return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(objectPath)}?alt=media&token=${token}`;
}

// Imagen de partida para un video: se guarda en Storage para darle al modelo una
// URL https (OpenRouter recibe los cuadros por URL). Devuelve null si no hay imagen.
const VIDEO_IMAGE_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const MAX_VIDEO_IMAGE_BYTES = 8 * 1024 * 1024;

function parseVideoImage(input) {
  if (!input) return null;
  const mimeType = String(input.mimeType || "");
  const data = String(input.data || "");
  if (!VIDEO_IMAGE_TYPES[mimeType]) throw Object.assign(new Error("Usa una imagen PNG, JPG o WEBP."), { status: 400 });
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw Object.assign(new Error("La imagen no es válida."), { status: 400 });
  const buffer = Buffer.from(data, "base64");
  if (!buffer.length || buffer.length > MAX_VIDEO_IMAGE_BYTES) throw Object.assign(new Error("La imagen debe pesar menos de 8 MB."), { status: 400 });
  return { mimeType, buffer };
}

async function saveVideoInputImage(image, holder) {
  const bucket = getStorage().bucket(process.env.STORAGE_BUCKET || undefined);
  const safeHolder = String(holder || "anon").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  const token = crypto.randomUUID();
  const objectPath = `video-inputs/${safeHolder}/${Date.now()}-${token.slice(0, 8)}.${VIDEO_IMAGE_TYPES[image.mimeType]}`;
  await bucket.file(objectPath).save(image.buffer, {
    resumable: false,
    metadata: { contentType: image.mimeType, metadata: { firebaseStorageDownloadTokens: token } }
  });
  return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(objectPath)}?alt=media&token=${token}`;
}

// ---------- Descarga de videos e imágenes generados ----------
// Los archivos viven en Firebase Storage con URL de token (otro dominio), así que el
// navegador no los descarga con <a download> ni los comparte. Este endpoint los sirve
// desde allais.nni.ai como adjunto. Solo acepta archivos de AllAIs (videos/ o images/)
// y exige el token de descarga del propio archivo, igual que la URL original.
async function streamDownload(request, response) {
  const bucket = getStorage().bucket(process.env.STORAGE_BUCKET || undefined);
  const parsed = parseOwnStorageUrl(request.query?.url, bucket.name);
  if (!parsed) {
    sendJson(response, 400, { error: "Archivo no válido." });
    return;
  }
  const file = bucket.file(parsed.objectPath);
  let metadata;
  try {
    [metadata] = await file.getMetadata();
  } catch {
    sendJson(response, 404, { error: "No encontramos ese archivo." });
    return;
  }
  const tokens = String(metadata?.metadata?.firebaseStorageDownloadTokens || "").split(",");
  if (!tokens.includes(parsed.token)) {
    sendJson(response, 404, { error: "No encontramos ese archivo." });
    return;
  }
  const isVideo = parsed.objectPath.startsWith("videos/");
  const extension = parsed.objectPath.split(".").pop();
  const filename = `AllAIs-${isVideo ? "video" : "imagen"}-${Date.now()}.${extension}`;
  response.status(200).set({
    "content-type": metadata.contentType || (isVideo ? "video/mp4" : "image/png"),
    "content-disposition": `attachment; filename="${filename}"`,
    "cache-control": "private, max-age=3600",
    ...(metadata.size ? { "content-length": String(metadata.size) } : {})
  });
  await new Promise((resolve) => {
    file.createReadStream()
      .on("error", (error) => {
        console.error("AllAIs download stream", { message: error?.message });
        if (!response.headersSent) sendJson(response, 500, { error: "No se pudo descargar." });
        else response.end();
        resolve();
      })
      .on("end", resolve)
      .pipe(response);
  });
}

// Descarga el video terminado de MiniMax y lo guarda en Firebase Storage.
async function storeVideoFile(fileId, holder) {
  const apiKey = minimaxKey();
  const fileResp = await fetch(`${MINIMAX_FILE_URL}?file_id=${encodeURIComponent(fileId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(20_000)
  });
  if (!fileResp.ok) throw new Error(`MiniMax retrieve file ${fileResp.status}`);
  const fileData = await fileResp.json();
  const downloadUrl = fileData?.file?.download_url;
  if (!downloadUrl) throw new Error("MiniMax no devolvió download_url.");

  const videoResp = await fetch(downloadUrl, { signal: AbortSignal.timeout(45_000) });
  if (!videoResp.ok) throw new Error(`Error descargando video de MiniMax: ${videoResp.status}`);
  const buffer = Buffer.from(await videoResp.arrayBuffer());
  return saveVideoBuffer(buffer, holder, "video/mp4");
}

// Devuelve los segundos consumidos de una tarea que no llegó a entregarse.
async function refundVideoJob(job) {
  if (!job?.mediaPath || !job.mediaField || !job.amount) return;
  try {
    await db.doc(job.mediaPath).set({ [job.mediaField]: FieldValue.increment(-job.amount) }, { merge: true });
  } catch (error) {
    console.warn("AllAIs video refund failed", error?.message);
  }
}

// ---------- Generación de imágenes ----------
const OPENAI_IMAGES_ENDPOINT = "https://api.openai.com/v1/images/generations";

// Genera una imagen con la API de OpenAI y la guarda en Firebase Storage con un
// token de descarga (URL durable). Devuelve la URL y el modelo usado.
async function generateImage(prompt, holder) {
  const apiKey = String(process.env.OPENAI_API_KEY || "").replace(/^﻿/, "").trim();
  if (!apiKey) throw new Error("Falta configurar OPENAI_API_KEY.");
  const model = (process.env.OPENAI_IMAGE_MODEL || "gpt-image-2").trim();
  const resp = await fetch(OPENAI_IMAGES_ENDPOINT, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, prompt: String(prompt).slice(0, 4000), size: "1024x1024", n: 1 })
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`${resp.status} ${resp.statusText}: ${text.slice(0, 300)}`);
  }
  const data = await resp.json();
  const b64 = data?.data?.[0]?.b64_json;
  if (!b64) throw new Error("La respuesta no incluyó imagen.");
  const buffer = Buffer.from(b64, "base64");
  const bucket = getStorage().bucket(process.env.STORAGE_BUCKET || undefined);
  const safeHolder = String(holder || "anon").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  const token = crypto.randomUUID();
  const objectPath = `images/${safeHolder}/${Date.now()}-${token.slice(0, 8)}.png`;
  const file = bucket.file(objectPath);
  await file.save(buffer, {
    resumable: false,
    metadata: { contentType: "image/png", metadata: { firebaseStorageDownloadTokens: token } }
  });
  const url = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(objectPath)}?alt=media&token=${token}`;
  return { url, model };
}

// Consulta a Mercado Pago usada para revalidar una suscripción guardada.
// Se carga de forma diferida para no acoplar el arranque de este módulo.
async function verifyPreapproval(preapprovalId) {
  const { fetchPreapproval } = require("./billing");
  return fetchPreapproval(preapprovalId);
}

// Mensaje y código de la respuesta 429 según el límite que se topó.
// "courtesy" = cuenta en "Cuota agotada" (free-tier.js): ya no tiene consultas gratis.
function limitError(blockedBy) {
  if (blockedBy === "monthly") return { error: "Monthly query limit reached.", code: "MONTHLY_LIMIT" };
  if (blockedBy === "courtesy") return { error: "Free quota exhausted.", code: "QUOTA_EXHAUSTED" };
  return { error: "Daily query limit reached.", code: "DAILY_LIMIT" };
}

// Derecho de uso de una cuenta: plan resuelto en el servidor a partir del uid.
async function entitlementFor(user) {
  if (isAdminEmail(user?.email)) return adminEntitlement();
  const entitlement = await resolveEntitlement({
    db,
    uid: user.uid,
    email: user.email || null,
    freeDaily: DAILY_QUERY_LIMIT,
    verifyPreapproval
  });
  // Sin suscripción: cortesía inicial y, agotada, tope diario reducido (free-tier.js).
  return applyFreeTier({ db, entitlement, email: user.email });
}

// Estado de cuota para mostrar, sin consumir.
async function accountQuota(user) {
  const entitlement = await entitlementFor(user);
  const quota = await readUsage({ db, holder: user.email, uid: user.uid, entitlement });
  const media = await readMedia({ db, uid: user.uid, entitlement });
  return { quota, plan: entitlement.planId, planName: entitlement.planName, media, courtesy: entitlement.courtesy || null };
}

// ---------- Lista de espera "Reservar mi lugar" (Tarea #6) ----------
// Captura de demanda sin cobrar: un visitante deja su correo, rol y cuánto
// pagaría. Es un fake-door ético (ALLAIS_06). No requiere sesión: la idea es
// capturar justo a quien aún no se registra.
const WAITLIST_ROLES = new Set(["investigador", "docente", "estudiante", "consultor", "empresa", "otro"]);
const WAITLIST_PRICE_RANGES = new Set(["lt_99", "99_199", "199_299", "299_399", "gt_399", "ns_nc"]);

function isValidEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  // Validación conservadora: un @, algo antes, dominio con punto. No pretende
  // cubrir todos los RFC, solo descartar basura evidente.
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254 ? email : null;
}

// Doble confirmación (double opt-in): el registro queda pendiente hasta que la
// persona abre el enlace que Firebase Authentication manda a su correo (el mismo
// servicio del acceso por correo de la app, sin depender del SMTP propio). Al
// volver a precios.html, la página envía el token verificado a /waitlist/confirm.
// Solo los confirmados van a la hoja y a campañas.
async function saveWaitlist(request) {
  const email = isValidEmail(request.body?.email);
  if (!email) {
    return { status: 400, body: { ok: false, error: "Escribe un correo válido." } };
  }
  const check = emailGuard.checkEmail(email);
  if (!check.ok) {
    return { status: 400, body: { ok: false, error: emailGuard.MESSAGES[check.reason] } };
  }
  if (request.body?.consent !== true) {
    return { status: 400, body: { ok: false, error: "Necesitamos tu consentimiento del aviso de privacidad." } };
  }
  const role = WAITLIST_ROLES.has(String(request.body?.role)) ? String(request.body.role) : "otro";
  const priceRange = WAITLIST_PRICE_RANGES.has(String(request.body?.priceRange)) ? String(request.body.priceRange) : "ns_nc";
  const client = request.body?.client || {};
  const now = FieldValue.serverTimestamp();

  // Doc id = correo en minúsculas: una entrada por persona, reenviar actualiza.
  const ref = db.collection("waitlist").doc(email);
  const existing = await ref.get();
  const alreadyVerified = existing.exists && existing.get("verified") === true;
  // createdAt solo en el primer alta: create() falla si el doc ya existe, y lo
  // ignoramos para que un reenvío no sobreescriba la fecha original.
  await ref.create({ email, createdAt: now, verified: false }).catch(() => {});
  const update = {
    email,
    role,
    priceRange,
    consentAt: now,
    updatedAt: now,
    source: cleanText(client.source || "precios", 40),
    referrer: cleanText(client.referrer),
    utm: cleanText(client.utm),
    browserLanguage: cleanText(client.language, 32)
  };
  if (alreadyVerified) {
    await ref.set(update, { merge: true });
    return { status: 200, body: { ok: true, verified: true } };
  }

  await ref.set({ ...update, verified: false }, { merge: true });
  return { status: 200, body: { ok: true, verified: false, pending: true } };
}

// La persona abrió el enlace de Firebase: su token trae email_verified, así que
// el correo es suyo. Marca el registro como verificado y recién ahí va a la hoja.
async function confirmWaitlist(user) {
  const ref = db.collection("waitlist").doc(user.email);
  const snap = await ref.get();
  const data = snap.exists ? (snap.data() || {}) : {};
  const wasVerified = data.verified === true;
  await ref.set({
    email: user.email,
    verified: true,
    verifiedAt: wasVerified ? (data.verifiedAt || FieldValue.serverTimestamp()) : FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    ...(snap.exists ? {} : { createdAt: FieldValue.serverTimestamp(), role: "otro", priceRange: "ns_nc", source: "precios" })
  }, { merge: true });
  if (!wasVerified) {
    await logToSheet("waitlist", { email: user.email, rol: data.role || "otro", rango_precio: data.priceRange || "ns_nc", idioma: data.browserLanguage || "", utm: data.utm || "", verificado: "sí" });
  }
  return { alreadyVerified: wasVerified };
}

exports.api = onRequest(runtimeOptions, async (request, response) => {
  const origin = request.get("origin");
  if (allowedOrigins.has(origin)) {
    response.set("Access-Control-Allow-Origin", origin);
    response.set("Vary", "Origin");
    response.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    response.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Firebase-AppCheck");
  }
  if (request.method === "OPTIONS") {
    response.status(204).send("");
    return;
  }
  try {
    const path = request.path.replace(/^\/api/, "") || "/";

    if (path === "/providers" && request.method === "GET") {
      sendJson(response, 200, { providers: listProviders() });
      return;
    }

    // Catálogo de modelos de OpenRouter para el selector del frontend. Devuelve
    // lista vacía si no hay clave o si OpenRouter no responde (no rompe la app).
    // El administrador (token verificado, ADMIN_EMAILS/OWNER_EMAILS) recibe el
    // catálogo completo; clientes e invitados, solo la lista curada.
    if (path === "/models/openrouter" && request.method === "GET") {
      const viewer = await verifyEmailUser(request);
      const admin = isAdminEmail(viewer?.email);
      try {
        sendJson(response, 200, { models: await openRouterCatalogFor({ admin }), plans: openRouterPlanMeta(), admin });
      } catch (error) {
        console.error("AllAIs openrouter models", { message: error?.message });
        sendJson(response, 200, { models: [], plans: openRouterPlanMeta(), admin, error: "No se pudo obtener el catálogo." });
      }
      return;
    }

    if (path === "/config" && request.method === "GET") {
      sendJson(response, 200, { appCheckSiteKey: process.env.APPCHECK_SITE_KEY || "", dailyLimit: DAILY_QUERY_LIMIT });
      return;
    }

    // ---------- Historial de conversaciones por usuario ----------
    // Persistencia por uid: el mismo usuario conserva su historial antes y
    // después de suscribirse. El navegador nunca toca Firestore directamente;
    // todo pasa por aquí con el token verificado.
    if (path === "/conversations" || path.startsWith("/conversations/")) {
      if (!(await appCheckOk(request))) {
        sendJson(response, 401, { error: "App verification failed.", code: "APP_CHECK" });
        return;
      }
      const user = await verifyEmailUser(request);
      if (!user) {
        sendJson(response, 401, { error: "Inicia sesión para guardar tu historial.", code: "UNAUTHORIZED" });
        return;
      }
      const items = db.collection("conversations").doc(user.uid).collection("items");

      // Listar (id, título y fecha) — las 50 más recientes.
      if (path === "/conversations" && request.method === "GET") {
        const snap = await items.orderBy("updatedAt", "desc").limit(50).get();
        const list = snap.docs.map((doc) => {
          const d = doc.data();
          return { id: doc.id, title: d.title || "Consulta", updatedAt: toIso(d.updatedAt) };
        });
        sendJson(response, 200, { conversations: list });
        return;
      }

      // Crear o actualizar una conversación.
      if (path === "/conversations" && request.method === "POST") {
        const title = cleanText(request.body?.title, 200) || "Consulta";
        const rawMessages = Array.isArray(request.body?.messages) ? request.body.messages : [];
        const messages = rawMessages
          .filter((m) => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string")
          .slice(-100)
          .map((m) => {
            const out = { role: m.role, content: String(m.content).slice(0, 20000), meta: cleanText(m.meta, 120) };
            if (typeof m.image === "string" && /^https:\/\//.test(m.image)) out.image = m.image.slice(0, 1000);
            if (typeof m.video === "string" && /^https:\/\//.test(m.video)) out.video = m.video.slice(0, 1000);
            return out;
          });
        if (!messages.length) {
          sendJson(response, 400, { error: "Nada que guardar." });
          return;
        }
        const now = FieldValue.serverTimestamp();
        const requestedId = cleanText(request.body?.id, 80);
        let ref;
        if (requestedId) {
          ref = items.doc(requestedId);
          await ref.set({ title, messages, updatedAt: now }, { merge: true });
        } else {
          ref = items.doc();
          await ref.set({ title, messages, createdAt: now, updatedAt: now });
        }
        // Poda: conservar solo las 50 más recientes.
        const extra = await items.orderBy("updatedAt", "desc").offset(50).limit(25).get();
        await Promise.all(extra.docs.map((doc) => doc.ref.delete()));
        sendJson(response, 200, { id: ref.id });
        return;
      }

      // Obtener o borrar una conversación por id.
      const convId = path.startsWith("/conversations/") ? path.slice("/conversations/".length) : "";
      if (convId && request.method === "GET") {
        const doc = await items.doc(convId).get();
        if (!doc.exists) { sendJson(response, 404, { error: "No encontrada." }); return; }
        const d = doc.data();
        sendJson(response, 200, { id: doc.id, title: d.title || "Consulta", messages: Array.isArray(d.messages) ? d.messages : [] });
        return;
      }
      if (convId && request.method === "DELETE") {
        await items.doc(convId).delete();
        sendJson(response, 200, { ok: true });
        return;
      }
      sendJson(response, 404, { error: "Ruta no encontrada." });
      return;
    }

    if ((path === "/session" || path === "/chat") && request.method === "POST") {
      if (!(await appCheckOk(request))) {
        sendJson(response, 401, { ok: false, error: "App verification failed.", code: "APP_CHECK" });
        return;
      }
      const limitedKind = path === "/chat" ? "chat" : (request.body?.authType === "email" ? null : "session");
      if (limitedKind && await rateLimited(request, limitedKind)) {
        sendJson(response, 429, { ok: false, error: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.", message: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.", code: "RATE_LIMIT" });
        return;
      }
    }

    if (path === "/ads-ingest" && request.method === "POST") {
      // Cifras diarias de pauta que manda el script de Google Ads (scripts/google-ads-reporte.js).
      try {
        sendJson(response, 200, await dailyReport.ingestAds({ db, body: request.body || {}, token: request.get("x-ingest-token") }));
      } catch (error) {
        sendJson(response, error.status || 500, { error: error.status ? error.message : "No se pudo guardar." });
      }
      return;
    }
    if (path.startsWith("/admin/")) {
      const adminUser = await requireAdmin(request);
      if (!adminUser) {
        sendJson(response, 403, { error: "Solo administradores." });
        return;
      }
      if (path === "/admin/stats" && request.method === "GET") {
        const days = Math.min(Math.max(Number(request.query?.days || 30), 1), 180);
        sendJson(response, 200, await adminStats(days));
        return;
      }
      if (path === "/admin/daily-report" && request.method === "POST") {
        // Envía ahora el reporte diario solo a quien lo pide (prueba desde el panel o curl).
        try {
          const result = await dailyReport.sendDailyReport({ db, to: adminUser.email });
          sendJson(response, 200, result);
        } catch (error) {
          console.error("AllAIs daily report (manual)", error);
          sendJson(response, error.status || 500, { error: error.status ? error.message : "No se pudo enviar el reporte." });
        }
        return;
      }
      if (path === "/admin/campaign" && request.method === "POST") {
        // Correos de campaña a cuentas registradas. Por defecto es simulación (dryRun).
        try {
          const body = request.body || {};
          const taken = await db.collection("subscriptions")
            .where("plan", "==", "lanzamiento").where("status", "==", "active").count().get();
          const result = await campaign.runCampaign({
            db,
            templateId: String(body.template || ""),
            dryRun: body.dryRun !== false,
            limit: body.limit,
            testTo: body.test === true ? adminUser.email : null,
            left: founderStatus(Number(taken.data().count || 0)).left,
            admins: adminEmails()
          });
          console.log("AllAIs campaign", { by: adminUser.email, template: result.template, dryRun: result.dryRun, sent: result.sent || 0, test: Boolean(result.test) });
          sendJson(response, 200, result);
        } catch (error) {
          sendJson(response, error.status || 500, { error: error.status ? error.message : "No se pudo ejecutar la campaña." });
        }
        return;
      }
      if (path === "/admin/quota-exhausted" && request.method === "GET") {
        // Cuentas en "Cuota agotada": usaron lo gratis y no han pagado.
        // Primero marca a las que ya gastaron la cortesía antes de este cambio y no
        // han vuelto a entrar (la marca automática ocurre al usar la app).
        const freeLimits = freeLimitsFromEnv();
        if (freeLimits.dailyAfter === 0) {
          const spent = await db.collection(FREE_USAGE_COLLECTION).where("count", ">=", freeLimits.courtesyTotal).limit(3000).get();
          const stamp = new Date().toISOString();
          let batch = db.batch();
          let pending = 0;
          for (const doc of spent.docs) {
            if (doc.get("quotaExhausted") !== undefined) continue;
            batch.set(doc.ref, { quotaExhausted: true, quotaExhaustedAt: stamp, quotaExhaustedReason: "cortesia" }, { merge: true });
            pending += 1;
            if (pending === 400) { await batch.commit(); batch = db.batch(); pending = 0; }
          }
          if (pending) await batch.commit();
        }
        const snap = await db.collection(FREE_USAGE_COLLECTION).where("quotaExhausted", "==", true).limit(3000).get();
        const accounts = snap.docs
          .map((doc) => ({
            email: doc.get("email") || doc.id,
            count: Number(doc.get("count") || 0),
            at: doc.get("quotaExhaustedAt") || null,
            reason: doc.get("quotaExhaustedReason") || "repite",
            lastUse: doc.get("updatedAt") || null
          }))
          .filter((a) => !isExcludedFromReport(a.email))
          .sort((a, b) => String(b.at).localeCompare(String(a.at)));
        sendJson(response, 200, { total: accounts.length, accounts });
        return;
      }
      if (path === "/admin/quota-exhausted" && request.method === "POST") {
        // Marca o desmarca a mano "Cuota agotada" en uno o varios correos.
        const body = request.body || {};
        const emails = [].concat(body.emails || body.email || [])
          .map((e) => String(e || "").trim().toLowerCase())
          .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
          .slice(0, 200);
        if (!emails.length) {
          sendJson(response, 400, { error: "Escribe al menos un correo válido." });
          return;
        }
        const exhausted = body.exhausted !== false;
        for (const email of emails) {
          await setQuotaExhausted({ db, email, exhausted, by: adminUser.email });
        }
        console.log("AllAIs quota-exhausted", { by: adminUser.email, exhausted, count: emails.length });
        sendJson(response, 200, { ok: true, exhausted, emails });
        return;
      }
      if (path === "/admin/codes" && request.method === "POST") {
        try {
          const code = await saveCode(request.body || {}, adminUser);
          sendJson(response, 200, { ok: true, code });
        } catch (error) {
          sendJson(response, error.status || 500, { error: error.message });
        }
        return;
      }
    }

    if (path === "/media/download" && request.method === "GET") {
      await streamDownload(request, response);
      return;
    }

    if (path === "/baja" && (request.method === "GET" || request.method === "POST")) {
      // Baja de correos de un clic (enlace al pie de cada correo y cabecera List-Unsubscribe).
      const done = await campaign.unsubscribe({ db, token: request.query?.u });
      response.status(200).set("Content-Type", "text/html; charset=utf-8").send(campaign.unsubscribePage(done));
      return;
    }

    if (path === "/health" && request.method === "GET") {
      sendJson(response, 200, { ok: true, service: "allais-api", version: "2026-10-15-streaming-codes-appcheck" });
      return;
    }

    // Revisa un correo antes de mandar el enlace de acceso: rechaza correos temporales o inexistentes.
    if (path === "/email-check" && request.method === "POST") {
      const check = emailGuard.checkEmail(request.body?.email);
      sendJson(response, 200, check.ok ? { ok: true } : { ok: false, reason: check.reason, error: emailGuard.MESSAGES[check.reason] });
      return;
    }

    if (path === "/waitlist/confirm" && request.method === "POST") {
      const user = await verifyEmailUser(request);
      if (!user) {
        sendJson(response, 401, { ok: false, error: "No pudimos verificar tu correo. Vuelve a pedir el enlace." });
        return;
      }
      try {
        const result = await confirmWaitlist(user);
        sendJson(response, 200, { ok: true, email: user.email, ...result });
      } catch (error) {
        console.error("AllAIs waitlist confirm error", error?.message);
        sendJson(response, 500, { ok: false, error: "No pudimos confirmar tu correo. Inténtalo de nuevo." });
      }
      return;
    }

    // Lista de espera "Reservar mi lugar" (Tarea #6). Público, sin sesión.
    if (path === "/waitlist" && request.method === "POST") {
      if (await rateLimited(request, "waitlist")) {
        sendJson(response, 429, { ok: false, error: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo." });
        return;
      }
      try {
        const result = await saveWaitlist(request);
        sendJson(response, result.status, result.body);
      } catch (error) {
        console.error("AllAIs waitlist error", error?.code || "", error?.message);
        sendJson(response, 500, { ok: false, error: "No pudimos guardar tu correo. Inténtalo de nuevo." });
      }
      return;
    }

    if (path === "/session" && request.method === "POST") {
      if (request.body?.authType === "email") {
        const user = await verifyEmailUser(request);
        if (!user) {
          sendJson(response, 401, { ok: false, message: "Invalid or expired session" });
          return;
        }
        const visit = await recordVisit({ method: user.provider, email: user.email, request, consent: request.body?.consent === true })
          .catch((error) => { console.error("AllAIs visit log failed", error?.message); return {}; });
        if (!visit.excluded) await logToSheet("visita", { email: user.email, metodo: user.provider, ...visit });
        const account = await accountQuota(user);
        sendJson(response, 200, { ok: true, authType: "email", email: user.email, ...account });
        return;
      }

      const access = await resolveCode(request.body?.accessCode, { activate: true });
      const ok = Boolean(access && access.kind !== "rejected");
      if (ok) {
        const visit = await recordVisit({ method: access.kind === "master" ? "code" : "promo", email: null, code: access.code, request })
          .catch((error) => { console.error("AllAIs visit log failed", error?.message); return {}; });
        await logToSheet("visita", { email: "", metodo: access.kind === "master" ? "código maestro" : "código promocional", codigo: access.code, ...visit });
      }
      const reasons = { expired: "Este código ya caducó.", exhausted: "Este código ya alcanzó su número de usos." };
      sendJson(response, ok ? 200 : 401, {
        ok,
        message: ok ? "Access granted" : (reasons[access?.reason] || "Invalid access code"),
        ...(ok && access.limit ? { quota: await readQuota(`code:${access.code}`, access.limit) } : {})
      });
      return;
    }

    // Generación de imágenes: genera con OpenAI, guarda en Storage y devuelve la URL.
    if (path === "/image" && request.method === "POST") {
      if (!(await appCheckOk(request))) {
        sendJson(response, 401, { error: "App verification failed.", code: "APP_CHECK" });
        return;
      }
      if (await rateLimited(request, "chat")) {
        sendJson(response, 429, { error: "Demasiados intentos. Espera unos minutos.", code: "RATE_LIMIT" });
        return;
      }
      // Las imágenes son una prestación de plan: requieren cuenta con suscripción.
      const emailUser = await verifyEmailUser(request);
      if (!emailUser) {
        sendJson(response, 401, { error: "Inicia sesión para generar imágenes.", code: "UNAUTHORIZED" });
        return;
      }
      const prompt = String(request.body?.prompt || "").trim();
      if (!prompt) {
        sendJson(response, 400, { error: "Describe la imagen que quieres generar." });
        return;
      }

      // Cuota de imágenes: bolsa mensual del plan (una imagen = 1).
      const entitlement = await entitlementFor(emailUser);
      const consumed = await consumeMedia({ db, uid: emailUser.uid, entitlement, kind: "image", amount: 1 });
      if (!consumed.ok) {
        const upgrade = consumed.reason === "not_in_plan" || consumed.reason === "no_cycle";
        sendJson(response, upgrade ? 403 : 429, {
          error: upgrade
            ? "La generación de imágenes está disponible desde el plan Esencial."
            : "Agotaste tus imágenes de este mes. Mejora de plan o espera al siguiente ciclo.",
          code: upgrade ? "MEDIA_PLAN" : "MEDIA_LIMIT",
          plan: entitlement.planId,
          media: { images: { limit: consumed.limit, used: consumed.used, remaining: consumed.remaining } }
        });
        return;
      }

      try {
        const { url, model } = await generateImage(prompt, emailUser.uid);
        sendJson(response, 200, {
          url, model,
          media: { images: { limit: consumed.limit, used: consumed.used, remaining: consumed.remaining } }
        });
        await logToSheet("imagen", { email: emailUser.email, modelo: model, resultado: "ok", restantes: consumed.remaining });
      } catch (error) {
        // Reembolsa el crédito de imagen consumido.
        if (consumed.ref) await consumed.ref.set({ [consumed.field]: FieldValue.increment(-consumed.amount) }, { merge: true });
        console.error("AllAIs image error", { message: error?.message });
        sendJson(response, 502, { error: "No se pudo generar la imagen. Intenta de nuevo." });
        await logToSheet("imagen", { email: emailUser.email, resultado: "error", detalle: cleanText(error?.message, 200) });
      }
      return;
    }

    // Modelos de video con el acceso calculado para el usuario (candado por plan).
    if (path === "/models/video" && request.method === "GET") {
      const emailUser = await verifyEmailUser(request);
      const entitlement = emailUser ? await entitlementFor(emailUser) : { source: "free", videoSeconds: 0 };
      const models = await videoModels.allVideoModels(MINIMAX_MODEL);
      sendJson(response, 200, {
        models: videoModels.catalogFor(models, entitlement),
        defaultModel: models[0]?.id || null
      });
      return;
    }

    if (path === "/video/status" && request.method === "GET") {
      const emailUser = await verifyEmailUser(request);
      if (!emailUser) {
        sendJson(response, 401, { error: "Inicia sesión para ver tu video.", code: "UNAUTHORIZED" });
        return;
      }
      const taskId = String(request.query?.taskId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
      const ref = taskId ? db.collection("videoJobs").doc(taskId) : null;
      const snap = ref ? await ref.get() : null;
      if (!snap || !snap.exists || snap.get("uid") !== emailUser.uid) {
        sendJson(response, 404, { error: "No encontramos ese video." });
        return;
      }
      const job = snap.data();
      if (job.status === "done") {
        sendJson(response, 200, { status: "done", url: job.url, model: job.modelName || job.model, durationSeconds: job.durationSeconds });
        return;
      }
      if (job.status === "failed") {
        sendJson(response, 200, { status: "failed", error: "No se pudo generar el video. Intenta de nuevo." });
        return;
      }
      if (job.status === "finalizing") {
        sendJson(response, 200, { status: "processing" });
        return;
      }

      const fail = async (detail) => {
        await ref.set({ status: "failed", detail: cleanText(detail, 300), updatedAt: new Date().toISOString() }, { merge: true });
        await refundVideoJob(job);
        console.error("AllAIs video error", { message: detail, taskId });
        await logToSheet("video", { email: emailUser.email, resultado: "error", detalle: cleanText(detail, 200) });
        sendJson(response, 200, { status: "failed", error: "No se pudo generar el video. Intenta de nuevo." });
      };

      try {
        const provider = job.provider || "minimax";
        const providerJobId = job.providerJobId || taskId;
        const result = provider === "openrouter"
          ? await videoModels.queryOpenRouterVideo(providerJobId)
          : await queryVideoTask(providerJobId);
        if (result.state === "failed") { await fail(`MiniMax falló: ${result.raw}`); return; }
        if (result.state === "processing") {
          const age = Date.now() - new Date(job.createdAt).getTime();
          if (age > VIDEO_JOB_MAX_AGE_MS) { await fail(`Tiempo agotado; último estado MiniMax: ${result.raw}`); return; }
          sendJson(response, 200, { status: "processing", stage: result.raw });
          return;
        }
        // success: solo una consulta copia el archivo a Storage.
        const claimed = await db.runTransaction(async (tx) => {
          const fresh = await tx.get(ref);
          if (fresh.get("status") !== "processing") return false;
          tx.set(ref, { status: "finalizing", updatedAt: new Date().toISOString() }, { merge: true });
          return true;
        });
        if (!claimed) { sendJson(response, 200, { status: "processing" }); return; }
        let url;
        if (provider === "openrouter") {
          const { buffer, contentType } = await videoModels.downloadOpenRouterVideo(providerJobId);
          url = await saveVideoBuffer(buffer, emailUser.uid, contentType);
        } else {
          url = await storeVideoFile(result.fileId, emailUser.uid);
        }
        await ref.set({ status: "done", url, cost: result.cost ?? null, updatedAt: new Date().toISOString() }, { merge: true });
        await logToSheet("video", { email: emailUser.email, modelo: job.model, resultado: "ok", segundos: job.durationSeconds });
        sendJson(response, 200, { status: "done", url, model: job.modelName || job.model, durationSeconds: job.durationSeconds });
      } catch (error) {
        // Error de red al consultar: se reintenta en la siguiente consulta, salvo
        // que el archivo ya se estuviera copiando, en cuyo caso se libera.
        console.error("AllAIs video status error", { message: error?.message, taskId });
        const age = Date.now() - new Date(job.createdAt).getTime();
        if (age > VIDEO_JOB_MAX_AGE_MS) { await fail(`Tiempo agotado: ${error?.message}`); return; }
        await ref.set({ status: "processing" }, { merge: true }).catch(() => {});
        sendJson(response, 200, { status: "processing" });
      }
      return;
    }

    if (path === "/video" && request.method === "POST") {
      if (!(await appCheckOk(request))) {
        sendJson(response, 401, { error: "App verification failed.", code: "APP_CHECK" });
        return;
      }
      if (await rateLimited(request, "chat")) {
        sendJson(response, 429, { error: "Demasiados intentos. Espera unos minutos.", code: "RATE_LIMIT" });
        return;
      }
      const emailUser = await verifyEmailUser(request);
      if (!emailUser) {
        sendJson(response, 401, { error: "Inicia sesión para generar videos.", code: "UNAUTHORIZED" });
        return;
      }
      let image;
      try {
        image = parseVideoImage(request.body?.image);
      } catch (error) {
        sendJson(response, error.status || 400, { error: error.message, code: "VIDEO_IMAGE_INVALID" });
        return;
      }
      // Con imagen, el texto es opcional: por defecto se anima la imagen tal cual.
      const prompt = String(request.body?.prompt || "").trim()
        || (image ? "Anima esta imagen con un movimiento natural y cinematográfico, conservando su composición." : "");
      if (!prompt) {
        sendJson(response, 400, { error: "Describe el video que quieres generar." });
        return;
      }

      // Modelo de video: MiniMax o uno de OpenRouter, según el plan.
      const entitlement = await entitlementFor(emailUser);
      const requestedModel = String(request.body?.videoModel || videoModels.MINIMAX_ID).slice(0, 120);
      const catalog = await videoModels.allVideoModels(MINIMAX_MODEL);
      const videoModel = catalog.find((m) => m.id === requestedModel);
      if (!videoModel) {
        sendJson(response, 400, { error: "Ese modelo de video no está disponible.", code: "VIDEO_MODEL_UNKNOWN" });
        return;
      }
      if (image && !videoModels.acceptsImage(videoModel)) {
        sendJson(response, 400, {
          error: "Este modelo de video no parte de una imagen. Elige uno marcado con «acepta imagen».",
          code: "VIDEO_IMAGE_UNSUPPORTED"
        });
        return;
      }
      const access = videoModels.videoModelAccess(videoModel, entitlement);
      if (!access.allowed && access.reason !== "not_in_plan") {
        sendJson(response, 403, {
          error: access.requiredPlan
            ? "Este modelo de video requiere un plan superior. Elige otro modelo o mejora tu plan."
            : "Este modelo de video no está incluido en los planes.",
          code: "VIDEO_MODEL_PLAN",
          requiredPlan: access.requiredPlan || null,
          plan: entitlement.planId
        });
        return;
      }
      const videoSeconds = videoModel.provider === "openrouter" ? videoModels.pickDuration(videoModel) : VIDEO_DURATION_SECONDS;

      // Cuota de video: bolsa mensual del plan medida en segundos.
      const consumed = await consumeMedia({ db, uid: emailUser.uid, entitlement, kind: "video", amount: videoSeconds });
      if (!consumed.ok) {
        const upgrade = consumed.reason === "not_in_plan" || consumed.reason === "no_cycle";
        sendJson(response, upgrade ? 403 : 429, {
          error: upgrade
            ? "La generación de videos está disponible desde el plan Esencial."
            : `Agotaste tus segundos de video este mes (${consumed.limit}s). Mejora de plan o espera al siguiente ciclo.`,
          code: upgrade ? "MEDIA_PLAN" : "MEDIA_LIMIT",
          plan: entitlement.planId,
          media: { video: { limit: consumed.limit, used: consumed.used, remaining: consumed.remaining } }
        });
        return;
      }

      try {
        let providerJobId;
        if (videoModel.provider === "openrouter") {
          const imageUrl = image ? await saveVideoInputImage(image, emailUser.uid) : null;
          ({ jobId: providerJobId } = await videoModels.submitOpenRouterVideo(videoModel, prompt, imageUrl));
        } else {
          providerJobId = await submitVideoTask(prompt);
        }
        const taskId = crypto.randomUUID();
        await db.collection("videoJobs").doc(taskId).set({
          uid: emailUser.uid,
          email: emailUser.email,
          status: "processing",
          provider: videoModel.provider,
          providerJobId,
          model: videoModel.provider === "openrouter" ? videoModel.id : MINIMAX_MODEL,
          modelName: videoModel.name,
          durationSeconds: videoSeconds,
          fromImage: Boolean(image),
          mediaPath: consumed.ref ? consumed.ref.path : null,
          mediaField: consumed.field || null,
          amount: consumed.amount || 0,
          createdAt: new Date().toISOString()
        });
        sendJson(response, 202, {
          taskId,
          status: "processing",
          model: videoModel.name,
          media: { video: { limit: consumed.limit, used: consumed.used, remaining: consumed.remaining } }
        });
      } catch (error) {
        if (consumed.ref) await consumed.ref.set({ [consumed.field]: FieldValue.increment(-consumed.amount) }, { merge: true });
        console.error("AllAIs video error", { message: error?.message });
        sendJson(response, 502, { error: "No se pudo iniciar el video. Intenta de nuevo." });
        await logToSheet("video", { email: emailUser.email, resultado: "error", detalle: cleanText(error?.message, 200) });
      }
      return;
    }

    if (path === "/chat" && request.method === "POST") {
      const emailUser = await verifyEmailUser(request);
      const codeAccess = emailUser ? null : await resolveCode(request.body?.accessCode);
      if (!emailUser && !codeAccess) {
        sendJson(response, 401, { error: "Unauthorized", code: "UNAUTHORIZED" });
        return;
      }

      const prompt = String(request.body?.prompt || "").trim();
      const provider = String(request.body?.provider || "openai");
      const system = String(request.body?.system || "").trim();
      const temperature = Math.min(Math.max(Number(request.body?.temperature ?? 0.4), 0), 1.2);
      const history = Array.isArray(request.body?.history) ? request.body.history.slice(-30) : [];
      const attachments = Array.isArray(request.body?.attachments) ? request.body.attachments : [];
      const attachmentError = validateAttachments(attachments);
      if (attachmentError) {
        sendJson(response, 413, { error: attachmentError });
        return;
      }
      const webSearch = request.body?.webSearch === true;
      const documentRequest = request.body?.documentRequest === true;
      const documentTransform = request.body?.documentTransform === true;

      if (!prompt) {
        sendJson(response, 400, { error: "Prompt is required." });
        return;
      }

      // Modelo opcional por petición: lo honra el proveedor openrouter (formato
      // proveedor/modelo). Los demás proveedores usan su modelo fijo e ignoran esto.
      const model = typeof request.body?.model === "string" ? request.body.model.trim().slice(0, 120) : "";

      // El plan se resuelve en el servidor a partir del uid del token: nunca se
      // toma de la petición, porque el navegador podría declarar cualquier plan.
      const entitlement = emailUser ? await entitlementFor(emailUser) : null;

      // Gate de modelo OpenRouter por plan: protege la cuota de los modelos premium.
      // Se bloquea antes de consumir cuota si el modelo excede el nivel del plan.
      if (provider === "openrouter" && model) {
        const gate = await openRouterModelAllowed(model, entitlement?.planId || null, {
          admin: entitlement?.source === "admin"
        });
        if (!gate.allowed && gate.adminOnly) {
          sendJson(response, 403, {
            error: "Este modelo no está disponible en AllAIs. Elige uno de la lista.",
            code: "MODEL_NOT_AVAILABLE"
          });
          return;
        }
        if (!gate.allowed) {
          sendJson(response, 403, {
            error: "Este modelo requiere un plan superior. Elige otro modelo o mejora tu plan.",
            code: "MODEL_PLAN",
            requiredPlan: gate.requiredPlan,
            tier: gate.tier
          });
          return;
        }
      }

      // El código maestro no tiene límite; las cuentas y los códigos promocionales sí.
      // La cuenta con suscripción usa el cupo de su plan.
      let quotaRef = [];
      let quota = null;
      if (emailUser) {
        const consumed = await consumeUsage({
          db,
          holder: emailUser.email,
          uid: emailUser.uid,
          entitlement
        });
        if (!consumed.ok) {
          sendJson(response, 429, {
            error: limitError(consumed.blockedBy).error,
            code: limitError(consumed.blockedBy).code,
            plan: entitlement.planId,
            quota: consumed.quota
          });
          return;
        }
        quotaRef = consumed.refs;
        quota = consumed.quota;
      } else if (codeAccess.limit) {
        const consumed = await consumeQuota(`code:${codeAccess.code}`, codeAccess.limit);
        if (!consumed.ok) {
          sendJson(response, 429, { error: "Daily query limit reached.", code: "DAILY_LIMIT", quota: consumed.quota });
          return;
        }
        quotaRef = [consumed.ref];
        quota = consumed.quota;
      }

      const startedAt = Date.now();
      const payload = { prompt, system, temperature, history, documentRequest, documentTransform, webSearch, attachments, model };

      // Respuesta en tiempo real: líneas JSON (NDJSON) con fragmentos de texto y un cierre con metadatos.
      if (request.body?.stream === true) {
        response.status(200).set({
          "content-type": "application/x-ndjson; charset=utf-8",
          "cache-control": "no-store",
          "x-accel-buffering": "no"
        });
        if (typeof response.flushHeaders === "function") response.flushHeaders();
        const writeLine = (event) => response.write(`${JSON.stringify(event)}\n`);
        let streamed = false;
        try {
          const result = await callProvider(provider, {
            ...payload,
            onDelta: (text) => {
              streamed = true;
              writeLine({ t: "delta", text });
            }
          });
          if (!streamed && result.text) writeLine({ t: "delta", text: result.text });
          writeLine({ t: "done", provider, model: result.rawModel, answer: result.text, sources: result.sources || [], elapsedMs: Date.now() - startedAt, ...(quota ? { quota } : {}) });
          await logToSheet("consulta", { email: emailUser?.email || "", codigo: codeAccess?.code || "", modelo: provider, resultado: "ok", restantes: quota ? quota.remaining : "" });
        } catch (error) {
          console.error("AllAIs stream error", { provider, message: error?.message });
          await refundQuota(quotaRef);
          if (quota) quota.remaining += 1;
          writeLine({ t: "error", error: error?.message || "No se pudo completar la consulta.", ...(quota ? { quota } : {}) });
          await logToSheet("consulta", { email: emailUser?.email || "", codigo: codeAccess?.code || "", modelo: provider, resultado: "error", detalle: cleanText(error?.message, 200) });
        }
        response.end();
        return;
      }

      let result;
      try {
        result = await callProvider(provider, payload);
      } catch (error) {
        await refundQuota(quotaRef);
        await logToSheet("consulta", { email: emailUser?.email || "", codigo: codeAccess?.code || "", modelo: provider, resultado: "error", detalle: cleanText(error?.message, 200) });
        throw error;
      }
      await logToSheet("consulta", { email: emailUser?.email || "", codigo: codeAccess?.code || "", modelo: provider, resultado: "ok", restantes: quota ? quota.remaining : "" });

      sendJson(response, 200, {
        provider,
        model: result.rawModel,
        answer: result.text,
        sources: result.sources || [],
        usage: result.usage,
        elapsedMs: Date.now() - startedAt,
        ...(quota ? { quota } : {})
      });
      return;
    }

    // ---------- Comparación multi-modelo (Tarea #9) ----------
    // Un prompt a 2-4 modelos a la vez. Respuesta NDJSON multiplexada por
    // `provider`: el frontend demultiplexa las columnas. Consume una consulta
    // de cuota por modelo. Solo para cuentas (email): comparar es premium y la
    // cuota por unidades vive en la ruta de cuentas.
    if (path === "/compare" && request.method === "POST") {
      if (!(await appCheckOk(request))) {
        sendJson(response, 401, { error: "App verification failed.", code: "APP_CHECK" });
        return;
      }
      if (await rateLimited(request, "chat")) {
        sendJson(response, 429, { error: "Demasiados intentos. Espera unos minutos.", code: "RATE_LIMIT" });
        return;
      }

      const emailUser = await verifyEmailUser(request);
      if (!emailUser) {
        sendJson(response, 401, { error: "Inicia sesión para comparar varios modelos.", code: "UNAUTHORIZED" });
        return;
      }

      const prompt = String(request.body?.prompt || "").trim();
      if (!prompt) {
        sendJson(response, 400, { error: "Prompt is required." });
        return;
      }

      const available = new Set(listProviders().map((p) => p.id));
      const requested = Array.isArray(request.body?.providers) ? request.body.providers.map(String) : [];
      // Lista blanca + sin duplicados + máximo 4.
      const providerIds = [...new Set(requested.filter((id) => available.has(id)))].slice(0, 4);
      if (providerIds.length < 2) {
        sendJson(response, 400, { error: "Elige al menos 2 modelos para comparar.", code: "COMPARE_MIN" });
        return;
      }

      const system = String(request.body?.system || "").trim();
      const temperature = Math.min(Math.max(Number(request.body?.temperature ?? 0.4), 0), 1.2);
      const history = Array.isArray(request.body?.history) ? request.body.history.slice(-30) : [];
      const attachments = Array.isArray(request.body?.attachments) ? request.body.attachments : [];
      const attachmentError = validateAttachments(attachments);
      if (attachmentError) {
        sendJson(response, 413, { error: attachmentError });
        return;
      }
      const webSearch = request.body?.webSearch === true;

      // Cuota: una consulta por modelo. Se consume de golpe (units = n) y se
      // devuelve lo correspondiente a los modelos que fallen.
      const entitlement = await entitlementFor(emailUser);
      const consumed = await consumeUsage({
        db,
        holder: emailUser.email,
        uid: emailUser.uid,
        entitlement,
        units: providerIds.length
      });
      if (!consumed.ok) {
        sendJson(response, 429, {
          error: limitError(consumed.blockedBy).error,
          code: limitError(consumed.blockedBy).code,
          needed: providerIds.length,
          plan: entitlement.planId,
          quota: consumed.quota
        });
        return;
      }

      // Stream NDJSON multiplexado. response.write serializa las escrituras, así
      // que los deltas de los distintos modelos se intercalan de forma segura;
      // cada línea lleva su `provider` para que el frontend arme las columnas.
      response.status(200).set({
        "content-type": "application/x-ndjson; charset=utf-8",
        "cache-control": "no-store",
        "x-accel-buffering": "no"
      });
      if (typeof response.flushHeaders === "function") response.flushHeaders();
      const writeLine = (event) => response.write(`${JSON.stringify(event)}\n`);

      writeLine({ t: "start", providers: providerIds, quota: consumed.quota });

      const basePayload = { prompt, system, temperature, history, webSearch, attachments };
      let failed = 0;
      await Promise.allSettled(providerIds.map(async (pid) => {
        const startedAt = Date.now();
        let streamed = false;
        try {
          const result = await callProvider(pid, {
            ...basePayload,
            onDelta: (text) => { streamed = true; writeLine({ t: "delta", provider: pid, text }); }
          });
          if (!streamed && result.text) writeLine({ t: "delta", provider: pid, text: result.text });
          writeLine({
            t: "done",
            provider: pid,
            answer: result.text,
            model: result.rawModel,
            sources: result.sources || [],
            elapsedMs: Date.now() - startedAt
          });
          await logToSheet("comparacion", { email: emailUser.email, modelo: pid, resultado: "ok" });
        } catch (error) {
          failed += 1;
          console.error("AllAIs compare error", { provider: pid, message: error?.message });
          writeLine({ t: "error", provider: pid, error: error?.message || "No se pudo completar la consulta." });
          await logToSheet("comparacion", { email: emailUser.email, modelo: pid, resultado: "error", detalle: cleanText(error?.message, 200) });
        }
      }));

      // Devuelve la cuota de los modelos que fallaron.
      let finalQuota = consumed.quota;
      if (failed > 0 && consumed.refs.length) {
        await refundQuota(consumed.refs, failed);
        if (finalQuota) finalQuota.remaining = Math.min((finalQuota.remaining || 0) + failed, finalQuota.limit || Infinity);
      }

      writeLine({ t: "all_done", failed, total: providerIds.length, ...(finalQuota ? { quota: finalQuota } : {}) });
      response.end();
      return;
    }

    // ---------- Consolidar respuestas de una comparación (Tarea #9, fase 4) ----------
    // Toma las N respuestas de una comparación y pide a Claude una síntesis
    // crítica. Es el momento "wow": una decisión a partir de varias opiniones.
    // Consume 1 consulta de cuota (es una llamada más, a Claude).
    if (path === "/consolidate" && request.method === "POST") {
      if (!(await appCheckOk(request))) {
        sendJson(response, 401, { error: "App verification failed.", code: "APP_CHECK" });
        return;
      }
      const emailUser = await verifyEmailUser(request);
      if (!emailUser) {
        sendJson(response, 401, { error: "Inicia sesión para consolidar.", code: "UNAUTHORIZED" });
        return;
      }
      const basePrompt = String(request.body?.prompt || "").trim();
      const answers = Array.isArray(request.body?.answers) ? request.body.answers : [];
      const clean = answers
        .map((a) => ({ provider: cleanText(a?.provider, 40), text: String(a?.text || "").trim() }))
        .filter((a) => a.provider && a.text)
        .slice(0, 4);
      if (clean.length < 2) {
        sendJson(response, 400, { error: "Se necesitan al menos 2 respuestas para consolidar." });
        return;
      }

      const entitlement = await entitlementFor(emailUser);
      const consumed = await consumeUsage({ db, holder: emailUser.email, uid: emailUser.uid, entitlement });
      if (!consumed.ok) {
        sendJson(response, 429, {
          error: limitError(consumed.blockedBy).error,
          code: limitError(consumed.blockedBy).code,
          quota: consumed.quota
        });
        return;
      }

      const PROVIDER_NAMES = { openai: "ChatGPT", claude: "Claude", gemini: "Gemini", deepseek: "DeepSeek", qwen: "Qwen", openrouter: "OpenRouter" };
      const bloques = clean
        .map((a, i) => `--- Respuesta ${i + 1} (${PROVIDER_NAMES[a.provider] || a.provider}) ---\n${a.text}`)
        .join("\n\n");
      const system = "Eres un analista crítico y neutral. El usuario hizo una misma pregunta a varios modelos de IA y te entrega sus respuestas. Tu tarea es ayudarle a decidir, no repetir. Entrega: (1) lo esencial en que coinciden, (2) las diferencias relevantes y quién aporta qué, (3) señales de calidad o posibles errores en cada respuesta si los hay, y (4) una recomendación final clara sobre cómo combinarlas o cuál seguir. Sé conciso, honesto y útil. Usa Markdown con encabezados breves. No inventes contenido que no esté en las respuestas.";
      const consolidationPrompt = `Pregunta original:\n${basePrompt}\n\nRespuestas de los modelos:\n\n${bloques}\n\nSintetiza y recomienda según las instrucciones.`;

      response.status(200).set({
        "content-type": "application/x-ndjson; charset=utf-8",
        "cache-control": "no-store",
        "x-accel-buffering": "no"
      });
      if (typeof response.flushHeaders === "function") response.flushHeaders();
      const writeLine = (event) => response.write(`${JSON.stringify(event)}\n`);

      const startedAt = Date.now();
      let streamed = false;
      try {
        const result = await callProvider("claude", {
          prompt: consolidationPrompt,
          system,
          temperature: 0.3,
          history: [],
          onDelta: (text) => { streamed = true; writeLine({ t: "delta", text }); }
        });
        if (!streamed && result.text) writeLine({ t: "delta", text: result.text });
        writeLine({ t: "done", answer: result.text, elapsedMs: Date.now() - startedAt, quota: consumed.quota });
        await logToSheet("consolidacion", { email: emailUser.email, modelos: clean.map((a) => a.provider).join(","), resultado: "ok" });
      } catch (error) {
        await refundQuota(consumed.refs);
        console.error("AllAIs consolidate error", { message: error?.message });
        writeLine({ t: "error", error: error?.message || "No se pudo consolidar." });
      }
      response.end();
      return;
    }

    sendJson(response, 404, { error: "API route not found." });
  } catch (error) {
    console.error("AllAIs API error", {
      message: error?.message,
      stack: error?.stack,
      path: request.path,
      method: request.method
    });
    sendJson(response, 500, {
      error: error?.message || "Unexpected server error.",
      code: "ALLAIS_API_ERROR"
    });
  }
});




// redeploy qwen secret refresh
// qwen secret refresh

// force qwen redeploy 2026-10-04

// force qwen turbo model 2026-10-04

// force qwen flash model 2026-10-04

// force qwen streaming 2026-10-04

// Cobros con Mercado Pago (módulo independiente).
exports.billing = require("./billing").billing;

// Reporte diario por correo (visitas, conteo general, pauta y redes), 8:00 CDMX.
// Destinatarios en DAILY_REPORT_TO; credenciales opcionales en functions/.env
// (ver functions/daily-report.js). Deploy: --only "functions:dailyReport".
exports.dailyReport = onSchedule({
  schedule: "0 8 * * *",
  timeZone: "America/Mexico_City",
  region: "us-central1",
  timeoutSeconds: 120,
  retryCount: 1
}, async () => {
  const result = await dailyReport.sendDailyReport({ db });
  console.log("AllAIs daily report", result);
});

// Seguimiento de pagos: confirma pagos únicos pendientes, escribe a quien no terminó y
// recuerda renovar (functions/payment-followup.js). Deploy: --only "functions:paymentFollowUp".
exports.paymentFollowUp = onSchedule({
  schedule: "every 10 minutes",
  timeZone: "America/Mexico_City",
  region: "us-central1",
  timeoutSeconds: 300,
  maxInstances: 1,
  secrets: ["MERCADOPAGO_ACCESS_TOKEN", "PAYPAL_CLIENT_ID", "PAYPAL_CLIENT_SECRET"]
}, async () => {
  console.log("AllAIs payment follow-up", await require("./billing").runPaymentFollowUps());
});
