// Pruebas del aviso a Felipe cuando alguien pulsa "pagar": plantilla de WhatsApp,
// copia por correo, espera de 6 h por usuario, cuentas del dueño y fallos que no
// deben romper el checkout.

const test = require("node:test");
const assert = require("node:assert/strict");
const { FakeFirestore } = require("./fake-firestore");
const { buildLeadAlert, notifyLead, waRecipients, emailRecipients, templateBody, cdmxStamp } = require("../lead-alert");

const NOW = new Date("2026-12-15T05:18:00Z"); // 23:18 del 14-dic en CDMX
const PLAN = { id: "lanzamiento", label: "AllAIs · Plan Lanzamiento", amount: 99 };
const LEAD = { uid: "u1", email: "ana@example.com", name: "Ana  López", plan: PLAN, gateway: "mercado_pago", trialType: "founder" };
const ENV_WA = { WA_TOKEN: "tok", WA_PHONE_NUMBER_ID: "123", AVISO_PAGO_WA: "52 1 55 0000 0000, basura" };

function fakeFetch(calls, { ok = true } = {}) {
  return async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return { ok, status: ok ? 200 : 400, json: async () => ({ messages: [{ id: "wamid" }] }), text: async () => "error de Meta" };
  };
}

function fakeTransport(sent) {
  return { sendMail: async (mail) => { sent.push(mail); } };
}

test("hora de Ciudad de México", () => {
  assert.equal(cdmxStamp(NOW), "14-dic 23:18");
});

test("destinos: solo números válidos, sin duplicados", () => {
  assert.deepEqual(waRecipients({ AVISO_PAGO_WA: "5215500000000,+52 1 55 0000 0000; 123" }), ["5215500000000"]);
  assert.deepEqual(waRecipients({}), []);
  assert.deepEqual(emailRecipients({ LEAD_ALERT_EMAIL_TO: "a@x.com, B@y.mx, no" }), ["a@x.com", "b@y.mx"]);
});

test("variables de la plantilla: limpias, sin saltos de línea y con plan, pasarela y hora", () => {
  const { params, text } = buildLeadAlert({ ...LEAD, name: "Ana\n  López", at: NOW });
  assert.deepEqual(params, {
    nombre: "Ana López",
    correo: "ana@example.com",
    plan: "Plan Lanzamiento $99 MXN/mes (fundador)",
    detalle: "Mercado Pago, 14-dic 23:18 (hora CDMX)"
  });
  assert.match(text, /mailto:ana@example\.com/);
  const sinNombre = buildLeadAlert({ ...LEAD, name: null, gateway: "paypal", at: NOW }).params;
  assert.equal(sinNombre.nombre, "Sin nombre en su cuenta de Google");
  assert.match(sinNombre.detalle, /^PayPal/);
});

test("cuerpo de la plantilla con variables con nombre", () => {
  const body = templateBody({ to: "521", template: "aviso_interesado_allais", language: "es_MX", params: { nombre: "Ana" } });
  assert.equal(body.type, "template");
  assert.deepEqual(body.template.components[0].parameters, [{ type: "text", parameter_name: "nombre", text: "Ana" }]);
});

test("envía la plantilla de WhatsApp y la copia por correo", async () => {
  const calls = [];
  const sent = [];
  const r = await notifyLead(LEAD, { env: { ...ENV_WA, LEAD_ALERT_EMAIL_TO: "yo@example.com" }, fetchImpl: fakeFetch(calls), transport: fakeTransport(sent), now: NOW, db: new FakeFirestore() });
  assert.deepEqual(r, { whatsapp: "sent", email: "sent" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://graph.facebook.com/v23.0/123/messages");
  assert.equal(calls[0].init.headers.Authorization, "Bearer tok");
  assert.equal(calls[0].body.to, "5215500000000");
  assert.equal(calls[0].body.template.name, "aviso_interesado_allais");
  assert.equal(calls[0].body.template.language.code, "es_MX");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "yo@example.com");
});

test("un aviso por usuario cada 6 h", async () => {
  const db = new FakeFirestore();
  const calls = [];
  const deps = { env: ENV_WA, fetchImpl: fakeFetch(calls), db };
  assert.equal((await notifyLead(LEAD, { ...deps, now: NOW })).whatsapp, "sent");
  assert.deepEqual(await notifyLead(LEAD, { ...deps, now: new Date(NOW.getTime() + 3600e3) }), { skipped: "cooldown" });
  assert.equal((await notifyLead(LEAD, { ...deps, now: new Date(NOW.getTime() + 7 * 3600e3) })).whatsapp, "sent");
  assert.equal((await notifyLead({ ...LEAD, uid: "u2" }, { ...deps, now: NOW })).whatsapp, "sent");
  assert.equal(calls.length, 3);
});

test("sin configuración no envía nada", async () => {
  assert.deepEqual(await notifyLead(LEAD, { env: {}, now: NOW }), { skipped: "not_configured" });
  assert.deepEqual(await notifyLead(LEAD, { env: { ...ENV_WA, LEAD_ALERT_ENABLED: "false" }, now: NOW }), { skipped: "disabled" });
});

test("las cuentas del dueño no avisan, salvo LEAD_ALERT_INCLUDE_OWNER=true", async () => {
  const owner = { ...LEAD, email: "dueno@example.com" };
  const env = { ...ENV_WA, REPORT_EXCLUDED_EMAILS: "dueno@example.com" };
  assert.deepEqual(await notifyLead(owner, { env, fetchImpl: fakeFetch([]), now: NOW }), { skipped: "owner" });
  const r = await notifyLead(owner, { env: { ...env, LEAD_ALERT_INCLUDE_OWNER: "true" }, fetchImpl: fakeFetch([]), now: NOW });
  assert.equal(r.whatsapp, "sent");
});

test("un error de Meta o de la red no lanza", async () => {
  const r = await notifyLead(LEAD, { env: ENV_WA, fetchImpl: fakeFetch([], { ok: false }), now: NOW });
  assert.deepEqual(r, { whatsapp: "error", email: "off" });
  const r2 = await notifyLead(LEAD, { env: ENV_WA, fetchImpl: async () => { throw new Error("sin red"); }, now: NOW });
  assert.equal(r2.whatsapp, "error");
});

test("si el envío tarda, el checkout sigue al vencer el tiempo", async () => {
  const lento = () => new Promise(() => {});
  const r = await notifyLead(LEAD, { env: { ...ENV_WA, LEAD_ALERT_TIMEOUT_MS: "50" }, fetchImpl: lento, now: NOW });
  assert.deepEqual(r, { skipped: "timeout" });
});
