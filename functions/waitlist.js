// Lista de espera con doble confirmación (double opt-in).
//
// Un correo escrito en el formulario de /precios queda "pendiente" hasta que su
// dueño abre el enlace que le enviamos. Solo los confirmados cuentan como
// interesados reales; así la lista no se llena de correos inventados o ajenos.

const crypto = require("node:crypto");
const campaign = require("./campaign");

const SITE = "https://allais.nni.ai";
const COLLECTION = "waitlist";
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;   // el enlace vale 7 días
const RESEND_AFTER_MS = 10 * 60 * 1000;         // no reenviar antes de 10 min

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function confirmUrl(token) {
  return `${SITE}/api/waitlist/confirmar?t=${token}`;
}

function confirmationMail(token) {
  const url = confirmUrl(token);
  const subject = "Confirma tu correo · AllAIs";
  const text = [
    "Hola:",
    "",
    "Recibimos tu solicitud para reservar tu lugar en AllAIs.",
    "Confirma que este correo es tuyo abriendo este enlace (vale 7 días):",
    url,
    "",
    "Si no fuiste tú, ignora este mensaje: no te volveremos a escribir.",
    "",
    "AllAIs · NNI – Neural Network Initiative"
  ].join("\n");
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#0a1628;font-family:system-ui,Arial,sans-serif;color:#e6eefa">
<div style="max-width:480px;margin:0 auto;padding:28px 22px">
<p style="font-size:18px;font-weight:700;margin:0 0 14px">AllAIs</p>
<p style="margin:0 0 12px">Recibimos tu solicitud para reservar tu lugar en AllAIs.</p>
<p style="margin:0 0 20px">Confirma que este correo es tuyo:</p>
<p style="margin:0 0 22px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#7c3aed;color:#fff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:600">Confirmar mi correo</a></p>
<p style="margin:0 0 8px;font-size:13px;color:#9fb0c8">El enlace vale 7 días. Si no fuiste tú, ignora este mensaje: no te volveremos a escribir.</p>
</div></body></html>`;
  return { subject, text, html };
}

const toMillis = (value) => {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? 0 : t;
};

/**
 * Registra (o actualiza) un correo como pendiente y le envía el enlace de confirmación.
 * Devuelve { status: "sent" | "recent" | "confirmed" }.
 * - confirmed: ya estaba confirmado; solo se actualizan rol y rango de precio.
 * - recent: se envió un enlace hace menos de 10 min; no se reenvía (evita abuso).
 */
async function requestConfirmation({ db, email, fields = {}, env = process.env, transport = null, now = new Date() }) {
  const ref = db.collection(COLLECTION).doc(email);
  const snapshot = await ref.get();
  const current = snapshot.exists ? snapshot.data() : null;

  if (current?.confirmed === true) {
    await ref.set({ ...fields, updatedAt: now.toISOString() }, { merge: true });
    return { status: "confirmed" };
  }
  if (current?.tokenSentAt && now.getTime() - toMillis(current.tokenSentAt) < RESEND_AFTER_MS) {
    await ref.set({ ...fields, updatedAt: now.toISOString() }, { merge: true });
    return { status: "recent" };
  }

  if (!transport && !campaign.isConfigured(env)) {
    throw Object.assign(new Error("Falta configurar el correo saliente (SMTP)."), { status: 503 });
  }
  const token = crypto.randomBytes(24).toString("hex");
  const mail = confirmationMail(token);
  const from = env.MAIL_FROM || (env.SMTP_USER ? `AllAIs <${env.SMTP_USER}>` : "");
  const mailer = transport || require("nodemailer").createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 465),
    secure: Number(env.SMTP_PORT || 465) === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }
  });
  await mailer.sendMail({ from, to: email, subject: mail.subject, text: mail.text, html: mail.html });

  await ref.set({
    email,
    ...fields,
    confirmed: false,
    token,
    tokenSentAt: now.toISOString(),
    createdAt: current?.createdAt || now.toISOString(),
    updatedAt: now.toISOString()
  }, { merge: true });
  return { status: "sent" };
}

/**
 * Confirma un correo a partir del token del enlace.
 * Devuelve { status: "ok" | "already" | "expired" | "invalid", email?, data? }.
 */
async function confirm({ db, token, now = new Date() }) {
  const clean = String(token || "").replace(/[^a-f0-9]/gi, "").slice(0, 64);
  if (clean.length < 32) return { status: "invalid" };
  const snapshot = await db.collection(COLLECTION).where("token", "==", clean).limit(1).get();
  if (snapshot.empty) return { status: "invalid" };
  const doc = snapshot.docs[0];
  const data = doc.data() || {};
  if (data.confirmed === true) return { status: "already", email: data.email || doc.id, data };
  if (now.getTime() - toMillis(data.tokenSentAt) > TOKEN_TTL_MS) return { status: "expired", email: data.email || doc.id };
  await doc.ref.set({ confirmed: true, confirmedAt: now.toISOString(), updatedAt: now.toISOString() }, { merge: true });
  return { status: "ok", email: data.email || doc.id, data };
}

function confirmPage(result) {
  const messages = {
    ok: "Listo, tu correo quedó confirmado. Te avisaremos de novedades y ofertas de AllAIs.",
    already: "Tu correo ya estaba confirmado. ¡Gracias!",
    expired: "Este enlace ya caducó. Vuelve a dejar tu correo en la página de precios y te enviamos uno nuevo.",
    invalid: "No encontramos este enlace. Vuelve a dejar tu correo en la página de precios."
  };
  const message = messages[result?.status] || messages.invalid;
  return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>AllAIs · Confirmación de correo</title>
<body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#0a1628;color:#e6eefa;font-family:system-ui,Arial,sans-serif"><main style="max-width:420px;padding:24px;text-align:center"><h1 style="font-size:20px">AllAIs</h1><p>${escapeHtml(message)}</p><p><a href="${SITE}" style="color:#c4b5fd">Ir a AllAIs</a></p></main></body></html>`;
}

module.exports = { COLLECTION, TOKEN_TTL_MS, RESEND_AFTER_MS, confirmUrl, confirmationMail, requestConfirmation, confirm, confirmPage };
