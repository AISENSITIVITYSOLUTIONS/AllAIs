// Plan Familiar («Regala IA esta Navidad»): miembros de una suscripción compartida.
//
// El titular paga una sola suscripción (plan "familiar") e invita por correo
// hasta familyInviteSlots() personas. Cada miembro entra a AllAIs con su propia
// cuenta de Google y recibe su propio cupo del plan (por persona, no compartido).
//
// Datos:
//   subscriptions/<uidTitular>.familyMembers   correos invitados (sin el titular)
//   subscriptions/<uidTitular>.familyAddLog    fechas de alta, para limitar rotaciones
//   familyMembers/<correo>                     { ownerUid, ownerEmail, active, ... }
//
// familyMembers/<correo> es el índice para encontrar la familia de quien inicia
// sesión. Nunca se borra: al quitar a alguien queda active: false (historial).
// El derecho de uso se confirma siempre contra la suscripción del titular
// (entitlements.js): si cancela o deja de pagar, los miembros pierden el plan solos.
//
// Lógica sin Mercado Pago ni red, con Firestore inyectado, para poder probarla.

const { FAMILY_PLAN_ID, familyInviteSlots, isFamilyPlan, PLANS } = require("./plans");

const COLLECTION = "familyMembers";
const LIVE = new Set(["active", "pending"]);
// Altas permitidas en 30 días. Cubre corregir un correo mal escrito, pero evita
// rotar a más personas que las que paga el plan.
const MAX_ADDS_PER_30_DAYS = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

function familyError(status, message, code) {
  return Object.assign(new Error(message), { status, code });
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function membersOf(data) {
  return Array.isArray(data?.familyMembers) ? data.familyMembers.map(normalizeEmail).filter(Boolean) : [];
}

function memberRef(db, email) {
  return db.collection(COLLECTION).doc(normalizeEmail(email));
}

// ¿Esta suscripción de titular cubre a este correo ahora mismo?
function coversMember(subscription, email) {
  return Boolean(subscription)
    && subscription.status === "active"
    && isFamilyPlan(subscription.plan)
    && membersOf(subscription).includes(normalizeEmail(email));
}

// Vista para el titular: su lista y los lugares libres.
function ownerView(data) {
  const members = membersOf(data);
  const slots = familyInviteSlots();
  return {
    role: "owner",
    members,
    slots,
    free: Math.max(0, slots - members.length),
    totalPeople: PLANS[FAMILY_PLAN_ID].members
  };
}

/** Familia a la que pertenece un correo como miembro invitado (o null). */
async function membershipFor({ db, email }) {
  const clean = normalizeEmail(email);
  if (!clean) return null;
  const snapshot = await memberRef(db, clean).get();
  if (!snapshot.exists || snapshot.get("active") !== true || !snapshot.get("ownerUid")) return null;
  return {
    ownerUid: String(snapshot.get("ownerUid")),
    ownerEmail: snapshot.get("ownerEmail") || null
  };
}

/**
 * El titular agrega a un miembro por correo.
 * checkEmail: validador de correos (email-guard), inyectado.
 */
async function addMember({ db, owner, email, now = new Date(), checkEmail = () => ({ ok: true }) }) {
  const ownerEmail = normalizeEmail(owner?.email);
  const target = normalizeEmail(email);
  if (!owner?.uid || !ownerEmail) throw familyError(401, "Inicia sesión para administrar tu familia.");
  if (!EMAIL_RE.test(target)) throw familyError(400, "Escribe un correo válido.", "invalid_email");
  if (target === ownerEmail) throw familyError(400, "Tú ya estás incluido como titular del plan.", "self");
  const guard = checkEmail(target);
  if (guard && guard.ok === false) {
    throw familyError(400, "Ese correo no se puede usar. Pide a tu familiar su correo de Google habitual.", "blocked_email");
  }

  const ownerRef = db.collection("subscriptions").doc(owner.uid);
  const targetRef = memberRef(db, target);

  return db.runTransaction(async (tx) => {
    const ownerSnap = await tx.get(ownerRef);
    const targetSnap = await tx.get(targetRef);
    const data = ownerSnap.exists ? ownerSnap.data() : null;

    if (!data || !isFamilyPlan(data.plan) || !LIVE.has(data.status)) {
      throw familyError(409, "Necesitas el Plan Familiar activo para invitar a tu familia.", "no_family_plan");
    }
    const members = membersOf(data);
    if (members.includes(target)) throw familyError(409, "Esa persona ya está en tu familia.", "already_member");
    if (members.length >= familyInviteSlots()) {
      throw familyError(409, `Tu plan ya tiene ${PLANS[FAMILY_PLAN_ID].members} personas. Quita a alguien para invitar a otra.`, "full");
    }

    // Una persona solo puede estar en una familia a la vez. Si la familia
    // anterior ya no la cubre (cancelada, cambió de plan o la quitó), se libera.
    if (targetSnap.exists && targetSnap.get("active") === true && targetSnap.get("ownerUid") !== owner.uid) {
      const otherRef = db.collection("subscriptions").doc(String(targetSnap.get("ownerUid")));
      const otherSnap = await tx.get(otherRef);
      if (coversMember(otherSnap.exists ? otherSnap.data() : null, target)) {
        throw familyError(409, "Esa persona ya pertenece a otro Plan Familiar.", "other_family");
      }
    }

    const cutoff = now.getTime() - 30 * DAY_MS;
    const recent = (Array.isArray(data.familyAddLog) ? data.familyAddLog : [])
      .filter((iso) => new Date(iso).getTime() > cutoff);
    if (recent.length >= MAX_ADDS_PER_30_DAYS) {
      throw familyError(429, "Alcanzaste el máximo de cambios de este mes. Escríbenos si necesitas ayuda.", "too_many_changes");
    }

    const nowIso = now.toISOString();
    const nextMembers = [...members, target];
    tx.set(ownerRef, { familyMembers: nextMembers, familyAddLog: [...recent, nowIso], familyUpdatedAt: nowIso }, { merge: true });
    tx.set(targetRef, {
      email: target,
      ownerUid: owner.uid,
      ownerEmail,
      active: true,
      addedAt: nowIso,
      removedAt: null
    }, { merge: true });
    return ownerView({ ...data, familyMembers: nextMembers });
  });
}

/** El titular quita a un miembro. */
async function removeMember({ db, owner, email, now = new Date() }) {
  const target = normalizeEmail(email);
  if (!owner?.uid) throw familyError(401, "Inicia sesión para administrar tu familia.");
  const ownerRef = db.collection("subscriptions").doc(owner.uid);
  const targetRef = memberRef(db, target);

  return db.runTransaction(async (tx) => {
    const ownerSnap = await tx.get(ownerRef);
    const targetSnap = await tx.get(targetRef);
    const data = ownerSnap.exists ? ownerSnap.data() : {};
    const members = membersOf(data);
    if (!members.includes(target)) throw familyError(404, "Esa persona no está en tu familia.", "not_member");

    const nowIso = now.toISOString();
    const nextMembers = members.filter((m) => m !== target);
    tx.set(ownerRef, { familyMembers: nextMembers, familyUpdatedAt: nowIso }, { merge: true });
    // Solo se desactiva el índice si sigue apuntando a esta familia.
    if (targetSnap.exists && targetSnap.get("ownerUid") === owner.uid) {
      tx.set(targetRef, { active: false, removedAt: nowIso }, { merge: true });
    }
    return ownerView({ ...data, familyMembers: nextMembers });
  });
}

// Correo de invitación. Mejor esfuerzo: si falla, el miembro igual queda dado de alta.
function inviteMail({ ownerEmail, to, site = "https://allais.nni.ai" }) {
  const link = `${site}/?utm_source=familia&utm_medium=email&utm_campaign=regala_ia_navidad`;
  const subject = "🎁 Te regalaron AllAIs: inteligencia artificial para ti";
  const text = [
    "¡Hola!",
    "",
    `${ownerEmail} te incluyó en su Plan Familiar de AllAIs by NNI.`,
    "Ya tienes acceso a ChatGPT, Claude, Gemini y más modelos en un solo lugar, sin pagar nada.",
    "",
    `Entra con este mismo correo (${to}) usando «Continuar con Google»:`,
    link,
    "",
    "Cada persona de la familia tiene su propia cuenta y sus propias consultas.",
    "",
    "Saludos,",
    "El equipo de AllAIs by NNI"
  ].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#1d1b2f">
<h2 style="color:#5b47e0">🎁 Te regalaron AllAIs</h2>
<p><b>${escapeHtml(ownerEmail)}</b> te incluyó en su <b>Plan Familiar</b> de AllAIs by NNI.</p>
<p>Ya tienes acceso a ChatGPT, Claude, Gemini y más modelos de inteligencia artificial en un solo lugar, sin pagar nada.</p>
<p>Entra con este mismo correo (<b>${escapeHtml(to)}</b>) usando «Continuar con Google»:</p>
<p><a href="${link}" style="display:inline-block;background:#5b47e0;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">Abrir AllAIs</a></p>
<p style="color:#6b6880;font-size:13px">Cada persona de la familia tiene su propia cuenta y sus propias consultas.</p>
<p>Saludos,<br>El equipo de AllAIs by NNI</p></div>`;
  return { subject, text, html };
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function sendInvite({ ownerEmail, to, env = process.env, transport = null }) {
  if (!transport && !env.SMTP_HOST) return { sent: false, reason: "smtp_not_configured" };
  const mailer = transport || require("nodemailer").createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 465),
    secure: Number(env.SMTP_PORT || 465) === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }
  });
  const from = env.MAIL_FROM || `AllAIs by NNI <${env.SMTP_USER}>`;
  const mail = inviteMail({ ownerEmail, to });
  await mailer.sendMail({ from, to, replyTo: ownerEmail, subject: mail.subject, text: mail.text, html: mail.html });
  return { sent: true };
}

module.exports = {
  COLLECTION,
  MAX_ADDS_PER_30_DAYS,
  normalizeEmail,
  membersOf,
  coversMember,
  ownerView,
  membershipFor,
  addMember,
  removeMember,
  inviteMail,
  sendInvite
};
