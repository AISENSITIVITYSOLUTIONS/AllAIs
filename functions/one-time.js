// Pagos únicos de AllAIs: 1 o 3 meses de acceso, sin suscripción ni tarjeta registrada.
//
// Dos caminos:
//   - "mercado_pago": Checkout Pro (OXXO, transferencia, débito, crédito, saldo).
//   - "transferencia": depósito directo a la CLABE de NNI; un administrador lo
//     activa desde /admin.html cuando recibe el comprobante.
//
// Cada intento es un documento en oneTimePayments/{ALL-XXXXXXXX}. Al confirmarse el
// pago se escribe subscriptions/{uid} con gateway "pago_unico" y accessUntil: el
// resto de la app lo trata como una suscripción activa hasta esa fecha.
//
// Dependencias inyectadas (Firestore, Mercado Pago, reloj) para probarlo sin red.

const { randomInt } = require("node:crypto");
const { dayKey, addMonthsClamped, getPlan } = require("./plans");

const GATEWAY = "pago_unico";
const COLLECTION = "oneTimePayments";
const MONTHS = [1, 3];
const DAY_MS = 24 * 60 * 60 * 1000;
// Vigencia del enlace y de la ficha de OXXO. Mercado Pago recomienda 3 días o más.
const VOUCHER_DAYS = 5;
// Un enlace sin usar se reutiliza este tiempo, para no crear uno por cada clic.
const REUSE_MS = 24 * 60 * 60 * 1000;
const REFERENCE_PREFIX = "unico:";
// Sin 0/O, 1/I/L: la persona escribe esta clave en el concepto de su transferencia.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

function newOrderId() {
  let id = "ALL-";
  for (let i = 0; i < 8; i += 1) id += ALPHABET[randomInt(ALPHABET.length)];
  return id;
}

function parseMonths(value) {
  const months = Number(value);
  if (!MONTHS.includes(months)) throw fail(400, "Elige 1 o 3 meses.");
  return months;
}

const isOneTime = (data) => data?.gateway === GATEWAY;

/** Estado real de un registro: un pago único vencido ya no está activo aunque el documento lo diga. */
function effectiveStatus(data, now = new Date()) {
  if (!data) return "none";
  if (isOneTime(data) && data.status === "active" && !(new Date(data.accessUntil).getTime() > now.getTime())) return "expired";
  return data.status || "unknown";
}

/** Fin del acceso: el mismo día, `months` meses después, con ese día completo (hora de CDMX). */
function accessUntilFor(anchorIso, months) {
  const [y, m, d] = dayKey(new Date(anchorIso)).split("-").map(Number);
  return new Date(addMonthsClamped(y, m - 1, d, months) + DAY_MS).toISOString();
}

// ---------- Transferencia ----------

/** CLABE de 18 dígitos con su dígito de control: un error de captura mandaría el dinero a otra cuenta. */
function validClabe(value) {
  const digits = String(value || "").replace(/\s+/g, "");
  if (!/^\d{18}$/.test(digits)) return false;
  const weights = [3, 7, 1];
  let sum = 0;
  for (let i = 0; i < 17; i += 1) sum += (Number(digits[i]) * weights[i % 3]) % 10;
  return (10 - (sum % 10)) % 10 === Number(digits[17]);
}

/** Datos de depósito (functions/.env). Devuelve null si falta alguno: la opción no se muestra. */
function transferConfig(env = process.env) {
  const clabe = String(env.TRANSFER_CLABE || "").replace(/\s+/g, "");
  const bank = String(env.TRANSFER_BANK || "").trim();
  const holder = String(env.TRANSFER_HOLDER || "").trim();
  const whatsapp = String(env.PAGO_WHATSAPP || "").replace(/\D/g, "");
  if (!validClabe(clabe) || !bank || !holder || whatsapp.length < 10) return null;
  return { clabe, bank, holder, whatsapp };
}

function transferInstructions(order, config) {
  const plan = getPlan(order.plan);
  const text = `Hola, ya hice la transferencia de $${order.amount} MXN para AllAIs. `
    + `Plan ${plan?.name || order.plan}, ${order.months === 1 ? "1 mes" : `${order.months} meses`}. `
    + `Referencia: ${order.id}. Mi correo: ${order.email}. Adjunto mi comprobante.`;
  return {
    clabe: config.clabe,
    bank: config.bank,
    holder: config.holder,
    amount: order.amount,
    reference: order.id,
    whatsappUrl: `https://wa.me/${config.whatsapp}?text=${encodeURIComponent(text)}`
  };
}

// ---------- Órdenes ----------

function preferenceFor(order, { site, now }) {
  const back = `${site}/?pago=unico&orden=${order.id}`;
  const expires = new Date(now.getTime() + VOUCHER_DAYS * DAY_MS).toISOString().replace("Z", "+00:00");
  return {
    items: [{
      id: `${order.plan}-${order.months}m`,
      title: `${order.label} · ${order.months === 1 ? "1 mes" : `${order.months} meses`} (pago único)`,
      quantity: 1,
      unit_price: order.amount,
      currency_id: "MXN"
    }],
    payer: { email: order.email },
    external_reference: REFERENCE_PREFIX + order.id,
    back_urls: { success: back, pending: back, failure: back },
    auto_return: "approved",
    notification_url: `${site}/billing/webhook?source_news=webhooks`,
    statement_descriptor: "ALLAIS",
    expires: true,
    expiration_date_to: expires,
    date_of_expiration: expires
  };
}

/**
 * Crea la orden (y su enlace de Mercado Pago). No toca subscriptions: eso lo decide
 * quien llama, porque una renovación no debe marcar como pendiente a quien está activo.
 * `plan` es { id, label, amount } con el precio mensual del servidor.
 */
async function createOrder({ db, user, plan, months, method, createPreference, origin = "web", site, reuseId = null, now = new Date() }) {
  const count = parseMonths(months);
  const amount = Math.round(plan.amount * count * 100) / 100;
  if (reuseId) {
    const saved = await db.collection(COLLECTION).doc(String(reuseId)).get();
    const old = saved.exists ? saved.data() : null;
    if (old && old.uid === user.uid && old.status === "pending" && old.method === method && !old.voucher
        && old.plan === plan.id && old.months === count && old.amount === amount
        && now.getTime() - new Date(old.createdAt).getTime() < REUSE_MS) return old;
  }
  const order = {
    id: newOrderId(),
    uid: user.uid,
    email: user.email,
    plan: plan.id,
    label: plan.label,
    months: count,
    amount,
    method,
    origin,
    status: "pending",
    createdAt: now.toISOString()
  };
  if (method === "mercado_pago") {
    const preference = await createPreference(preferenceFor(order, { site, now }));
    if (!preference?.init_point) throw fail(502, "Mercado Pago no devolvió el enlace de pago. Inténtalo de nuevo.");
    order.preferenceId = String(preference.id);
    order.initPoint = preference.init_point;
  }
  await db.collection(COLLECTION).doc(order.id).set(order);
  return order;
}

/**
 * Da el acceso de una orden pagada. Se puede llamar varias veces (webhook, regreso y
 * revisión periódica): solo la primera cuenta.
 * result: "activated" | "extended" | "already" | "missing" | "review".
 * "review": pagó, pero ya tiene otro plan activo; el dinero no se pierde de vista y
 * un administrador decide.
 */
async function approveOrder({ db, orderId, by, paymentId = null, now = new Date(), updatedAt = null }) {
  const orderRef = db.collection(COLLECTION).doc(String(orderId));
  return db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) return { result: "missing" };
    const order = orderSnap.data();
    if (["approved", "review", "refunded"].includes(order.status)) return { result: "already", order };

    const subRef = db.collection("subscriptions").doc(order.uid);
    const subSnap = await tx.get(subRef);
    const saved = subSnap.exists ? subSnap.data() : null;
    const nowIso = now.toISOString();
    const paid = { paymentId: paymentId ? String(paymentId) : null, paidAt: nowIso, approvedBy: by };
    const active = effectiveStatus(saved, now) === "active" && saved.mock !== true;

    if (active && (!isOneTime(saved) || saved.plan !== order.plan)) {
      const reviewReason = `Pagó, pero ya tenía activo el plan ${saved.plan} (${saved.gateway || "mercado_pago"}).`;
      tx.set(orderRef, { ...paid, status: "review", reviewReason }, { merge: true });
      return { result: "review", order: { ...order, ...paid, status: "review", reviewReason } };
    }

    const anchor = active ? saved.cycleAnchorAt : nowIso;
    const paidMonths = (active ? Number(saved.paidMonths || 0) : 0) + order.months;
    const accessUntil = accessUntilFor(anchor, paidMonths);
    tx.set(orderRef, { ...paid, status: "approved", accessUntil }, { merge: true });
    tx.set(subRef, {
      uid: order.uid,
      email: order.email,
      plan: order.plan,
      gateway: GATEWAY,
      orderId: order.id,
      preapprovalId: null,
      subscriptionId: null,
      payerEmail: null,
      status: "active",
      mpStatus: null,
      paypalStatus: null,
      mock: false,
      trialEndsAt: null,
      trialType: "none",
      firstChargeAt: anchor,
      cycleAnchorAt: anchor,
      paidMonths,
      accessUntil,
      nextPaymentAt: null,
      lastVerifiedAt: nowIso,
      updatedAt
    }, { merge: true });
    // Un intento de suscripción a medias debe cerrarse: si no, podría cobrarse después.
    const supersede = saved?.status === "pending" && !isOneTime(saved) && (saved.preapprovalId || saved.subscriptionId) ? saved : null;
    return { result: active ? "extended" : "activated", order: { ...order, ...paid, status: "approved", accessUntil }, supersede };
  });
}

/** Quita el acceso de una orden devuelta o activada por error. */
async function revokeOrder({ db, orderId, by, now = new Date(), updatedAt = null }) {
  const orderRef = db.collection(COLLECTION).doc(String(orderId));
  return db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) return { result: "missing" };
    const order = orderSnap.data();
    if (!["approved", "review"].includes(order.status)) return { result: "already", order };
    const subRef = db.collection("subscriptions").doc(order.uid);
    const subSnap = await tx.get(subRef);
    const saved = subSnap.exists ? subSnap.data() : null;
    tx.set(orderRef, { status: "refunded", revokedAt: now.toISOString(), revokedBy: by }, { merge: true });
    if (order.status === "approved" && isOneTime(saved) && saved.plan === order.plan && effectiveStatus(saved, now) === "active") {
      const paidMonths = Math.max(0, Number(saved.paidMonths || 0) - order.months);
      tx.set(subRef, paidMonths
        ? { paidMonths, accessUntil: accessUntilFor(saved.cycleAnchorAt, paidMonths), updatedAt }
        : { paidMonths: 0, accessUntil: now.toISOString(), status: "cancelled", updatedAt }, { merge: true });
    }
    return { result: "revoked", order: { ...order, status: "refunded" } };
  });
}

// ---------- Pagos de Mercado Pago ----------

function orderIdFromReference(reference) {
  const text = String(reference || "");
  return text.startsWith(REFERENCE_PREFIX) ? text.slice(REFERENCE_PREFIX.length) : null;
}

/** Aplica un pago ya consultado en la API de Mercado Pago (nunca el contenido del aviso). */
async function applyPayment({ db, payment, now = new Date(), updatedAt = null }) {
  const orderId = orderIdFromReference(payment?.external_reference);
  if (!orderId) return { result: "ignored" };
  const ref = db.collection(COLLECTION).doc(orderId);
  const snap = await ref.get();
  if (!snap.exists) return { result: "missing" };
  const order = snap.data();

  if (payment.status === "approved") {
    if (["approved", "review", "refunded"].includes(order.status)) return { result: "already", order };
    if (payment.currency_id !== "MXN" || Number(payment.transaction_amount) + 0.001 < order.amount) {
      console.error("AllAIs pago único: el monto no coincide", { orderId, paid: payment.transaction_amount, expected: order.amount });
      const patch = { status: "review", paymentId: String(payment.id), paidAt: now.toISOString(), reviewReason: `Pagó ${payment.transaction_amount} ${payment.currency_id}; se esperaban ${order.amount} MXN.` };
      await ref.set(patch, { merge: true });
      return { result: "review", order: { ...order, ...patch } };
    }
    return approveOrder({ db, orderId, by: "mercado_pago", paymentId: payment.id, now, updatedAt });
  }
  if (["refunded", "charged_back"].includes(payment.status)) {
    if (order.paymentId !== String(payment.id)) return { result: "ignored", order };
    return revokeOrder({ db, orderId, by: `mercado_pago:${payment.status}`, now, updatedAt });
  }
  // "pending" / "in_process": ya generó su ficha de OXXO o su transferencia y falta acreditarse.
  const voucher = ["pending", "in_process", "authorized"].includes(payment.status);
  if (order.status === "pending" && voucher !== Boolean(order.voucher)) await ref.set({ voucher }, { merge: true });
  return { result: voucher ? "voucher" : "unpaid", order: { ...order, voucher } };
}

/** Pregunta a Mercado Pago por los pagos de una orden, por si el aviso no llegó. */
async function syncOrder({ db, order, searchPayments, now = new Date(), updatedAt = null }) {
  if (order.method !== "mercado_pago" || order.status === "approved" || order.status === "refunded") return { result: "already", order };
  const payments = await searchPayments(REFERENCE_PREFIX + order.id);
  const mine = payments.filter((p) => orderIdFromReference(p.external_reference) === order.id);
  const pick = mine.find((p) => p.status === "approved")
    || mine.find((p) => ["pending", "in_process", "authorized"].includes(p.status));
  if (!pick) {
    // La ficha venció o se canceló: deja de contar como pago en camino.
    if (order.voucher) await db.collection(COLLECTION).doc(order.id).set({ voucher: false }, { merge: true });
    return { result: "unpaid", order: { ...order, voucher: false } };
  }
  return applyPayment({ db, payment: pick, now, updatedAt });
}

module.exports = {
  GATEWAY,
  COLLECTION,
  MONTHS,
  VOUCHER_DAYS,
  isOneTime,
  effectiveStatus,
  accessUntilFor,
  parseMonths,
  validClabe,
  transferConfig,
  transferInstructions,
  preferenceFor,
  createOrder,
  approveOrder,
  revokeOrder,
  applyPayment,
  syncOrder
};
