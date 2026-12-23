// Pagos a medias (pending-checkout.js): retomar, no cobrar dos veces y no dejar
// que el aviso de un intento viejo pise al vigente.

const test = require("node:test");
const assert = require("node:assert/strict");

const { FakeFirestore } = require("./fake-firestore");
const { remoteState, preparePending } = require("../pending-checkout");
const { handleWebhook } = require("../webhook-handler");
const { handlePayPalWebhook } = require("../paypal-webhook-handler");

const AHORA = new Date("2026-12-23T18:00:00Z");
const MP = { status: "pending", gateway: "mercado_pago", preapprovalId: "viejo" };
const PP = { status: "pending", gateway: "paypal", subscriptionId: "I-VIEJO" };

function pasarelas({ mp = null, pp = null, falla = false } = {}) {
  const canceladas = [];
  const cancelar = async (id) => { canceladas.push(id); if (falla) throw new Error("no se pudo"); };
  return { canceladas, now: () => AHORA, getPreapproval: async () => mp, getPayPal: async () => pp, cancelPreapproval: cancelar, cancelPayPal: cancelar };
}

test("un pago a medias en Mercado Pago se cancela y permite empezar otro", async () => {
  const g = pasarelas({ mp: { status: "pending" } });
  assert.deepEqual(await preparePending(MP, g), { action: "replace" });
  assert.deepEqual(g.canceladas, ["viejo"]);
});

test("si Mercado Pago ya lo autorizó, no se cancela ni se cobra otra vez", async () => {
  const g = pasarelas({ mp: { status: "authorized", next_payment_date: "2026-12-26" } });
  const r = await preparePending(MP, g);
  assert.equal(r.action, "active");
  assert.equal(r.patch.status, "active");
  assert.equal(r.patch.nextPaymentAt, "2026-12-26");
  assert.deepEqual(g.canceladas, []);
});

test("si Mercado Pago no puede cancelar el anterior, no se crea otro", async () => {
  await assert.rejects(preparePending(MP, pasarelas({ mp: { status: "pending" }, falla: true })));
});

test("PayPal sin aprobar o inexistente se puede reemplazar", async () => {
  assert.equal((await preparePending(PP, pasarelas({ pp: { status: "APPROVAL_PENDING" }, falla: true }))).action, "replace");
  assert.equal((await preparePending(PP, pasarelas({ pp: null }))).action, "replace");
});

test("PayPal aprobado pero aún sin activar no se reemplaza", async () => {
  const g = pasarelas({ pp: { status: "APPROVED" } });
  assert.equal((await preparePending(PP, g)).action, "processing");
  assert.deepEqual(g.canceladas, []);
});

test("remoteState no propone cambios mientras siga pendiente", async () => {
  assert.deepEqual(await remoteState(MP, pasarelas({ mp: { status: "pending" } })), { status: "pending", patch: null });
});

async function avisoMp(db, id, status) {
  return handleWebhook({ body: { type: "subscription_preapproval", data: { id } }, query: {} }, {
    dbInstance: db, now: () => AHORA, log: () => {},
    verifyPreapproval: async () => ({ id, status, external_reference: "u1|lanzamiento" })
  });
}

test("cancelar el intento viejo no cancela el nuevo", async () => {
  const db = new FakeFirestore();
  db.seed("subscriptions/u1", { ...MP, preapprovalId: "nuevo" });
  assert.equal((await avisoMp(db, "viejo", "cancelled")).reason, "intento_anterior");
  assert.equal(db.docs.get("subscriptions/u1").data.status, "pending");
  await avisoMp(db, "nuevo", "authorized");
  assert.equal(db.docs.get("subscriptions/u1").data.status, "active");
});

test("un aviso viejo de Mercado Pago no pisa una suscripción de PayPal", async () => {
  const db = new FakeFirestore();
  db.seed("subscriptions/u1", { ...PP, status: "active" });
  await avisoMp(db, "viejo", "cancelled");
  await avisoMp(db, "viejo", "authorized");
  const data = db.docs.get("subscriptions/u1").data;
  assert.equal(data.gateway, "paypal");
  assert.equal(data.subscriptionId, "I-VIEJO");
  assert.equal(data.status, "active");
});

test("un aviso viejo de PayPal no pisa el intento vigente de Mercado Pago", async () => {
  const db = new FakeFirestore();
  db.seed("subscriptions/u1", { ...MP, preapprovalId: "nuevo" });
  const r = await handlePayPalWebhook({ event_type: "BILLING.SUBSCRIPTION.CANCELLED", resource: { id: "I-VIEJO" } }, {
    dbInstance: db, log: () => {},
    getPayPalSubscription: async () => ({ id: "I-VIEJO", status: "CANCELLED", custom_id: "u1|lanzamiento" })
  });
  assert.equal(r.reason, "intento_anterior");
  assert.equal(db.docs.get("subscriptions/u1").data.preapprovalId, "nuevo");
});
