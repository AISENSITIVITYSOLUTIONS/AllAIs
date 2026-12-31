const test = require("node:test");
const assert = require("node:assert/strict");
const { FakeFirestore } = require("./fake-firestore");
const oneTime = require("../one-time");
const { resolveEntitlement } = require("../entitlements");
const { handleWebhook } = require("../webhook-handler");

const NOW = new Date("2027-01-05T21:00:00Z"); // 15:00 en CDMX
const PLAN = { id: "lanzamiento", label: "AllAIs · Plan Lanzamiento", amount: 99 };
const USER = { uid: "u1", email: "ana@example.com" };
const SITE = "https://allais.nni.ai";
const sub = (db) => db.docs.get("subscriptions/u1")?.data;

async function order(db, extra = {}) {
  return oneTime.createOrder({
    db, user: USER, plan: PLAN, months: 1, method: "mercado_pago", site: SITE, now: NOW,
    createPreference: async (body) => { db.preference = body; return { id: "pref1", init_point: "https://mp/x" }; },
    ...extra
  });
}
const payment = (o, extra = {}) => ({ id: 77, status: "approved", currency_id: "MXN", transaction_amount: o.amount, external_reference: `unico:${o.id}`, ...extra });

test("la orden cobra precio por meses y manda la referencia a Mercado Pago", async () => {
  const db = new FakeFirestore();
  const o = await order(db, { months: 3 });
  assert.equal(o.amount, 297);
  assert.equal(db.preference.items[0].unit_price, 297);
  assert.equal(db.preference.external_reference, `unico:${o.id}`);
  assert.match(db.preference.date_of_expiration, /^2027-01-10T21:00:00\.000\+00:00$/);
  await assert.rejects(order(db, { months: 12 }), /1 o 3 meses/);
});

test("un pago aprobado da acceso hasta el mismo día del mes siguiente y repetir el aviso no suma", async () => {
  const db = new FakeFirestore();
  const o = await order(db);
  assert.equal((await oneTime.applyPayment({ db, payment: payment(o), now: NOW })).result, "activated");
  assert.equal(sub(db).accessUntil, "2027-02-06T06:00:00.000Z"); // incluye completo el 5 de febrero
  assert.equal((await oneTime.applyPayment({ db, payment: payment(o), now: NOW })).result, "already");
  assert.equal(sub(db).paidMonths, 1);
});

test("dos avisos simultáneos activan una sola vez", async () => {
  const db = new FakeFirestore();
  const o = await order(db);
  const results = await Promise.all([1, 2, 3].map(() => oneTime.approveOrder({ db, orderId: o.id, by: "x", now: NOW })));
  assert.deepEqual(results.map((r) => r.result).sort(), ["activated", "already", "already"]);
  assert.equal(sub(db).paidMonths, 1);
});

test("el acceso vence solo y no abre un cupo nuevo el último día", async () => {
  const db = new FakeFirestore();
  const o = await order(db);
  await oneTime.applyPayment({ db, payment: payment(o), now: NOW });
  const at = (iso) => resolveEntitlement({ db, uid: "u1", freeDaily: 2, now: new Date(iso) });
  const first = await at("2027-01-10T18:00:00Z");
  const last = await at("2027-02-06T05:00:00Z");
  assert.equal(first.planId, "lanzamiento");
  assert.equal(last.planId, "lanzamiento");
  assert.equal(last.cycle.key, first.cycle.key);
  const after = await at("2027-02-06T06:00:01Z");
  assert.equal(after.source, "free");
  assert.equal(after.reason, "status_expired");
});

test("renovar suma al final del periodo y abre el siguiente ciclo", async () => {
  const db = new FakeFirestore();
  const a = await order(db);
  await oneTime.applyPayment({ db, payment: payment(a), now: NOW });
  const later = new Date("2027-02-03T18:00:00Z");
  const b = await order(db, { now: later });
  assert.equal((await oneTime.applyPayment({ db, payment: payment(b, { id: 78 }), now: later })).result, "extended");
  assert.equal(sub(db).accessUntil, "2027-03-06T06:00:00.000Z");
  const e = await resolveEntitlement({ db, uid: "u1", freeDaily: 2, now: new Date("2027-02-10T18:00:00Z") });
  assert.equal(e.cycle.key, "2027-02-05");
});

test("monto menor, otra moneda o referencia ajena no dan acceso", async () => {
  const db = new FakeFirestore();
  const o = await order(db);
  assert.equal((await oneTime.applyPayment({ db, payment: payment(o, { external_reference: "u1|lanzamiento" }), now: NOW })).result, "ignored");
  assert.equal((await oneTime.applyPayment({ db, payment: payment(o, { transaction_amount: 9 }), now: NOW })).result, "review");
  assert.equal(sub(db), undefined);
});

test("quien paga con otra suscripción activa queda por revisar, sin perder su plan", async () => {
  const db = new FakeFirestore();
  db.seed("subscriptions/u1", { status: "active", plan: "profesional_2", gateway: "mercado_pago", preapprovalId: "p1" });
  const o = await order(db);
  assert.equal((await oneTime.applyPayment({ db, payment: payment(o), now: NOW })).result, "review");
  assert.equal(sub(db).plan, "profesional_2");
});

test("activar cierra la suscripción a medias y su aviso de cancelación no quita el acceso", async () => {
  const db = new FakeFirestore();
  db.seed("subscriptions/u1", { status: "pending", plan: "lanzamiento", gateway: "mercado_pago", preapprovalId: "p1" });
  const o = await order(db);
  const outcome = await oneTime.applyPayment({ db, payment: payment(o), now: NOW });
  assert.equal(outcome.supersede.preapprovalId, "p1");
  const notice = await handleWebhook({ body: { type: "subscription_preapproval", data: { id: "p1" } } }, {
    dbInstance: db, verifyPreapproval: async () => ({ id: "p1", status: "cancelled", external_reference: "u1|lanzamiento" }), log: () => {}
  });
  assert.equal(notice.reason, "intento_anterior");
  assert.equal(sub(db).status, "active");
});

test("una devolución retira solo los meses de esa orden", async () => {
  const db = new FakeFirestore();
  const a = await order(db);
  const b = await order(db, { months: 3 });
  await oneTime.applyPayment({ db, payment: payment(a), now: NOW });
  await oneTime.applyPayment({ db, payment: payment(b, { id: 78 }), now: NOW });
  await oneTime.applyPayment({ db, payment: payment(b, { id: 78, status: "refunded" }), now: NOW });
  assert.equal(sub(db).accessUntil, "2027-02-06T06:00:00.000Z");
  await oneTime.applyPayment({ db, payment: payment(a, { status: "charged_back" }), now: NOW });
  assert.equal(sub(db).status, "cancelled");
});

test("la revisión encuentra el pago aunque no llegue el aviso y reconoce la ficha pendiente", async () => {
  const db = new FakeFirestore();
  const o = await order(db);
  const sync = (list) => oneTime.syncOrder({ db, order: o, searchPayments: async () => list, now: NOW });
  assert.equal((await sync([])).result, "unpaid");
  assert.equal((await sync([payment(o, { status: "pending" })])).result, "voucher");
  assert.equal((await sync([payment(o, { status: "rejected" }), payment(o)])).result, "activated");
});

test("un enlace reciente se reutiliza, pero no el de otra persona ni otro monto", async () => {
  const db = new FakeFirestore();
  const o = await order(db);
  assert.equal((await order(db, { reuseId: o.id })).id, o.id);
  assert.notEqual((await order(db, { reuseId: o.id, months: 3 })).id, o.id);
  assert.notEqual((await order(db, { reuseId: o.id, user: { uid: "u2", email: "b@example.com" } })).id, o.id);
});

test("la transferencia solo se ofrece con datos completos y CLABE válida", () => {
  // CLABE de ejemplo pública (documentación de STP), no es una cuenta de NNI.
  const env = { TRANSFER_CLABE: "032180000118359719", TRANSFER_BANK: "Banco", TRANSFER_HOLDER: "NNI", PAGO_WHATSAPP: "5215500000000" };
  assert.ok(oneTime.transferConfig(env));
  assert.equal(oneTime.transferConfig({ ...env, TRANSFER_CLABE: "032180000118359718" }), null);
  assert.equal(oneTime.transferConfig({ ...env, PAGO_WHATSAPP: "" }), null);
  const info = oneTime.transferInstructions({ id: "ALL-ABCD2345", plan: "lanzamiento", months: 1, amount: 99, email: "a@b.co" }, oneTime.transferConfig(env));
  assert.match(decodeURIComponent(info.whatsappUrl), /ALL-ABCD2345/);
});
