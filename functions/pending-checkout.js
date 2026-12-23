// Qué hacer con un pago que se quedó a medias.
//
// Al pulsar pagar se guarda la suscripción como "pending" y la persona se va a
// Mercado Pago o PayPal. Si no termina, ese registro no debe impedirle volver a
// intentarlo: antes se rechazaba con "Ya tienes una suscripción activa o
// pendiente" y no había forma de retomar el pago.
//
// Lógica con las pasarelas inyectadas, para probarla sin red ni firebase-admin.

const { mapSubscriptionStatus } = require("./paypal-status");
const { internalStatus } = require("./webhook-handler");

const isPayPal = (data) => data?.gateway === "paypal";

/**
 * Estado real, según la pasarela, de una suscripción guardada como pendiente.
 * Devuelve { status, patch }: status es "active" | "processing" | "pending" |
 * "paused" | "cancelled" | "unknown" | "missing"; patch es lo que hay que
 * guardar si ya está activa (null en los demás casos).
 *
 * "processing" es una aprobación de PayPal que todavía no se activa: la persona
 * ya terminó su parte y no debe pagar otra vez.
 */
async function remoteState(data, { getPreapproval, getPayPal, now = () => new Date() }) {
  const verifiedAt = now().toISOString();
  if (isPayPal(data)) {
    const remote = data.subscriptionId ? await getPayPal(String(data.subscriptionId)) : null;
    if (!remote) return { status: "missing", patch: null };
    if (String(remote.status).toUpperCase() === "APPROVED") return { status: "processing", patch: null };
    const status = mapSubscriptionStatus(remote.status);
    return {
      status,
      patch: status === "active" ? { status, paypalStatus: remote.status, lastVerifiedAt: verifiedAt } : null
    };
  }
  const remote = data?.preapprovalId ? await getPreapproval(String(data.preapprovalId)) : null;
  if (!remote) return { status: "missing", patch: null };
  const status = internalStatus(remote.status);
  return {
    status,
    patch: status === "active"
      ? { status, mpStatus: remote.status, nextPaymentAt: remote.next_payment_date || null, lastVerifiedAt: verifiedAt }
      : null
  };
}

/**
 * Prepara un intento nuevo cuando ya existe uno pendiente.
 *   { action: "active", patch }  ya había pagado: se guarda y no se cobra otra vez
 *   { action: "processing" }     PayPal lo está activando
 *   { action: "replace" }        el intento anterior quedó cerrado; se puede crear otro
 *
 * El intento anterior se cancela ANTES de crear el nuevo, para que un enlace viejo
 * no termine en dos suscripciones. En Mercado Pago un fallo al cancelar se propaga
 * (se puede reintentar). PayPal no deja cancelar lo que nunca se aprobó, y eso
 * tampoco cobra, así que ahí el fallo no detiene el flujo.
 */
async function preparePending(data, gateways) {
  const { status, patch } = await remoteState(data, gateways);
  if (status === "active") return { action: "active", patch };
  if (status === "processing") return { action: "processing" };
  if (status === "missing" || status === "cancelled") return { action: "replace" };
  if (isPayPal(data)) {
    try {
      await gateways.cancelPayPal(String(data.subscriptionId));
    } catch (error) {
      console.warn("AllAIs: PayPal no canceló el intento anterior", error?.message);
    }
  } else {
    await gateways.cancelPreapproval(String(data.preapprovalId));
  }
  return { action: "replace" };
}

/**
 * ¿Una notificación habla de un intento que ya no es el vigente? Cancelar el
 * intento viejo genera un aviso "cancelled" que no debe pisar al nuevo.
 * `id` es el de la suscripción notificada y `currentId` el guardado para esa
 * misma pasarela (vacío si la vigente es de la otra).
 * Una activación tardía sí se acepta, salvo que ya haya otra activa.
 */
function isStaleNotice({ previousStatus, currentId, otherId, id, newStatus }) {
  if (!currentId && !otherId) return false;
  if (currentId && String(currentId) === String(id)) return false;
  if (newStatus !== "active") return true;
  return previousStatus === "active";
}

module.exports = { remoteState, preparePending, isStaleNotice };
