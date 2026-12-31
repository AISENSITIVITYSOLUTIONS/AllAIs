// Qué plan tiene derecho un usuario, resuelto siempre en el servidor.
//
// Regla central: el plan se lee de Firestore por uid. Nunca se acepta el plan que
// declare el navegador, porque cualquiera puede alterar una petición.
//
// Firestore solo lo escriben nuestras funciones (el webhook, que a su vez consulta
// a Mercado Pago antes de tocar nada). Aun así se revalida contra Mercado Pago
// cuando el registro lleva horas sin confirmarse, para que una notificación perdida
// no deje activo un plan que ya se canceló o cuyo cobro falló.

const { getPlan, cycleFor } = require("./plans");
const { membershipFor, coversMember } = require("./family");
const { isOneTime, effectiveStatus } = require("./one-time");

const REVALIDATE_AFTER_MS = 6 * 60 * 60 * 1000;

// Solo "active" da derecho al plan. "pending" significa que la tarjeta aún no se
// confirmó, así que no se concede cupo de pago antes de tener el cobro asegurado.
const GRANTS_PLAN = new Set(["active"]);

function toIso(value) {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value.toDate === "function") return value.toDate().toISOString();
  return null;
}

function isMock(data) {
  return data.mock === true || data.preapprovalId === "mock";
}

function mapStatus(mpStatus) {
  switch (mpStatus) {
    case "authorized": return "active";
    case "pending": return "pending";
    case "paused": return "paused";
    case "cancelled": return "cancelled";
    default: return "unknown";
  }
}

function freeEntitlement(freeDaily, reason) {
  return {
    source: "free",
    reason: reason || null,
    planId: null,
    planName: null,
    status: "none",
    monthly: null,
    daily: freeDaily,
    images: 0,
    videoSeconds: 0,
    cycle: null
  };
}

// Derecho de administrador: todos los modelos (nivel premium), sin cupo diario ni
// mensual y con bolsas de media ilimitadas. No depende de Mercado Pago ni de Firestore:
// quien llega aquí ya fue verificado como administrador por el servidor (ADMIN_EMAILS).
function adminEntitlement(now = new Date()) {
  return {
    source: "admin",
    reason: null,
    planId: "profesional_3",
    planName: "Administrador",
    status: "active",
    monthly: null,
    daily: null,
    images: 9999,
    videoSeconds: 9999,
    cycle: cycleFor(now.toISOString(), now)
  };
}

function isStale(lastVerifiedAt, now, maxAgeMs) {
  const iso = toIso(lastVerifiedAt);
  if (!iso) return true;
  return now.getTime() - new Date(iso).getTime() > maxAgeMs;
}

/**
 * Resuelve el derecho de uso del usuario.
 *
 * @param {object}   options
 * @param {object}   options.db               Firestore.
 * @param {string}   options.uid              Identidad verificada por Firebase Auth.
 * @param {number}   options.freeDaily        Cupo diario de quien no tiene suscripción.
 * @param {Function} [options.verifyPreapproval]  Consulta a Mercado Pago, inyectada para poder probarla.
 * @param {Date}     [options.now]
 */
// Lee la suscripción de un uid y, si da derecho al plan pero lleva horas sin
// confirmarse, la revalida contra Mercado Pago. Devuelve null si no existe.
async function readSubscription({ db, uid, verifyPreapproval, now, revalidateAfterMs }) {
  const ref = db.collection("subscriptions").doc(uid);
  const snapshot = await ref.get();
  if (!snapshot.exists) return null;

  const data = snapshot.data() || {};
  // Un pago único deja de dar acceso al llegar accessUntil, sin esperar a ninguna tarea.
  let status = String(effectiveStatus(data, now));

  // Revalidación contra Mercado Pago cuando el registro está viejo.
  // Si Mercado Pago no responde, se conserva el estado conocido: una caída suya
  // no debe dejar sin servicio a quien ya pagó.
  if (GRANTS_PLAN.has(status) && !isMock(data) && verifyPreapproval && data.preapprovalId
      && isStale(data.lastVerifiedAt, now, revalidateAfterMs)) {
    try {
      const preapproval = await verifyPreapproval(String(data.preapprovalId));
      const fresh = mapStatus(preapproval?.status);
      status = fresh;
      await ref.set({
        status: fresh,
        mpStatus: preapproval?.status || null,
        lastVerifiedAt: now.toISOString()
      }, { merge: true });
    } catch (error) {
      console.error("AllAIs entitlement revalidation failed", { uid, message: error?.message });
    }
  }
  return { data, status };
}

// Derecho de pago a partir de una suscripción ya leída.
function planEntitlement(data, status, now, source = "subscription", extra = {}) {
  const plan = getPlan(data.plan);
  if (!plan) return null;
  // El ciclo se ancla a la fecha de alta del cobro. Si falta, se usa la última
  // actualización: es preferible una ventana aproximada a quedarse sin cuota.
  const anchor = toIso(data.trialEndsAt) || toIso(data.cycleAnchorAt) || toIso(data.updatedAt);
  // Pago único: el último día es de cortesía para completar el mes y sigue en el
  // ciclo pagado; sin esto abriría un cupo mensual nuevo por unas horas.
  const at = isOneTime(data) && data.accessUntil
    ? new Date(Math.min(now.getTime(), new Date(data.accessUntil).getTime() - 25 * 60 * 60 * 1000))
    : now;
  const cycle = anchor ? cycleFor(anchor, at) : null;
  return {
    source,
    reason: null,
    planId: plan.id,
    planName: plan.name,
    status,
    monthly: plan.monthly,
    daily: plan.daily,
    images: plan.images || 0,
    videoSeconds: plan.videoSeconds || 0,
    cycle,
    ...extra
  };
}

// Plan Familiar: un miembro invitado recibe el cupo del plan (por persona) mientras
// la suscripción del titular siga activa, en el Plan Familiar y con su correo en la lista.
async function familyEntitlement({ db, email, verifyPreapproval, now, revalidateAfterMs }) {
  const membership = await membershipFor({ db, email });
  if (!membership) return null;
  const owner = await readSubscription({ db, uid: membership.ownerUid, verifyPreapproval, now, revalidateAfterMs });
  if (!owner || !coversMember({ ...owner.data, status: owner.status }, email)) return null;
  return planEntitlement(owner.data, owner.status, now, "family", {
    familyOwnerUid: membership.ownerUid,
    familyOwnerEmail: membership.ownerEmail
  });
}

/**
 * Resuelve el derecho de uso del usuario.
 *
 * @param {object}   options
 * @param {object}   options.db               Firestore.
 * @param {string}   options.uid              Identidad verificada por Firebase Auth.
 * @param {string}   [options.email]          Correo verificado: permite reconocer a miembros del Plan Familiar.
 * @param {number}   options.freeDaily        Cupo diario de quien no tiene suscripción.
 * @param {Function} [options.verifyPreapproval]  Consulta a Mercado Pago, inyectada para poder probarla.
 * @param {Date}     [options.now]
 */
async function resolveEntitlement({
  db,
  uid,
  email = null,
  freeDaily,
  verifyPreapproval = null,
  now = new Date(),
  revalidateAfterMs = REVALIDATE_AFTER_MS
}) {
  if (!uid) return freeEntitlement(freeDaily, "anonymous");

  const own = await readSubscription({ db, uid, verifyPreapproval, now, revalidateAfterMs });
  let reason = "no_subscription";
  if (own) {
    if (GRANTS_PLAN.has(own.status)) {
      const granted = planEntitlement(own.data, own.status, now);
      if (granted) return granted;
      reason = "unknown_plan";
    } else {
      reason = `status_${own.status}`;
    }
  }

  // Sin plan propio: ¿alguien la incluyó en su Plan Familiar? Un miembro cuenta
  // como cuenta que paga, así que "Cuota agotada" (free-tier.js) no le aplica.
  if (email) {
    const family = await familyEntitlement({ db, email, verifyPreapproval, now, revalidateAfterMs });
    if (family) return family;
  }

  return freeEntitlement(freeDaily, reason);
}

module.exports = {
  REVALIDATE_AFTER_MS,
  GRANTS_PLAN,
  resolveEntitlement,
  adminEntitlement,
  freeEntitlement,
  mapStatus,
  isMock,
  toIso
};
