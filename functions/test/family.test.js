// Plan Familiar («Regala IA esta Navidad»): sin prueba gratis, miembros por
// correo, cupo por persona y convivencia con «Cuota agotada».

const test = require("node:test");
const assert = require("node:assert/strict");

const { FakeFirestore } = require("./fake-firestore");
const { resolveEntitlement } = require("../entitlements");
const { applyFreeTier } = require("../free-tier");
const { addMember, removeMember, membershipFor, inviteMail, MAX_ADDS_PER_30_DAYS } = require("../family");
const { resolveTrialSchedule } = require("../trial-schedule");
const { familyInviteSlots, planHasTrial } = require("../plans");

const AHORA = new Date("2026-12-19T18:00:00Z");
const TITULAR = { uid: "dueno", email: "mama@gmail.com" };

function familia(extra = {}) {
  const db = new FakeFirestore();
  db.seed("subscriptions/dueno", {
    uid: "dueno", email: TITULAR.email, plan: "familiar", status: "active", mock: true,
    cycleAnchorAt: "2026-12-19T17:00:00Z", ...extra
  });
  return db;
}

const derecho = (db, uid, email) =>
  resolveEntitlement({ db, uid, email, freeDaily: 10, now: AHORA });

test("el Plan Familiar no tiene mes ni días gratis: se cobra desde el primer mes", () => {
  assert.equal(planHasTrial("familiar"), false);
  assert.equal(planHasTrial("profesional_1"), true);
  const plan = resolveTrialSchedule({ planId: "familiar", now: AHORA });
  assert.deepEqual(plan, { startDate: null, trialType: "none" });
  const pedirPrueba = resolveTrialSchedule({ planId: "familiar", launchFreeTrial: true, now: AHORA });
  assert.ok(pedirPrueba.error, "la prueba de lanzamiento no aplica al Plan Familiar");
});

test("5 personas en total: el titular invita a 4", () => {
  assert.equal(familyInviteSlots(), 4);
});

test("el titular agrega miembros y cada uno recibe su propio cupo con tope diario", async () => {
  const db = familia();
  const vista = await addMember({ db, owner: TITULAR, email: "Hijo@Gmail.com ", now: AHORA });
  assert.deepEqual(vista.members, ["hijo@gmail.com"]);
  assert.equal(vista.free, 3);

  const hijo = await derecho(db, "uid-hijo", "hijo@gmail.com");
  assert.equal(hijo.source, "family");
  assert.equal(hijo.planId, "familiar");
  assert.equal(hijo.monthly, 150);
  assert.equal(hijo.daily, 10);
  assert.equal(hijo.familyOwnerEmail, TITULAR.email);
  assert.ok(hijo.cycle);

  const titular = await derecho(db, "dueno", TITULAR.email);
  assert.equal(titular.source, "subscription");
  assert.equal(titular.planId, "familiar");
  assert.equal(titular.daily, 10);
});

test("un miembro de la familia no cae en «Cuota agotada» aunque su correo esté marcado", async () => {
  const db = familia({ familyMembers: ["tio@gmail.com"] });
  db.seed("familyMembers/tio@gmail.com", { ownerUid: "dueno", ownerEmail: TITULAR.email, active: true });
  db.seed("freeUsage/tio@gmail.com", { email: "tio@gmail.com", count: 40, quotaExhausted: true, quotaExhaustedReason: "repite" });
  const base = await derecho(db, "uid-tio", "tio@gmail.com");
  const final = await applyFreeTier({ db, entitlement: base, email: "tio@gmail.com", now: AHORA });
  assert.equal(final.source, "family");
  assert.ok(!final.blocked);
});

test("si el titular cancela o no ha pagado, los miembros vuelven a lo gratis", async () => {
  for (const status of ["cancelled", "pending", "paused"]) {
    const db = familia({ status, familyMembers: ["hija@gmail.com"] });
    db.seed("familyMembers/hija@gmail.com", { ownerUid: "dueno", ownerEmail: TITULAR.email, active: true });
    const hija = await derecho(db, "uid-hija", "hija@gmail.com");
    assert.equal(hija.source, "free", `con el titular en ${status}`);
  }
});

test("si el titular cambia a un plan individual, la familia deja de estar cubierta", async () => {
  const db = familia({ plan: "profesional_1", familyMembers: ["hija@gmail.com"] });
  db.seed("familyMembers/hija@gmail.com", { ownerUid: "dueno", ownerEmail: TITULAR.email, active: true });
  assert.equal((await derecho(db, "uid-hija", "hija@gmail.com")).source, "free");
});

test("no se pasa de 5 personas ni se repite a nadie", async () => {
  const db = familia();
  for (const correo of ["a@gmail.com", "b@gmail.com", "c@gmail.com", "d@gmail.com"]) {
    await addMember({ db, owner: TITULAR, email: correo, now: AHORA });
  }
  await assert.rejects(addMember({ db, owner: TITULAR, email: "e@gmail.com", now: AHORA }), { code: "full" });
  await assert.rejects(addMember({ db, owner: TITULAR, email: "a@gmail.com", now: AHORA }), { code: "already_member" });
  await assert.rejects(addMember({ db, owner: TITULAR, email: TITULAR.email, now: AHORA }), { code: "self" });
  await assert.rejects(addMember({ db, owner: TITULAR, email: "no-es-correo", now: AHORA }), { code: "invalid_email" });
});

test("sin Plan Familiar activo no se puede invitar", async () => {
  const db = new FakeFirestore();
  db.seed("subscriptions/dueno", { plan: "profesional_1", status: "active" });
  await assert.rejects(addMember({ db, owner: TITULAR, email: "x@gmail.com", now: AHORA }), { code: "no_family_plan" });
});

test("quitar a alguien libera su lugar y le retira el plan", async () => {
  const db = familia();
  await addMember({ db, owner: TITULAR, email: "primo@gmail.com", now: AHORA });
  const vista = await removeMember({ db, owner: TITULAR, email: "primo@gmail.com", now: AHORA });
  assert.deepEqual(vista.members, []);
  assert.equal(await membershipFor({ db, email: "primo@gmail.com" }), null);
  assert.equal((await derecho(db, "uid-primo", "primo@gmail.com")).source, "free");
});

test("una persona no puede estar en dos familias activas, pero sí cambiar si la otra ya terminó", async () => {
  const db = familia();
  db.seed("subscriptions/otro", { plan: "familiar", status: "active", familyMembers: ["abuela@gmail.com"] });
  db.seed("familyMembers/abuela@gmail.com", { ownerUid: "otro", ownerEmail: "otro@gmail.com", active: true });
  await assert.rejects(addMember({ db, owner: TITULAR, email: "abuela@gmail.com", now: AHORA }), { code: "other_family" });

  db.seed("subscriptions/otro", { plan: "familiar", status: "cancelled", familyMembers: ["abuela@gmail.com"] });
  const vista = await addMember({ db, owner: TITULAR, email: "abuela@gmail.com", now: AHORA });
  assert.deepEqual(vista.members, ["abuela@gmail.com"]);
  assert.equal((await derecho(db, "uid-abuela", "abuela@gmail.com")).familyOwnerEmail, TITULAR.email);
});

test("rotar personas tiene un límite de altas al mes", async () => {
  const log = Array.from({ length: MAX_ADDS_PER_30_DAYS }, () => "2026-12-10T00:00:00Z");
  const db = familia({ familyAddLog: log });
  await assert.rejects(addMember({ db, owner: TITULAR, email: "z@gmail.com", now: AHORA }), { code: "too_many_changes" });
  const despues = new Date("2027-01-15T00:00:00Z");
  await addMember({ db, owner: TITULAR, email: "z@gmail.com", now: despues });
});

test("los correos temporales se rechazan con el mismo validador del acceso", async () => {
  const db = familia();
  await assert.rejects(
    addMember({ db, owner: TITULAR, email: "x@mailinator.com", now: AHORA, checkEmail: () => ({ ok: false }) }),
    { code: "blocked_email" }
  );
});

test("la invitación dice quién la regala y con qué correo entrar", () => {
  const mail = inviteMail({ ownerEmail: "mama@gmail.com", to: "hijo@gmail.com" });
  assert.match(mail.subject, /regalaron AllAIs/);
  assert.match(mail.text, /mama@gmail\.com/);
  assert.match(mail.text, /hijo@gmail\.com/);
  assert.match(mail.html, /utm_campaign=regala_ia_navidad/);
});
