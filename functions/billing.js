// Cobros de AllAIs con Mercado Pago y PayPal (suscripciones mensuales en MXN).
// Flujo MP: usuario elige plan -> /billing/subscribe crea preapproval en MP en estado pendiente
// con inicio diferido 3 días (prueba gratuita) -> MP pide tarjeta en init_point ->
// MP avisa a /billing/webhook -> backend consulta suscripción en API y actualiza Firestore.
// Flujo PayPal: usuario elige plan -> /billing/paypal/subscribe crea suscripción en PayPal
// en estado pending -> PayPal avisa a /billing/paypal/webhook -> backend consulta en API y actualiza Firestore.
// Ambas pasarelas nunca confían en la notificación: siempre revalidan contra sus APIs.

const { onRequest } = require("firebase-functions/v2/https");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const { isAdminEmail } = require("./admins");
const { canSubscribeTo, isPromoOpen, promoEndsAtIso, founderStatus } = require("./plans");
const { verify: verifySignature } = require("./webhook-signature");
const { handleWebhook: handleWebhookPure } = require("./webhook-handler");
const { resolveTrialSchedule } = require("./trial-schedule");
const { isConfigured: isPayPalConfigured, getOAuthToken: getPayPalToken, createSubscription: createPayPalSubscriptionRemote, getSubscription: getPayPalSubscriptionRemote, verifyWebhookSignature: verifyPayPalWebhookSignature } = require("./paypal");
const { handlePayPalWebhook } = require("./paypal-webhook-handler");
const { planIdFor, buildCustomId, parseCustomId } = require("./paypal-status");
const { remoteState, preparePending } = require("./pending-checkout");
const family = require("./family");
const { isFamilyPlan } = require("./plans");
const oneTime = require("./one-time");
const followUp = require("./payment-followup");
const campaign = require("./campaign");

if (!getApps().length) initializeApp();
const db = getFirestore();

const MP_API = "https://api.mercadopago.com";
const TRIAL_DAYS = Number(process.env.BILLING_TRIAL_DAYS || 3);
const BACK_URL = process.env.BILLING_BACK_URL || "https://allais.nni.ai/?pago=retorno";
const SITE = "https://allais.nni.ai";
const CURRENCY = "MXN";
const MOCK_MODE = process.env.BILLING_MOCK === "true";

const allowedOrigins = new Set([
  "https://allais.nni.ai",
  "https://allais-nni.web.app",
  "https://allais-nni.firebaseapp.com"
]);

// Los montos salen de variables de entorno (functions/.env), en pesos mexicanos al mes.
// Si falta un monto, ese plan no se puede contratar y no se cobra nada.
function plans() {
  return {
    lanzamiento: {
      id: "lanzamiento",
      label: "AllAIs · Plan Lanzamiento",
      amount: Number(process.env.MP_PRICE_LANZAMIENTO_MXN || 0)
    },
    profesional_1: {
      id: "profesional_1",
      label: "AllAIs · Plan Esencial",
      amount: Number(process.env.MP_PRICE_PROFESIONAL_1_MXN || 0)
    },
    profesional_2: {
      id: "profesional_2",
      label: "AllAIs · Plan Profesional",
      amount: Number(process.env.MP_PRICE_PROFESIONAL_2_MXN || 0)
    },
    profesional_3: {
      id: "profesional_3",
      label: "AllAIs · Plan Avanzado",
      amount: Number(process.env.MP_PRICE_PROFESIONAL_3_MXN || 0)
    },
    familiar: {
      id: "familiar",
      label: "AllAIs · Plan Familiar (hasta 5 personas)",
      amount: Number(process.env.MP_PRICE_FAMILIAR_MXN || 0)
    }
  };
}

// La vigencia de la promoción se decide aquí, en el servidor. El navegador puede
// ocultar o mostrar el precio de Lanzamiento, pero no puede contratarlo fuera de fecha.
// Lugares de Precio fundador ya ocupados: suscripciones activas al plan promocional.
// Las pendientes no cuentan (un checkout abandonado no debe apartar lugar). El conteo
// se guarda 60 s en memoria para no consultar Firestore en cada visita.
const FOUNDER_PLAN_ID = "lanzamiento";
let founderCache = { at: 0, taken: 0 };
async function founderTaken({ fresh = false } = {}) {
  if (!fresh && Date.now() - founderCache.at < 60 * 1000) return founderCache.taken;
  const snapshot = await db.collection("subscriptions")
    .where("plan", "==", FOUNDER_PLAN_ID)
    .where("status", "==", "active")
    .count()
    .get();
  founderCache = { at: Date.now(), taken: Number(snapshot.data().count || 0) };
  return founderCache.taken;
}

async function assertAvailable(planId) {
  // Solo el plan promocional consulta los lugares, y lo hace sin caché: es la
  // comprobación que autoriza la contratación.
  const founder = planId === FOUNDER_PLAN_ID ? await founderTaken({ fresh: true }) : null;
  const verdict = canSubscribeTo(planId, new Date(), { founderTaken: founder });
  if (verdict.ok) return;
  if (verdict.reason === "promo_closed") {
    throw httpError(409, "El Precio fundador ya terminó. Elige uno de los planes vigentes.");
  }
  if (verdict.reason === "founder_full") {
    throw httpError(409, "Los lugares de Precio fundador se agotaron. Elige uno de los planes vigentes.");
  }
  throw httpError(400, "Plan no disponible.");
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function sendJson(response, status, body) {
  response.status(status).set({
    "cache-control": "no-store",
    "content-type": "application/json; charset=utf-8"
  }).json(body);
}

// Llamada autenticada a la API de Mercado Pago.
async function mercadoPago(path, options = {}) {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!token) throw httpError(503, "Los cobros aún no están configurados.");
  const response = await fetch(`${MP_API}${path}`, {
    ...options,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(10000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("AllAIs Mercado Pago error", { path, status: response.status, message: data.message });
    throw Object.assign(httpError(502, "Mercado Pago no pudo completar la solicitud. Inténtalo de nuevo."), { upstream: response.status });
  }
  return data;
}

// Consulta de una suscripción en Mercado Pago. La API principal la usa para
// revalidar el plan de una cuenta: el derecho de uso se confirma contra Mercado
// Pago, nunca contra lo que declare el navegador.
async function fetchPreapproval(preapprovalId) {
  const data = await mercadoPago(`/preapproval/${encodeURIComponent(preapprovalId)}`, { method: "GET" });
  // "status" sale tal cual lo manda Mercado Pago ("authorized", "paused"...),
  // porque quien consume este dato lo traduce con su propio mapa de estados.
  // Devolverlo ya traducido degradaría a "unknown" a un suscriptor al corriente.
  return {
    id: data.id,
    status: data.status,
    internalStatus: internalStatus(data.status),
    externalReference: data.external_reference || null,
    nextPaymentDate: data.next_payment_date || null
  };
}

// Identidad del usuario por token de Firebase Auth (mismo criterio que la API principal).
async function verifyUser(request) {
  const match = String(request.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  try {
    const token = await getAuth().verifyIdToken(match[1]);
    if (!token.email || !token.email_verified) return null;
    if (!require("./email-guard").checkEmail(token.email).ok) return null;
    return { uid: token.uid, email: token.email.toLowerCase() };
  } catch {
    return null;
  }
}

// Mapa de estados de Mercado Pago a estados internos de AllAIs.
function internalStatus(mpStatus) {
  switch (mpStatus) {
    case "authorized": return "active";
    case "pending": return "pending";
    case "paused": return "paused";
    case "cancelled": return "cancelled";
    default: return "unknown";
  }
}

// Pasarelas reales para pending-checkout.js.
const checkoutGateways = {
  getPreapproval: async (id) => {
    try {
      return await mercadoPago(`/preapproval/${encodeURIComponent(id)}`);
    } catch (error) {
      if (error.upstream === 404) return null;
      throw error;
    }
  },
  cancelPreapproval: (id) => mercadoPago(`/preapproval/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify({ status: "cancelled" })
  }),
  getPayPal: (id) => getPayPalSubscriptionRemote(id),
  cancelPayPal: (id) => require("./paypal").cancelPayPalSubscription(id)
};

// Una sola suscripción por cuenta. Un pago que se quedó a medias no estorba: se
// cierra el intento anterior y se permite empezar otro.
async function clearForCheckout(uid) {
  const ref = db.collection("subscriptions").doc(uid);
  const existing = await ref.get();
  if (!existing.exists) return;
  const data = existing.data();
  const status = oneTime.effectiveStatus(data);
  if (status === "active") throw httpError(409, "Ya tienes una suscripción activa.");
  if (status !== "pending" || isMock(data)) return;
  if (oneTime.isOneTime(data)) {
    // Si el pago único ya se acreditó, se activa en vez de cobrar otra vez.
    const order = await readOrder(data.orderId);
    const synced = order ? await syncOneTime(order) : null;
    if (["activated", "extended"].includes(synced?.result)) {
      throw httpError(409, "Tu pago ya se había registrado: tu acceso está activo. Recarga la página para usarlo.");
    }
    return;
  }
  const result = await preparePending(data, checkoutGateways);
  if (result.action === "active") {
    await ref.set({ ...result.patch, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    throw httpError(409, "Tu pago ya se había registrado: tu suscripción está activa. Recarga la página para usarla.");
  }
  if (result.action === "processing") {
    throw httpError(409, "PayPal está activando tu suscripción. Espera unos minutos y recarga la página.");
  }
}

// Correo de la cuenta de Mercado Pago con la que se va a pagar. Puede no ser el de
// AllAIs: Mercado Pago rechaza las tarjetas si no coincide con el de la suscripción.
function payerEmailFrom(request, user) {
  const raw = String(request.body?.payerEmail || "").trim().toLowerCase();
  if (!raw) return user.email;
  if (raw.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) throw httpError(400, "Revisa el correo de tu cuenta de Mercado Pago.");
  return raw;
}

async function createMercadoPagoSubscription(request) {
  const user = await verifyUser(request);
  if (!user) throw httpError(401, "Inicia sesión con tu correo verificado para suscribirte.");

  const planId = String(request.body?.plan || "");
  const plan = plans()[planId];
  if (!plan) throw httpError(400, "Plan no válido.");
  if (!plan.amount || plan.amount <= 0) throw httpError(503, "Este plan aún no tiene precio configurado.");
  await assertAvailable(plan.id);

  // Tarea #4b — trial-with-card: cuando el frontend pide `launchFreeTrial: true`,
  // creamos un preapproval con cobro diferido al cierre de la promoción (1-dic),
  // no al +3 días habitual. Así capturamos la tarjeta hoy pero no cobramos nada
  // hasta que la promo expire. La decisión (validación + fechas) vive en la
  // función pura resolveTrialSchedule, probada aparte.
  const launchFreeTrial = Boolean(request.body?.launchFreeTrial);
  const schedule = resolveTrialSchedule({ launchFreeTrial, planId: plan.id, trialDays: TRIAL_DAYS });
  if (schedule.error) throw httpError(schedule.error.status, schedule.error.message);
  const { startDate, trialType } = schedule;

  const requestedPayer = payerEmailFrom(request, user);
  await clearForCheckout(user.uid);

  // Modo de prueba interno (BILLING_MOCK=true): activa la suscripción sin llamar a Mercado Pago.
  // Sirve para validar la interfaz y Firestore. Debe estar apagado (false o sin definir) en producción.
  if (MOCK_MODE) {
    await db.collection("subscriptions").doc(user.uid).set({
      email: user.email,
      uid: user.uid,
      plan: plan.id,
      preapprovalId: "mock",
      status: "active",
      mpStatus: "mock",
      mock: true,
      trialEndsAt: startDate,
      trialType,
      firstChargeAt: startDate || new Date().toISOString(),
      cycleAnchorAt: startDate || new Date().toISOString(),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return { initPoint: null, mock: true, trialType };
  }

  // En sandbox, Mercado Pago solo acepta un usuario de prueba como comprador: MP_PAYER_EMAIL.
  // En producción se deja vacío y se usa el correo que indicó la persona (por
  // defecto, el de su cuenta de AllAIs).
  const payerEmail = process.env.MP_PAYER_EMAIL || requestedPayer;
  // Diferenciamos el "reason" para que el usuario vea en MP y en su correo lo
  // que firmó realmente — una prueba gratis con cobro diferido o un plan con 3
  // días de prueba —, no un título genérico que después se confunda.
  const reason = trialType === "launch_free_trial"
    ? `${plan.label} — Prueba gratis hasta el 30 de noviembre de 2026`
    : trialType === "founder"
      ? `${plan.label} — Precio fundador`
      : plan.label;
  // Sin start_date (plan sin prueba, como el Familiar), Mercado Pago cobra el
  // primer mes en cuanto se autoriza la tarjeta.
  const autoRecurring = {
    frequency: 1,
    frequency_type: "months",
    transaction_amount: plan.amount,
    currency_id: CURRENCY
  };
  if (startDate) autoRecurring.start_date = startDate;
  const preapproval = await mercadoPago("/preapproval", {
    method: "POST",
    // payer_email (plano) y payer.email (objeto): algunas versiones del SDK y
    // partes del checkout de Mercado Pago leen una u otra. Pasar ambas da la
    // mejor chance de que MP pre-llene el campo "Ingresa tu e-mail" en el
    // checkout, evitando que el usuario tenga que recordar y escribir su
    // correo exacto (y que MP rechace el pago por "El e-mail no coincide").
    body: JSON.stringify({
      reason,
      external_reference: `${user.uid}|${plan.id}`,
      payer_email: payerEmail,
      payer: { email: payerEmail },
      back_url: BACK_URL,
      status: "pending",
      auto_recurring: autoRecurring
    })
  });
  const chargeAt = startDate || new Date().toISOString();

  await db.collection("subscriptions").doc(user.uid).set({
    email: user.email,
    payerEmail,
    uid: user.uid,
    plan: plan.id,
    // La pasarela se escribe siempre y se borra el id de la otra: si antes intentó
    // con PayPal, cancelar o revalidar debe ir a Mercado Pago.
    gateway: "mercado_pago",
    preapprovalId: String(preapproval.id),
    subscriptionId: null,
    lastVerifiedAt: null,
    status: "pending",
    mpStatus: preapproval.status || "pending",
    trialEndsAt: startDate,
    trialType,
    firstChargeAt: chargeAt,
    cycleAnchorAt: chargeAt,
    checkoutStartedAt: new Date().toISOString(),
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  return { initPoint: preapproval.init_point, preapprovalId: String(preapproval.id), trialType };
}

// Estado que ve un miembro invitado: el plan es de otra persona (el titular).
async function familyMemberStatus(user) {
  const membership = await family.membershipFor({ db, email: user.email });
  if (!membership) return null;
  const owner = await db.collection("subscriptions").doc(membership.ownerUid).get();
  const ownerData = owner.exists ? { ...owner.data(), status: oneTime.effectiveStatus(owner.data()) } : null;
  if (!family.coversMember(ownerData, user.email)) return null;
  const planDef = plans().familiar;
  return {
    status: "active",
    plan: "familiar",
    planLabel: planDef.label,
    amount: 0,
    mock: false,
    family: { role: "member", ownerEmail: membership.ownerEmail }
  };
}

// Plan Familiar: el titular consulta, agrega o quita miembros.
async function familyRequest(request, action) {
  const user = await verifyUser(request);
  if (!user) throw httpError(401, "Inicia sesión para administrar tu familia.");
  const owner = { uid: user.uid, email: user.email };
  const email = family.normalizeEmail(request.body?.email);
  try {
    if (action === "add") {
      const view = await family.addMember({ db, owner, email, checkEmail: require("./email-guard").checkEmail });
      let invite = { sent: false };
      try {
        invite = await family.sendInvite({ ownerEmail: user.email, to: email });
      } catch (error) {
        console.warn("AllAIs family invite email failed", { message: error?.message });
      }
      return { family: view, invited: email, inviteSent: Boolean(invite.sent) };
    }
    if (action === "remove") {
      return { family: await family.removeMember({ db, owner, email }) };
    }
    const snapshot = await db.collection("subscriptions").doc(user.uid).get();
    const data = snapshot.exists ? snapshot.data() : null;
    if (!data || !isFamilyPlan(data.plan)) throw httpError(409, "No tienes el Plan Familiar.");
    return { family: family.ownerView(data) };
  } catch (error) {
    if (error.status) throw httpError(error.status, error.message);
    throw error;
  }
}

async function subscriptionStatus(request) {
  const user = await verifyUser(request);
  if (!user) throw httpError(401, "Inicia sesión para ver tu suscripción.");
  // El administrador tiene acceso completo sin suscripción: no se le ofrece pagar.
  if (isAdminEmail(user.email)) {
    return { status: "active", plan: "profesional_3", planLabel: "Administrador", admin: true, amount: 0, mock: false };
  }
  const ref = db.collection("subscriptions").doc(user.uid);
  const snapshot = await ref.get();
  let data = snapshot.exists ? snapshot.data() : null;
  // Regreso de un pago único: se consulta esa orden (puede ser una renovación de
  // alguien que sigue activo, así que no depende del estado de la suscripción).
  const sync = request.query?.sync === "1";
  let order = null;
  const orderId = sync ? (request.query?.order || (oneTime.isOneTime(data) && data.status === "pending" ? data.orderId : null)) : null;
  if (orderId) {
    const saved = await readOrder(orderId);
    if (saved && saved.uid === user.uid) {
      let result = null;
      try {
        ({ result } = await syncOneTime(saved));
      } catch (error) {
        console.warn("AllAIs one-time sync failed", { message: error?.message });
      }
      const fresh = await readOrder(orderId);
      order = { status: fresh.status, voucher: result === "voucher" || Boolean(fresh.voucher), amount: fresh.amount };
      const again = await ref.get();
      data = again.exists ? again.data() : null;
    }
  }
  if (data) data = { ...data, status: oneTime.effectiveStatus(data) };
  // Al volver de la pasarela (?sync=1) se consulta el estado real, sin esperar al
  // aviso (webhook), que puede tardar. Si falla, se muestra lo guardado.
  let processing = false;
  if (data?.status === "pending" && !isMock(data) && !oneTime.isOneTime(data) && sync) {
    try {
      const { status, patch } = await remoteState(data, checkoutGateways);
      processing = status === "processing";
      if (patch) {
        await ref.set({ ...patch, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        Object.assign(data, patch);
      }
    } catch (error) {
      console.warn("AllAIs billing sync failed", { message: error?.message });
    }
  }
  // Sin suscripción propia vigente: ¿es miembro de un Plan Familiar?
  if (!data || !["active", "pending"].includes(data.status)) {
    const member = await familyMemberStatus(user);
    if (member) return member;
  }
  if (!data) return { status: "none", order };
  const toIso = (value) => (value?.toDate ? value.toDate().toISOString() : value || null);
  const planDef = plans()[data.plan] || null;
  return {
    family: isFamilyPlan(data.plan) ? family.ownerView(data) : null,
    status: data.status || "unknown",
    // PayPal ya tiene la aprobación y falta que la active.
    processing,
    plan: data.plan || null,
    planLabel: planDef ? planDef.label : null,
    amount: planDef ? planDef.amount : null,
    mock: data.mock === true,
    trialEndsAt: toIso(data.trialEndsAt),
    trialType: data.trialType || "standard",
    firstChargeAt: toIso(data.firstChargeAt),
    nextPaymentAt: toIso(data.nextPaymentAt),
    payerEmail: data.payerEmail || null,
    oneTime: oneTime.isOneTime(data),
    method: data.method || null,
    accessUntil: oneTime.isOneTime(data) ? data.accessUntil || null : null,
    order,
    updatedAt: toIso(data.updatedAt)
  };
}

// Devuelve la suscripción vigente del usuario, o un error si no hay ninguna que administrar.
async function liveSubscription(user) {
  const ref = db.collection("subscriptions").doc(user.uid);
  const snapshot = await ref.get();
  if (!snapshot.exists || !["active", "pending"].includes(oneTime.effectiveStatus(snapshot.data()))) {
    throw httpError(409, "No tienes una suscripción activa.");
  }
  return { ref, data: snapshot.data() };
}

// Una suscripción de prueba (BILLING_MOCK) no existe en Mercado Pago: solo vive en Firestore.
function isMock(data) {
  return data.mock === true || data.preapprovalId === "mock";
}

// Cancelar no borra el documento: deja el estado en `cancelled` para conservar el historial.
async function cancelSubscription(request) {
  const user = await verifyUser(request);
  if (!user) throw httpError(401, "Inicia sesión para administrar tu suscripción.");

  const { ref, data } = await liveSubscription(user);

  if (isMock(data)) {
    await ref.set({
      status: "cancelled",
      mpStatus: "cancelled",
      cancelledAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return { status: "cancelled" };
  }

  // Pago único: no hay cobro futuro que cancelar; solo se descarta un intento a medias.
  if (oneTime.isOneTime(data)) {
    if (data.status === "active") throw httpError(409, "Tu acceso es de pago único: no se renueva ni se vuelve a cobrar, así que no hay nada que cancelar.");
    const order = await readOrder(data.orderId);
    const synced = order ? await syncOneTime(order) : null;
    if (["activated", "extended"].includes(synced?.result)) throw httpError(409, "Tu pago ya se había registrado: tu acceso está activo.");
    if (order && order.status === "pending") await db.collection(oneTime.COLLECTION).doc(order.id).set({ status: "cancelled" }, { merge: true });
    await ref.set({ status: "cancelled", cancelledAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { status: "cancelled" };
  }

  // Cancelación vía PayPal
  if (data.gateway === "paypal") {
    const { cancelPayPalSubscription } = require("./paypal");
    try {
      await cancelPayPalSubscription(String(data.subscriptionId));
    } catch (err) {
      // Una suscripción que nunca se aprobó (APPROVAL_PENDING) o que ya no
      // existe no se puede cancelar en PayPal y tampoco cobra nada. En vez de
      // dejar al usuario atorado, la marcamos cancelada localmente.
      console.warn("PayPal cancel no aplicable, se marca cancelada localmente:", err.message);
    }
    await ref.set({
      status: "cancelled",
      cancelledAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return { status: "cancelled" };
  }

  // Cancelación vía Mercado Pago
  const preapproval = await mercadoPago(`/preapproval/${encodeURIComponent(String(data.preapprovalId))}`, {
    method: "PUT",
    body: JSON.stringify({ status: "cancelled" })
  });

  const status = internalStatus(preapproval.status) || "cancelled";
  await ref.set({
    status,
    mpStatus: preapproval.status || "cancelled",
    cancelledAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  return { status };
}

// Cambiar de plan reutiliza la misma suscripción: solo cambia el monto mensual.
// No se crea un preapproval nuevo, así que el usuario no vuelve a registrar su tarjeta.
async function changePlan(request) {
  const user = await verifyUser(request);
  if (!user) throw httpError(401, "Inicia sesión para cambiar de plan.");

  const planId = String(request.body?.plan || "");
  const plan = plans()[planId];
  if (!plan) throw httpError(400, "Plan no válido.");
  if (!plan.amount || plan.amount <= 0) throw httpError(503, "Este plan aún no tiene precio configurado.");
  await assertAvailable(plan.id);

  const { ref, data } = await liveSubscription(user);
  // Un pago sin terminar no se "cambia": se vuelve a empezar en /subscribe.
  if (data.status === "pending" && !isMock(data)) {
    throw httpError(409, "Tu pago anterior no se completó. Recarga la página y elige tu plan de nuevo.");
  }
  if (data.plan === plan.id) throw httpError(409, "Ya tienes ese plan.");
  if (oneTime.isOneTime(data)) throw httpError(409, "Podrás elegir otro plan cuando termine el periodo que ya pagaste.");

  if (isMock(data)) {
    await ref.set({ plan: plan.id, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { plan: plan.id, mock: true };
  }

  // Cambiar de plan directamente solo está soportado en Mercado Pago. Para
  // PayPal (que requiere su API de revise, aún no implementada) damos un
  // mensaje claro en vez del error de cobro, guiando a cancelar y resuscribirse.
  if (data.gateway === "paypal") {
    throw httpError(409, "Para cambiar de plan con PayPal, cancela tu suscripción actual y vuelve a suscribirte al plan que quieras.");
  }

  const preapproval = await mercadoPago(`/preapproval/${encodeURIComponent(String(data.preapprovalId))}`, {
    method: "PUT",
    body: JSON.stringify({
      reason: plan.label,
      external_reference: `${user.uid}|${plan.id}`,
      auto_recurring: {
        transaction_amount: plan.amount,
        currency_id: CURRENCY
      }
    })
  });

  await ref.set({
    plan: plan.id,
    mpStatus: preapproval.status || data.mpStatus || null,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  return { plan: plan.id };
}

// Ruta principal de suscripción: elige entre PayPal y Mercado Pago según el parámetro gateway.
async function createSubscription(request) {
  const gateway = String(request.body?.gateway || "mercado_pago").toLowerCase();

  if (gateway === "paypal") {
    return await createPayPalSubscription(request);
  }

  // Por defecto, Mercado Pago.
  if (gateway === "mercado_pago") {
    return await createMercadoPagoSubscription(request);
  }

  throw httpError(400, "Gateway de pago no válido. Usa 'paypal' o 'mercado_pago'.");
}

// Validación de la firma x-signature del webhook de Mercado Pago.
// La lógica vive en webhook-signature.js; aquí solo se extraen los datos del request.
function verifyWebhookSignature(request) {
  const secret = process.env.MP_WEBHOOK_SECRET;
  if (!secret) {
    console.error("AllAIs webhook: MP_WEBHOOK_SECRET no está configurado — se rechazan todas las notificaciones.");
    return false;
  }
  return verifySignature({
    signatureHeader: request.get("x-signature") || "",
    requestId: request.get("x-request-id") || "",
    dataId: request.query?.["data.id"] || request.body?.data?.id || "",
    secret
  });
}

// Delegación al handler puro (webhook-handler.js), cableando las dependencias
// de producción: Firestore real, consulta a Mercado Pago vía mercadoPago(), y
// el sentinel de serverTimestamp para updatedAt.
async function handleWebhook(request) {
  // Pagos únicos (Checkout Pro). Los cobros mensuales también generan avisos
  // "payment", pero su referencia es otra y applyPayment los ignora.
  const type = request.body?.type || request.query?.type || request.query?.topic || "";
  if (type === "payment") {
    const id = request.body?.data?.id || request.query?.["data.id"];
    if (!id) return { ignored: true, reason: "sin_id" };
    let payment;
    try {
      payment = await mercadoPago(`/v1/payments/${encodeURIComponent(String(id))}`);
    } catch (error) {
      if (error.upstream === 404) return { ignored: true, reason: "pago_inexistente" }; // aviso de prueba del panel
      throw error;
    }
    return afterApproval(await oneTime.applyPayment({ db, payment, updatedAt: FieldValue.serverTimestamp() }));
  }
  return handleWebhookPure(request, {
    dbInstance: db,
    verifyPreapproval: (id) => mercadoPago(`/preapproval/${encodeURIComponent(id)}`),
    resolvePaymentPreapproval: async (paymentId) => {
      const payment = await mercadoPago(`/authorized_payments/${encodeURIComponent(String(paymentId))}`);
      return payment?.preapproval_id ? String(payment.preapproval_id) : null;
    },
    updatedAtSentinel: FieldValue.serverTimestamp()
  });
}

// ============================================================================
// Pago único: 1 o 3 meses sin suscripción (functions/one-time.js)
// ============================================================================

async function readOrder(orderId) {
  if (!/^[A-Z0-9-]{6,20}$/.test(String(orderId || ""))) return null;
  const snapshot = await db.collection(oneTime.COLLECTION).doc(String(orderId)).get();
  return snapshot.exists ? snapshot.data() : null;
}

async function searchPayments(reference) {
  const query = new URLSearchParams({ sort: "date_created", criteria: "desc", external_reference: reference });
  const data = await mercadoPago(`/v1/payments/search?${query}`);
  return Array.isArray(data.results) ? data.results : [];
}

async function syncOneTime(order) {
  return afterApproval(await oneTime.syncOrder({ db, order, searchPayments, updatedAt: FieldValue.serverTimestamp() }));
}

function outgoingMail() {
  if (!campaign.isConfigured()) return null;
  const transport = campaign.transportFromEnv();
  const from = process.env.MAIL_FROM || `AllAIs by NNI <${process.env.SMTP_USER}>`;
  return { send: (message) => transport.sendMail({ from, ...message }), close: () => transport.close() };
}

// Tras dar el acceso: cierra la suscripción a medias (para que no se cobre después) y
// avisa por correo. Nada de esto debe tumbar una activación ya guardada.
async function afterApproval(outcome) {
  if (outcome.result === "review") console.error("AllAIs: pago único por revisar en /admin", { orderId: outcome.order?.id });
  if (!["activated", "extended"].includes(outcome.result)) return outcome;
  console.log("AllAIs pago único activado", { orderId: outcome.order.id, uid: outcome.order.uid, result: outcome.result });
  if (outcome.supersede) {
    try {
      if (outcome.supersede.gateway === "paypal") await checkoutGateways.cancelPayPal(String(outcome.supersede.subscriptionId));
      else await checkoutGateways.cancelPreapproval(String(outcome.supersede.preapprovalId));
    } catch (error) {
      console.warn("AllAIs: no se cerró la suscripción a medias", { uid: outcome.order.uid, message: error?.message });
    }
  }
  const mail = outgoingMail();
  if (mail) {
    try {
      await mail.send({ to: outcome.order.email, ...followUp.activationMail(outcome.order) });
    } catch (error) {
      console.warn("AllAIs: no salió el correo de activación", { message: error?.message });
    } finally {
      mail.close();
    }
  }
  return outcome;
}

function pricedPlan(planId) {
  const plan = plans()[String(planId || "")];
  if (!plan) throw httpError(400, "Plan no válido.");
  if (!plan.amount || plan.amount <= 0) throw httpError(503, "Este plan aún no tiene precio configurado.");
  return plan;
}

const createPreference = (body) => mercadoPago("/checkout/preferences", { method: "POST", body: JSON.stringify(body) });

async function createOneTimeCheckout(request) {
  const user = await verifyUser(request);
  if (!user) throw httpError(401, "Inicia sesión con tu correo verificado para pagar.");
  const plan = pricedPlan(request.body?.plan);
  const months = oneTime.parseMonths(request.body?.months);
  const method = request.body?.method === "transferencia" ? "transferencia" : "mercado_pago";
  const transfer = method === "transferencia" ? oneTime.transferConfig() : null;
  if (method === "transferencia" && !transfer) throw httpError(503, "El pago por transferencia no está disponible por ahora.");

  const ref = db.collection("subscriptions").doc(user.uid);
  const snapshot = await ref.get();
  const saved = snapshot.exists ? snapshot.data() : null;
  // Renovar: quien sigue activo con pago único suma meses al mismo plan y conserva su precio.
  const renewing = oneTime.isOneTime(saved) && oneTime.effectiveStatus(saved) === "active";
  if (renewing && saved.plan !== plan.id) throw httpError(409, "Podrás elegir otro plan cuando termine el periodo que ya pagaste.");
  if (!renewing) {
    await assertAvailable(plan.id);
    await clearForCheckout(user.uid);
  }

  const order = await oneTime.createOrder({
    db, user, plan, months, method, createPreference, site: SITE,
    origin: renewing ? "renovacion" : "web",
    reuseId: saved?.lastOrderId || null
  });
  await ref.set(renewing ? { lastOrderId: order.id } : {
    uid: user.uid,
    email: user.email,
    plan: plan.id,
    gateway: oneTime.GATEWAY,
    method,
    orderId: order.id,
    lastOrderId: order.id,
    preapprovalId: null,
    subscriptionId: null,
    payerEmail: null,
    status: "pending",
    mock: false,
    mpStatus: null,
    paypalStatus: null,
    trialEndsAt: null,
    trialType: "none",
    firstChargeAt: null,
    nextPaymentAt: null,
    accessUntil: null,
    checkoutStartedAt: new Date().toISOString(),
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  return {
    orderId: order.id,
    amount: order.amount,
    months: order.months,
    initPoint: order.initPoint || null,
    transfer: transfer ? oneTime.transferInstructions(order, transfer) : null
  };
}

// ---------- Panel /admin.html ----------

async function adminOneTime(request, action) {
  const user = await verifyUser(request);
  if (!user || !isAdminEmail(user.email)) throw httpError(403, "Solo administradores.");
  const updatedAt = FieldValue.serverTimestamp();

  if (action === "list") {
    const snapshot = await db.collection(oneTime.COLLECTION).orderBy("createdAt", "desc").limit(200).get();
    // Los enlaces que el sistema manda por correo y nadie ha usado no son pagos por atender.
    const orders = snapshot.docs.map((doc) => doc.data())
      .filter((o) => !(o.method === "mercado_pago" && o.origin !== "web" && ["pending", "expired"].includes(o.status) && !o.voucher))
      .map(({ id, email, plan, months, amount, method, origin, status, voucher, createdAt, paidAt, accessUntil, reviewReason }) =>
        ({ id, email, plan, months, amount, method, origin, status, voucher: Boolean(voucher), createdAt, paidAt: paidAt || null, accessUntil: accessUntil || null, reviewReason: reviewReason || null }));
    return { orders, transferReady: Boolean(oneTime.transferConfig()) };
  }

  let orderId = String(request.body?.orderId || "").trim().toUpperCase();
  if (action === "activate" && !orderId) {
    // Pagó sin pasar por la web: se registra la orden a su nombre y se activa.
    const email = String(request.body?.email || "").trim().toLowerCase();
    const plan = pricedPlan(request.body?.plan);
    const months = oneTime.parseMonths(request.body?.months);
    let account;
    try {
      account = await getAuth().getUserByEmail(email);
    } catch {
      throw httpError(404, "Ese correo no tiene cuenta en AllAIs. Pídele que entre una vez con Google.");
    }
    const order = await oneTime.createOrder({ db, user: { uid: account.uid, email }, plan, months, method: "transferencia", origin: "admin", site: SITE });
    orderId = order.id;
  }
  const order = await readOrder(orderId);
  if (!order) throw httpError(404, "No existe esa referencia.");
  if (action === "activate") {
    if (order.method !== "transferencia") throw httpError(409, "Los pagos de Mercado Pago se activan solos.");
    const outcome = await afterApproval(await oneTime.approveOrder({ db, orderId, by: user.email, updatedAt }));
    return { result: outcome.result, order: outcome.order };
  }
  // reject: descarta una transferencia pendiente o quita un acceso dado por error.
  if (order.status === "pending") {
    await db.collection(oneTime.COLLECTION).doc(orderId).set({ status: "cancelled", rejectedBy: user.email }, { merge: true });
    return { result: "rejected" };
  }
  const outcome = await oneTime.revokeOrder({ db, orderId, by: user.email, updatedAt });
  return { result: outcome.result };
}

// ---------- Tareas periódicas ----------

async function runPaymentFollowUps() {
  const mail = outgoingMail();
  try {
    return await followUp.runFollowUps({
      db,
      sendMail: mail ? mail.send : null,
      sync: syncOneTime,
      checkPending: async (uid, data) => {
        if (oneTime.isOneTime(data)) {
          if (data.method === "transferencia") return "transferencia";
          const order = await readOrder(data.orderId);
          if (!order) return "pending";
          const { result } = await syncOneTime(order);
          return result === "unpaid" ? "pending" : result;
        }
        const { status, patch } = await remoteState(data, checkoutGateways);
        if (patch) await db.collection("subscriptions").doc(uid).set({ ...patch, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        return status;
      },
      createLink: async (user, planId, origin, reuseId, { renewing = false } = {}) => {
        let plan;
        try {
          plan = pricedPlan(planId);
          if (!renewing) await assertAvailable(plan.id);
        } catch {
          return null; // la promoción cerró: no se ofrece un precio que ya no existe
        }
        return oneTime.createOrder({ db, user, plan, months: 1, method: "mercado_pago", createPreference, site: SITE, origin, reuseId });
      }
    });
  } finally {
    if (mail) mail.close();
  }
}

// ============================================================================
// PayPal Subscriptions API
// ============================================================================

async function createPayPalSubscription(request) {
  if (!isPayPalConfigured()) {
    throw httpError(503, "PayPal no está configurado (credenciales faltantes).");
  }

  const user = await verifyUser(request);
  if (!user) throw httpError(401, "Inicia sesión con tu correo verificado para suscribirte.");

  const planId = String(request.body?.plan || "");
  const plan = plans()[planId];
  if (!plan) throw httpError(400, "Plan no válido.");
  if (!plan.amount || plan.amount <= 0) throw httpError(503, "Este plan aún no tiene precio configurado.");
  await assertAvailable(plan.id);

  // Validar que el plan existe en PayPal (su PAYPAL_PLAN_* está definida)
  const paypalPlanId = planIdFor(planId);
  if (!paypalPlanId) {
    throw httpError(503, `Este plan no está disponible en PayPal aún. Plan: ${planId}`);
  }

  // Resuelve las fechas de prueba igual que MP: 3 días o hasta el cierre de la promo.
  const launchFreeTrial = Boolean(request.body?.launchFreeTrial);
  const schedule = resolveTrialSchedule({ launchFreeTrial, planId: plan.id, trialDays: TRIAL_DAYS });
  if (schedule.error) throw httpError(schedule.error.status, schedule.error.message);
  const { trialType } = schedule;
  // PayPal exige una fecha de inicio futura: sin prueba, arranca en 5 minutos.
  const startDate = schedule.startDate || new Date(Date.now() + 5 * 60 * 1000).toISOString();

  await clearForCheckout(user.uid);

  // Crea la suscripción en PayPal.
  let subscriptionId, approvalUrl;
  try {
    const result = await createPayPalSubscriptionRemote({
      planId: plan.id,
      startDate,
      customerId: user.uid,
      planName: plan.label,
      subscriberEmail: user.email
    });
    subscriptionId = result.subscriptionId;
    approvalUrl = result.approvalUrl;
  } catch (error) {
    console.error("PayPal createSubscription error:", error.message);
    throw httpError(502, "No pudimos crear tu suscripción en PayPal. Inténtalo de nuevo.");
  }

  // Guarda el documento en Firestore en estado "pending" (a la espera del webhook).
  await db.collection("subscriptions").doc(user.uid).set({
    email: user.email,
    uid: user.uid,
    plan: plan.id,
    subscriptionId: String(subscriptionId),
    gateway: "paypal",
    preapprovalId: null,
    lastVerifiedAt: null,
    status: "pending",
    paypalStatus: "APPROVAL_PENDING",
    trialEndsAt: startDate,
    trialType,
    firstChargeAt: startDate,
    checkoutStartedAt: new Date().toISOString(),
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  // Devolver approvalUrl para que el frontend redirija al usuario a PayPal.
  return { subscriptionId, approvalUrl, trialType };
}

// Webhook de PayPal. La firma se verifica contra la API de PayPal misma
// (no localmente como en MP): enviamos los headers y el body, PayPal confirma.
async function handlePayPalWebhookRequest(request) {
  if (!isPayPalConfigured()) {
    console.warn("PayPal webhook: no configurado — rechazando evento.");
    return { ignored: true, reason: "not_configured" };
  }

  const eventBody = request.body || {};

  // Verifica la firma contra la API de PayPal (incluye cert-url y auth-algo,
  // que antes faltaban). verifyPayPalWebhookSignature recibe un objeto.
  const isValid = await verifyPayPalWebhookSignature({
    transmissionId: request.get("paypal-transmission-id") || "",
    transmissionTime: request.get("paypal-transmission-time") || "",
    signature: request.get("paypal-transmission-sig") || "",
    certUrl: request.get("paypal-cert-url") || "",
    authAlgo: request.get("paypal-auth-algo") || "",
    webhookId: process.env.PAYPAL_WEBHOOK_ID || "",
    eventBody
  });

  if (!isValid) {
    console.warn("PayPal webhook: firma inválida o PAYPAL_WEBHOOK_ID no configurado.");
    return { ignored: true, reason: "invalid_signature" };
  }

  // Delega al handler puro.
  return await handlePayPalWebhook(eventBody, {
    dbInstance: db,
    getPayPalSubscription: (id) => getPayPalSubscriptionRemote(id),
    updatedAtSentinel: FieldValue.serverTimestamp()
  });
}

exports.billing = onRequest({
  region: "us-central1",
  timeoutSeconds: 60,
  secrets: ["MERCADOPAGO_ACCESS_TOKEN", "MP_WEBHOOK_SECRET", "PAYPAL_CLIENT_ID", "PAYPAL_CLIENT_SECRET"]
}, async (request, response) => {
  const origin = request.get("origin");
  if (allowedOrigins.has(origin)) {
    response.set("Access-Control-Allow-Origin", origin);
    response.set("Vary", "Origin");
    response.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    response.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  }
  if (request.method === "OPTIONS") {
    response.status(204).send("");
    return;
  }

  try {
    const path = request.path.replace(/^\/billing/, "") || "/";

    if (path === "/subscribe" && request.method === "POST") {
      sendJson(response, 200, { ok: true, ...(await createSubscription(request)) });
      return;
    }
    if (path === "/change" && request.method === "POST") {
      sendJson(response, 200, { ok: true, ...(await changePlan(request)) });
      return;
    }
    if (path === "/cancel" && request.method === "POST") {
      sendJson(response, 200, { ok: true, ...(await cancelSubscription(request)) });
      return;
    }
    if (path === "/status" && request.method === "GET") {
      sendJson(response, 200, { ok: true, transferReady: Boolean(oneTime.transferConfig()), ...(await subscriptionStatus(request)) });
      return;
    }
    if (path === "/one-time" && request.method === "POST") {
      sendJson(response, 200, { ok: true, ...(await createOneTimeCheckout(request)) });
      return;
    }
    if (path === "/admin/orders" && request.method === "GET") {
      sendJson(response, 200, { ok: true, ...(await adminOneTime(request, "list")) });
      return;
    }
    if (path === "/admin/activate" && request.method === "POST") {
      sendJson(response, 200, { ok: true, ...(await adminOneTime(request, "activate")) });
      return;
    }
    if (path === "/admin/reject" && request.method === "POST") {
      sendJson(response, 200, { ok: true, ...(await adminOneTime(request, "reject")) });
      return;
    }
    if (path === "/family" && request.method === "GET") {
      sendJson(response, 200, { ok: true, ...(await familyRequest(request, "view")) });
      return;
    }
    if (path === "/family/add" && request.method === "POST") {
      sendJson(response, 200, { ok: true, ...(await familyRequest(request, "add")) });
      return;
    }
    if (path === "/family/remove" && request.method === "POST") {
      sendJson(response, 200, { ok: true, ...(await familyRequest(request, "remove")) });
      return;
    }
    if (path === "/founder" && request.method === "GET") {
      // Público y sin datos personales: solo cuántos lugares de Precio fundador quedan.
      response.set("Cache-Control", "public, max-age=60");
      sendJson(response, 200, { ok: true, ...founderStatus(await founderTaken()) });
      return;
    }
    if (path === "/webhook" && request.method === "POST") {
      // Validar la firma antes de procesar. Sin firma válida, se rechaza con 401.
      // En modo mock no hay webhook real, pero la firma se valida igual si llega.
      if (!MOCK_MODE && !verifyWebhookSignature(request)) {
        console.warn("AllAIs webhook: firma x-signature inválida o ausente — solicitud rechazada.");
        sendJson(response, 401, { ok: false, error: "Firma inválida." });
        return;
      }
      // Mercado Pago reintenta si no recibe 200/201; los eventos ignorados también responden 200.
      await handleWebhook(request);
      response.status(200).send("ok");
      return;
    }
    if (path === "/paypal/subscribe" && request.method === "POST") {
      sendJson(response, 200, { ok: true, ...(await createPayPalSubscription(request)) });
      return;
    }
    if (path === "/paypal/webhook" && request.method === "POST") {
      // Validar la firma contra PayPal. La respuesta va siempre en 200 para que PayPal no reintente.
      // Los eventos ignorados (no relevantes, sin custom_id, etc.) se descartan silenciosamente.
      await handlePayPalWebhookRequest(request);
      response.status(200).send("ok");
      return;
    }
    sendJson(response, 404, { ok: false, error: "Ruta de cobros no encontrada." });
  } catch (error) {
    console.error("AllAIs billing error", { message: error?.message, path: request.path });
    sendJson(response, error.status || 500, {
      ok: false,
      error: error.status ? error.message : "Ocurrió un error al procesar el cobro."
    });
  }
});

exports.runPaymentFollowUps = runPaymentFollowUps;
exports.fetchPreapproval = fetchPreapproval;
exports.verifyWebhookSignature = verifyWebhookSignature;
exports.handleWebhook = handleWebhook;
exports.internalStatus = internalStatus;
exports.handlePayPalWebhookRequest = handlePayPalWebhookRequest;
