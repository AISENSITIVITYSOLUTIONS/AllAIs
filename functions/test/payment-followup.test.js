const test = require("node:test");
const assert = require("node:assert/strict");
const { FakeFirestore } = require("./fake-firestore");
const { runFollowUps } = require("../payment-followup");
const { mailingId } = require("../campaign");

const NOW = new Date("2027-01-05T21:00:00Z");
const ago = (minutes) => new Date(NOW.getTime() - minutes * 60000).toISOString();
const pendingSub = (extra = {}) => ({ status: "pending", plan: "lanzamiento", email: "ana@example.com", gateway: "mercado_pago", preapprovalId: "p1", checkoutStartedAt: ago(15), ...extra });

async function run(db, extra = {}) {
  const sent = [];
  const stats = await runFollowUps({
    db, now: NOW, env: {},
    sendMail: async (m) => { sent.push(m); },
    sync: async () => ({ result: "unpaid" }),
    checkPending: async () => "pending",
    createLink: async (user, plan) => ({ id: "ALL-X", plan, amount: 99, email: user.email, initPoint: "https://mp/pagar" }),
    ...extra
  });
  return { stats, sent };
}

test("a quien no terminó le llega un solo correo con el enlace directo", async () => {
  const db = new FakeFirestore();
  db.seed("subscriptions/u1", pendingSub());
  const first = await run(db);
  assert.equal(first.sent.length, 1);
  assert.match(first.sent[0].text, /https:\/\/mp\/pagar/);
  assert.match(first.sent[0].text, /api\/baja\?u=[a-f0-9]{32}/);
  assert.equal((await run(db)).sent.length, 0);
});

test("no se escribe antes de 10 minutos, a intentos viejos, a bajas, ni a administradores", async () => {
  for (const extra of [{ checkoutStartedAt: ago(5) }, { checkoutStartedAt: undefined }, { checkoutStartedAt: ago(2000) }, { email: "fdealbam@nni.ai" }]) {
    const db = new FakeFirestore();
    db.seed("subscriptions/u1", pendingSub(extra));
    assert.equal((await run(db)).sent.length, 0, JSON.stringify(extra));
  }
  const db = new FakeFirestore();
  db.seed("subscriptions/u1", pendingSub());
  db.seed(`mailing/${mailingId("ana@example.com")}`, { optOut: true });
  assert.equal((await run(db)).sent.length, 0);
});

test("quien ya pagó o tiene su ficha no recibe seguimiento", async () => {
  for (const state of ["active", "voucher", "transferencia", "processing"]) {
    const db = new FakeFirestore();
    db.seed("subscriptions/u1", pendingSub());
    assert.equal((await run(db, { checkPending: async () => state })).sent.length, 0, state);
  }
});

test("si el correo falla se vuelve a intentar después", async () => {
  const db = new FakeFirestore();
  db.seed("subscriptions/u1", pendingSub());
  const bad = await run(db, { sendMail: async () => { throw new Error("timeout"); } });
  assert.equal(bad.stats.errors, 1);
  assert.equal((await run(db)).sent.length, 1);
});

test("recuerda renovar una vez y avisa al terminar, marcando el vencimiento", async () => {
  const db = new FakeFirestore();
  const prepaid = { status: "active", gateway: "pago_unico", plan: "lanzamiento", email: "ana@example.com" };
  db.seed("subscriptions/u1", { ...prepaid, accessUntil: ago(-2 * 1440) });
  const soon = await run(db);
  assert.match(soon.sent[0].subject, /por terminar/);
  assert.equal((await run(db)).sent.length, 0);
  db.seed("subscriptions/u1", { ...prepaid, accessUntil: ago(30) });
  const done = await run(db);
  assert.match(done.sent[0].subject, /terminó/);
  assert.equal(db.docs.get("subscriptions/u1").data.status, "expired");
});

test("las órdenes viejas sin pagar se cierran", async () => {
  const db = new FakeFirestore();
  db.seed("oneTimePayments/A", { id: "A", status: "pending", method: "mercado_pago", createdAt: ago(11 * 1440) });
  db.seed("oneTimePayments/B", { id: "B", status: "pending", method: "transferencia", createdAt: ago(1440) });
  await run(db);
  assert.equal(db.docs.get("oneTimePayments/A").data.status, "expired");
  assert.equal(db.docs.get("oneTimePayments/B").data.status, "pending");
});
