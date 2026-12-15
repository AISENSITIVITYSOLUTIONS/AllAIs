const test = require("node:test");
const assert = require("node:assert/strict");
const { pctChange, compareTotals, summarizeSubscriptions, buildEvaluation } = require("../admin-insights");

test("pctChange maneja base cero y redondea a un decimal", () => {
  assert.equal(pctChange(150, 100), 50);
  assert.equal(pctChange(0, 0), 0);
  assert.equal(pctChange(5, 0), null);
  assert.equal(pctChange(1, 3), -66.7);
});

test("compareTotals omite métricas sin dato actual", () => {
  const out = compareTotals({ visits: 10, uniqueEmails: 5, queries: 0, newAccounts: null }, { visits: 5, uniqueEmails: 5, queries: 0, newAccounts: 3 });
  assert.equal(out.visits.change, 100);
  assert.equal(out.uniqueEmails.change, 0);
  assert.equal(out.newAccounts, undefined);
});

test("summarizeSubscriptions separa pasarela y estado y excluye correos", () => {
  const s = summarizeSubscriptions([
    { email: "a@x.com", status: "pending", preapprovalId: "1" },
    { email: "b@x.com", status: "pending", gateway: "paypal", subscriptionId: "I-1" },
    { email: "c@x.com", status: "cancelled", preapprovalId: "2" },
    { email: "yo@x.com", status: "active", preapprovalId: "3" }
  ], (e) => e === "yo@x.com");
  assert.deepEqual([s.total, s.pending, s.cancelled, s.active, s.paypal, s.pendingPaypal], [3, 2, 1, 0, 1, 1]);
});

test("buildEvaluation señala el checkout cuando hay intentos sin pagos", () => {
  const subs = summarizeSubscriptions([{ status: "pending", preapprovalId: "1" }, { status: "pending", preapprovalId: "2" }]);
  const ev = buildEvaluation({ days: 30, people: 800, queries: 1600, compare: { visits: { change: 12 } }, freeAccounts: 2000, courtesyExhausted: 300, courtesyTotal: 12, subs });
  assert.equal(ev.bottleneck, "checkout");
  assert.ok(ev.points.some((p) => p.title.includes("pasarela")));
  assert.ok(ev.actions.length >= 2);
});

test("buildEvaluation señala el muro si nadie pulsa pagar y pocos agotan la cortesía", () => {
  const ev = buildEvaluation({ days: 30, people: 800, queries: 1600, freeAccounts: 2000, courtesyExhausted: 100, subs: summarizeSubscriptions([]) });
  assert.equal(ev.bottleneck, "muro");
});
