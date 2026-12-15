// Aviso inmediato a Felipe por WhatsApp cuando alguien pulsa "pagar" una suscripción.
//
// Se dispara justo después de crear la suscripción pendiente (Mercado Pago o
// PayPal), antes de que el usuario llegue al checkout. Así Felipe puede
// contactarlo de inmediato, aunque abandone el pago (casi todos lo han hecho).
//
// Mismo mecanismo que el aviso «familia lista» de Decroly y el aviso de comprador
// de Z-IA: una plantilla de WhatsApp aprobada por Meta (categoría utilidad), enviada
// por la API oficial desde un número de WhatsApp Business al WhatsApp personal de
// Felipe. Sin intermediarios. Además, copia por correo con el SMTP de las campañas.
//
// Configuración (functions/.env, que no se sube a GitHub; cada canal se activa solo):
//   WhatsApp: AVISO_PAGO_WA (destinos 521..., separados por coma), WA_PHONE_NUMBER_ID
//     (el número que envía), WA_TOKEN (token permanente de la app de Meta),
//     AVISO_PAGO_PLANTILLA (por defecto aviso_interesado_allais), AVISO_PAGO_IDIOMA (es_MX).
//   Correo: SMTP_HOST, SMTP_USER, SMTP_PASS a LEAD_ALERT_EMAIL_TO (por defecto, ADMIN_EMAILS).
//
// Nunca lanza errores ni retrasa el checkout más de LEAD_ALERT_TIMEOUT_MS: un
// fallo del aviso no debe impedir que el cliente pague.
// Un mismo usuario solo genera un aviso cada LEAD_ALERT_COOLDOWN_HOURS (6 h).
// Las cuentas del dueño no generan aviso, salvo con LEAD_ALERT_INCLUDE_OWNER=true (para probar).

const { TZ_OFFSET_HOURS } = require("./plans");
const { adminEmails, isExcludedFromReport } = require("./admins");

const DEFAULT_COOLDOWN_HOURS = 6;
const DEFAULT_TIMEOUT_MS = 8000;

function splitList(value) {
  return String(value || "").split(/[\s,;]+/).map((item) => item.trim()).filter(Boolean);
}

function waRecipients(env = process.env) {
  return [...new Set(String(env.AVISO_PAGO_WA || "").split(/[,;]+/).map((n) => n.replace(/\D/g, "")).filter((n) => /^\d{10,15}$/.test(n)))];
}

function emailRecipients(env = process.env) {
  const valid = (list) => list.map((e) => String(e).toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  const list = valid(splitList(env.LEAD_ALERT_EMAIL_TO));
  return [...new Set(list.length ? list : valid([...adminEmails(env)]))];
}

function isWhatsAppConfigured(env = process.env) {
  return Boolean(env.WA_TOKEN && env.WA_PHONE_NUMBER_ID && waRecipients(env).length);
}

function isEmailConfigured(env = process.env) {
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && emailRecipients(env).length);
}

// Hora de Ciudad de México (UTC-6 fijo), p. ej. "14-dic 23:18".
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
function cdmxStamp(date) {
  const d = new Date(date.getTime() - TZ_OFFSET_HOURS * 3600 * 1000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]} ${hh}:${mm}`;
}

function gatewayLabel(gateway) {
  return gateway === "paypal" ? "PayPal" : "Mercado Pago";
}

function planLabel(plan) {
  return String(plan?.label || plan?.id || "plan").replace(/^AllAIs\s*·\s*/, "");
}

// Meta rechaza saltos de línea, tabuladores y más de 4 espacios seguidos en una variable.
function cleanParam(value, max = 120) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max) || "-";
}

/** Arma las variables de la plantilla y el correo. Lógica pura. */
function buildLeadAlert({ email, name, phone, plan, gateway, trialType, at = new Date() }) {
  const price = plan?.amount ? ` $${plan.amount}` : "";
  const founder = trialType === "founder" ? " (fundador)" : "";
  const stamp = cdmxStamp(at);
  const params = {
    nombre: cleanParam(name || "Sin nombre en su cuenta de Google", 60),
    correo: cleanParam(email, 120),
    plan: cleanParam(`${planLabel(plan)}${price} MXN/mes${founder}`, 80),
    detalle: cleanParam(`${gatewayLabel(gateway)}, ${stamp} (hora CDMX)${phone ? `, tel. ${phone}` : ""}`, 120)
  };
  const subject = `💳 Interesado en pagar AllAIs: ${name || email}`;
  const text = [
    "Alguien acaba de pulsar «pagar» en AllAIs y fue enviado al checkout.",
    "",
    `Nombre: ${name || "(sin nombre en su cuenta de Google)"}`,
    `Correo: ${email}`,
    `Teléfono: ${phone || "(no registrado)"}`,
    `Plan: ${planLabel(plan)}${price} MXN/mes${founder}`,
    `Pasarela: ${gatewayLabel(gateway)}`,
    `Hora (CDMX): ${stamp}`,
    "",
    "Si no completa el pago en unos minutos, escríbele: casi todos los que llegan al checkout lo abandonan.",
    `Responder: mailto:${email}`
  ].join("\n");
  return { params, subject, text };
}

// Plantilla con variables con nombre ({{nombre}}), igual que en Decroly.
function templateBody({ to, template, language, params }) {
  return {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: template,
      language: { code: language },
      components: [{
        type: "body",
        parameters: Object.entries(params).map(([k, v]) => ({ type: "text", parameter_name: k, text: String(v) }))
      }]
    }
  };
}

async function sendWhatsApp({ to, params, env, fetchImpl }) {
  const version = env.GRAPH_VERSION || "v23.0";
  const body = templateBody({
    to,
    template: env.AVISO_PAGO_PLANTILLA || "aviso_interesado_allais",
    language: env.AVISO_PAGO_IDIOMA || "es_MX",
    params
  });
  const response = await fetchImpl(`https://graph.facebook.com/${version}/${encodeURIComponent(env.WA_PHONE_NUMBER_ID)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`WhatsApp ${response.status}: ${detail.slice(0, 300)}`);
  }
  return response.json().catch(() => ({}));
}

async function sendEmail({ alert, env, transport }) {
  const port = Number(env.SMTP_PORT || 465);
  const mailer = transport || require("nodemailer").createTransport({
    host: env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }
  });
  await mailer.sendMail({
    from: env.MAIL_FROM || `AllAIs <${env.SMTP_USER}>`,
    to: emailRecipients(env).join(", "),
    subject: alert.subject,
    text: alert.text
  });
}

// Registra el aviso y responde si toca enviarlo (no hubo otro en el periodo de espera).
async function claimSlot({ db, uid, now, cooldownHours }) {
  if (!db || !uid) return true;
  const ref = db.collection("leadAlerts").doc(uid);
  const snap = await ref.get();
  const last = snap.exists ? snap.get("lastSentAt") : null;
  const lastMs = last?.toMillis ? last.toMillis() : (last ? new Date(last).getTime() : 0);
  if (lastMs && now.getTime() - lastMs < cooldownHours * 3600 * 1000) return false;
  await ref.set({ lastSentAt: now, count: (snap.exists ? Number(snap.get("count") || 0) : 0) + 1 }, { merge: true });
  return true;
}

/**
 * Envía el aviso. Devuelve un resumen ({ skipped } o { whatsapp, email }) y nunca lanza.
 * deps: { db, env, fetchImpl, transport, now }
 */
async function notifyLead(lead, deps = {}) {
  const env = deps.env || process.env;
  const now = deps.now || new Date();
  const timeoutMs = Number(env.LEAD_ALERT_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  const work = (async () => {
    try {
      if (String(env.LEAD_ALERT_ENABLED || "true").toLowerCase() === "false") return { skipped: "disabled" };
      const includeOwner = String(env.LEAD_ALERT_INCLUDE_OWNER || "").toLowerCase() === "true";
      if (!includeOwner && lead?.email && isExcludedFromReport(lead.email, env)) return { skipped: "owner" };
      const wa = isWhatsAppConfigured(env);
      const email = isEmailConfigured(env) || (Boolean(deps.transport) && emailRecipients(env).length > 0);
      if (!wa && !email) return { skipped: "not_configured" };
      const cooldown = Number(env.LEAD_ALERT_COOLDOWN_HOURS || DEFAULT_COOLDOWN_HOURS);
      if (!(await claimSlot({ db: deps.db, uid: lead?.uid, now, cooldownHours: cooldown }))) return { skipped: "cooldown" };

      const alert = buildLeadAlert({ ...lead, at: now });
      const fetchImpl = deps.fetchImpl || globalThis.fetch;
      const results = await Promise.allSettled([
        wa ? Promise.all(waRecipients(env).map((to) => sendWhatsApp({ to, params: alert.params, env, fetchImpl }))) : Promise.resolve(null),
        email ? sendEmail({ alert, env, transport: deps.transport }) : Promise.resolve(null)
      ]);
      const summary = {
        whatsapp: !wa ? "off" : results[0].status === "fulfilled" ? "sent" : "error",
        email: !email ? "off" : results[1].status === "fulfilled" ? "sent" : "error"
      };
      results.forEach((r) => { if (r.status === "rejected") console.error("AllAIs aviso de interesado:", r.reason?.message || r.reason); });
      console.log("AllAIs aviso de interesado:", JSON.stringify({ uid: lead?.uid, ...summary }));
      return summary;
    } catch (error) {
      console.error("AllAIs aviso de interesado falló:", error?.message || error);
      return { skipped: "error" };
    }
  })();
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve({ skipped: "timeout" }), timeoutMs); });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { buildLeadAlert, notifyLead, waRecipients, emailRecipients, isWhatsAppConfigured, templateBody, cdmxStamp };
