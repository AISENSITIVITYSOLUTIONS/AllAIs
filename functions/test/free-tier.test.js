// Pruebas del uso gratuito: cortesía inicial, tope diario reducido para cuentas
// frecuentes, siembra con el historial y devolución cuando la consulta falla.

const test = require("node:test");
const assert = require("node:assert/strict");

const { FakeFirestore, increment } = require("./fake-firestore");
const { applyFreeTier, limitsFromEnv, setQuotaExhausted } = require("../free-tier");
const { freeEntitlement } = require("../entitlements");
const { consumeUsage, refundUsage, readUsage } = require("../quota");

const CORREO = "persona@example.com";
const UID = "u1";
const LIMITES = { courtesyTotal: 12, dailyAfter: 2 };
const sinHistorial = async () => 0;

async function derecho(db, { seed = sinHistorial, now = new Date("2026-12-02T18:00:00Z") } = {}) {
  return applyFreeTier({ db, entitlement: freeEntitlement(10, "no_subscription"), email: CORREO, limits: LIMITES, now, seed });
}

test("valores por defecto: 12 de cortesía, luego 2 al día y Cuota agotada al 3.er día", () => {
  assert.deepEqual(limitsFromEnv({}), { courtesyTotal: 12, dailyAfter: 2, repeatDays: 3 });
  assert.deepEqual(limitsFromEnv({ FREE_COURTESY_TOTAL: "20", FREE_DAILY_AFTER_COURTESY: "3", FREE_REPEAT_DAYS_LIMIT: "5" }), { courtesyTotal: 20, dailyAfter: 3, repeatDays: 5 });
  assert.deepEqual(limitsFromEnv({ FREE_COURTESY_TOTAL: "x", FREE_DAILY_AFTER_COURTESY: "-1", FREE_REPEAT_DAYS_LIMIT: "y" }), { courtesyTotal: 12, dailyAfter: 2, repeatDays: 3 });
  assert.deepEqual(limitsFromEnv({ FREE_DAILY_AFTER_COURTESY: "0", FREE_REPEAT_DAYS_LIMIT: "0" }), { courtesyTotal: 12, dailyAfter: 0, repeatDays: 0 });
});

test("una cuenta nueva conserva el tope diario habitual durante la cortesía", async () => {
  const db = new FakeFirestore();
  const d = await derecho(db);
  assert.equal(d.daily, 10);
  assert.deepEqual(d.courtesy, { total: 12, used: 0, remaining: 12, exhausted: false, blocked: false, reason: null, dailyAfter: 2, repeatDays: 0, repeatLimit: 0 });
});

test("agotada la cortesía, la cuenta frecuente queda en 2 consultas al día", async () => {
  const db = new FakeFirestore();
  const dia1 = new Date("2026-12-02T18:00:00Z");

  // Tres comparaciones de 4 modelos consumen las 12 de cortesía... si el tope diario lo permite.
  let d = await derecho(db, { now: dia1 });
  assert.equal((await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia1, units: 4 })).ok, true);
  d = await derecho(db, { now: dia1 });
  assert.equal((await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia1, units: 4 })).ok, true);
  assert.equal(db.count(`freeUsage/${CORREO}`), 8);

  const dia2 = new Date("2026-12-03T18:00:00Z");
  d = await derecho(db, { now: dia2 });
  assert.equal((await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia2, units: 4 })).ok, true);
  assert.equal(db.count(`freeUsage/${CORREO}`), 12);

  // Ya es frecuente: ese mismo día topa de inmediato y al siguiente tiene 2.
  d = await derecho(db, { now: dia2 });
  assert.equal(d.daily, 2);
  assert.equal(d.courtesy.exhausted, true);
  const bloqueada = await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia2 });
  assert.equal(bloqueada.ok, false);
  assert.equal(bloqueada.blockedBy, "daily");

  const dia3 = new Date("2026-12-04T18:00:00Z");
  d = await derecho(db, { now: dia3 });
  assert.equal((await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia3 })).ok, true);
  assert.equal((await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia3 })).ok, true);
  const tercera = await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia3 });
  assert.equal(tercera.ok, false);
  assert.equal(tercera.quota.limit, 2);
  // Una comparación de 4 modelos ya no cabe en el uso gratuito.
  const dia4 = new Date("2026-12-05T18:00:00Z");
  d = await derecho(db, { now: dia4 });
  assert.equal((await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia4, units: 4 })).ok, false);
});

test("quien ya era frecuente antes del cambio no recibe una cortesía nueva", async () => {
  const db = new FakeFirestore();
  let siembras = 0;
  const seed = async () => { siembras += 1; return 26; };
  const d = await derecho(db, { seed });
  assert.equal(d.daily, 2);
  assert.equal(d.courtesy.remaining, 0);
  assert.equal(db.count(`freeUsage/${CORREO}`), 26);
  await derecho(db, { seed });
  assert.equal(siembras, 1, "el historial se suma una sola vez");
});

test("si el historial no se puede leer, la cuenta empieza en cero y no se bloquea", async () => {
  const db = new FakeFirestore();
  const d = await derecho(db, { seed: async () => { throw new Error("índice no disponible"); } });
  assert.equal(d.daily, 10);
  assert.equal(d.courtesy.used, 0);
});

test("una consulta fallida se devuelve también del total histórico", async () => {
  const db = new FakeFirestore();
  const now = new Date("2026-12-02T18:00:00Z");
  const d = await derecho(db, { now });
  const consumida = await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now, units: 4 });
  assert.equal(db.count(`freeUsage/${CORREO}`), 4);
  await refundUsage(consumida.refs, increment, 4);
  assert.equal(db.count(`freeUsage/${CORREO}`), 0);
});

test("planes de pago, administradores y accesos sin correo no se tocan", async () => {
  const db = new FakeFirestore();
  const pago = { source: "subscription", planId: "profesional_2", monthly: 600, daily: null };
  assert.equal(await applyFreeTier({ db, entitlement: pago, email: CORREO, limits: LIMITES }), pago);
  const anonimo = freeEntitlement(10, "anonymous");
  assert.equal(await applyFreeTier({ db, entitlement: anonimo, email: null, limits: LIMITES }), anonimo);
  assert.equal(db.docs.size, 0);
});

// ---------- "Cuota agotada" (FREE_DAILY_AFTER_COURTESY = 0, el valor por defecto) ----------

const AGOTADA = { courtesyTotal: 12, dailyAfter: 0 };
async function derechoAgotada(db, { seed = sinHistorial, now = new Date("2026-12-02T18:00:00Z") } = {}) {
  return applyFreeTier({ db, entitlement: freeEntitlement(10, "no_subscription"), email: CORREO, limits: AGOTADA, now, seed });
}

test("al gastar las 12 de cortesía la cuenta queda en Cuota agotada y se marca", async () => {
  const db = new FakeFirestore();
  const dia1 = new Date("2026-12-02T18:00:00Z");
  let d = await derechoAgotada(db, { now: dia1 });
  assert.equal(d.blocked, false);
  assert.equal(d.courtesyLimit, 12);
  for (let i = 0; i < 10; i += 1) {
    assert.equal((await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia1 })).ok, true);
  }
  // Día 2: le quedan 2. Una comparación de 4 modelos no cabe en lo que resta.
  const dia2 = new Date("2026-12-03T18:00:00Z");
  d = await derechoAgotada(db, { now: dia2 });
  const grande = await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia2, units: 4 });
  assert.equal(grande.ok, false);
  assert.equal(grande.blockedBy, "courtesy");
  const ok = await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia2, units: 2 });
  assert.equal(ok.ok, true);
  assert.equal(ok.quota.remaining, 0);
  assert.equal(db.count(`freeUsage/${CORREO}`), 12);

  // Día 3: ya no hay consultas ni renovación.
  const dia3 = new Date("2026-12-04T18:00:00Z");
  d = await derechoAgotada(db, { now: dia3 });
  assert.equal(d.blocked, true);
  assert.equal(d.courtesy.reason, "cortesia");
  assert.equal(db.docs.get(`freeUsage/${CORREO}`).data.quotaExhausted, true);
  const bloqueada = await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia3 });
  assert.equal(bloqueada.ok, false);
  assert.equal(bloqueada.blockedBy, "courtesy");
  assert.equal(bloqueada.quota.remaining, 0);
  assert.equal(bloqueada.quota.resetAt, null);
  assert.equal(db.count(`freeUsage/${CORREO}`), 12, "no consume nada");
  const vista = await readUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia3 });
  assert.equal(vista.scope, "courtesy");
  assert.equal(vista.remaining, 0);
});

test("quien ya usaba las 2 diarias antes del cambio queda en Cuota agotada", async () => {
  const db = new FakeFirestore();
  const d = await derechoAgotada(db, { seed: async () => 40 });
  assert.equal(d.blocked, true);
  assert.equal(d.courtesy.remaining, 0);
});

test("un administrador puede marcar a mano y desmarcar Cuota agotada", async () => {
  const db = new FakeFirestore();
  await setQuotaExhausted({ db, email: "Persona@Example.com", exhausted: true, by: "admin@nni.ai" });
  let d = await derechoAgotada(db);
  assert.equal(d.blocked, true, "marcada aunque no gastó la cortesía");
  assert.equal(d.courtesy.reason, "manual");

  await setQuotaExhausted({ db, email: CORREO, exhausted: false, by: "admin@nni.ai" });
  db.docs.get(`freeUsage/${CORREO}`).data.count = 30;
  d = await derechoAgotada(db);
  assert.equal(d.blocked, false, "desmarcada a mano gana a la regla automática");
  assert.equal(d.courtesy.exhausted, true);
  assert.equal(d.daily, 10);
});

// ---------- "Cuota agotada" por volver 3 días sin pagar (criterio elegido por Felipe) ----------

const REPITE = { courtesyTotal: 12, dailyAfter: 2, repeatDays: 3 };
async function derechoRepite(db, now) {
  return applyFreeTier({ db, entitlement: freeEntitlement(10, "no_subscription"), email: CORREO, limits: REPITE, now, seed: async () => 12 });
}

test("quien vuelve 3 días a usar sus 2 diarias sin pagar queda en Cuota agotada", async () => {
  const db = new FakeFirestore();
  const dias = ["2026-12-02", "2026-12-03", "2026-12-04"].map((d) => new Date(`${d}T18:00:00Z`));
  for (const [i, dia] of dias.entries()) {
    const d = await derechoRepite(db, dia);
    assert.equal(d.blocked, false, `día ${i + 1} todavía tiene sus 2`);
    assert.equal(d.daily, 2);
    assert.equal((await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia })).ok, true);
    // Varias consultas el mismo día cuentan como un solo día.
    assert.equal((await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia })).ok, true);
    assert.equal(db.docs.get(`freeUsage/${CORREO}`).data.repeatDays, i + 1);
  }
  // El tercer día termina normal; al cuarto ya no hay consultas.
  const dia4 = new Date("2026-12-05T18:00:00Z");
  const d = await derechoRepite(db, dia4);
  assert.equal(d.blocked, true);
  assert.equal(d.courtesy.reason, "repite");
  assert.equal(db.docs.get(`freeUsage/${CORREO}`).data.quotaExhaustedReason, "repite");
  const r = await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia4 });
  assert.equal(r.ok, false);
  assert.equal(r.blockedBy, "courtesy");
});

test("los días de cortesía no cuentan como días repetidos", async () => {
  const db = new FakeFirestore();
  const dia = new Date("2026-12-02T18:00:00Z");
  const d = await applyFreeTier({ db, entitlement: freeEntitlement(10, "no_subscription"), email: CORREO, limits: REPITE, now: dia, seed: sinHistorial });
  assert.equal((await consumeUsage({ db, holder: CORREO, uid: UID, entitlement: d, now: dia, units: 4 })).ok, true);
  assert.equal(db.docs.get(`freeUsage/${CORREO}`).data.repeatDays, undefined);
});

test("la oferta de un plan aparece a la mitad de la cortesía y no después de agotarla", async () => {
  const { consumeUsage } = require("../quota");
  const db = new FakeFirestore();
  const now = new Date("2026-12-23T18:00:00Z");
  const vistas = [];
  for (let i = 0; i < 13; i += 1) {
    const entitlement = await applyFreeTier({
      db, email: "a@b.mx", now, seed: async () => 0,
      limits: { courtesyTotal: 12, dailyAfter: 20, repeatDays: 3 },
      entitlement: { source: "free", daily: 20 }
    });
    const r = await consumeUsage({ db, holder: "a@b.mx", uid: "u", entitlement, now });
    vistas.push(r.quota.free.offer);
  }
  assert.equal(vistas.indexOf(true), 5, "primera vez en la consulta 6");
  assert.equal(vistas[11], true);
  assert.equal(vistas[12], false);
});
