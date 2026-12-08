// Pruebas de la lista de espera con doble confirmación: el correo queda
// pendiente, se envía un enlace, y solo el enlace válido lo confirma.

const test = require("node:test");
const assert = require("node:assert/strict");
const waitlist = require("../waitlist");

function fakeDb(seed = {}) {
  const col = new Map(Object.entries(seed));
  const merge = (a, b) => ({ ...(a || {}), ...b });
  const snap = (id) => ({
    id,
    exists: col.has(id),
    data: () => (col.has(id) ? { ...col.get(id) } : undefined),
    ref: { set: async (v) => col.set(id, merge(col.get(id), v)) }
  });
  return {
    col,
    collection: () => ({
      doc: (id) => ({ get: async () => snap(id), set: async (v) => col.set(id, merge(col.get(id), v)) }),
      where: (field, _op, value) => ({
        limit: () => ({
          get: async () => {
            const ids = [...col.keys()].filter((id) => col.get(id)[field] === value);
            return { empty: !ids.length, docs: ids.map(snap) };
          }
        })
      })
    })
  };
}

const ENV = { SMTP_HOST: "smtp.example.com", SMTP_USER: "hola@nni.ai", SMTP_PASS: "x" };
const T0 = new Date("2026-12-08T15:00:00Z");

function outbox() {
  const sent = [];
  return { sent, transport: { sendMail: async (m) => { sent.push(m); } } };
}

test("registra pendiente y envía el enlace de confirmación", async () => {
  const db = fakeDb();
  const box = outbox();
  const r = await waitlist.requestConfirmation({ db, email: "ana@example.com", fields: { role: "docente" }, env: ENV, transport: box.transport, now: T0 });
  assert.equal(r.status, "sent");
  const doc = db.col.get("ana@example.com");
  assert.equal(doc.confirmed, false);
  assert.match(doc.token, /^[a-f0-9]{48}$/);
  assert.equal(box.sent.length, 1);
  assert.equal(box.sent[0].to, "ana@example.com");
  assert.ok(box.sent[0].text.includes(waitlist.confirmUrl(doc.token)));
});

test("no reenvía antes de 10 minutos", async () => {
  const db = fakeDb();
  const box = outbox();
  await waitlist.requestConfirmation({ db, email: "ana@example.com", env: ENV, transport: box.transport, now: T0 });
  const r = await waitlist.requestConfirmation({ db, email: "ana@example.com", env: ENV, transport: box.transport, now: new Date(T0.getTime() + 60 * 1000) });
  assert.equal(r.status, "recent");
  assert.equal(box.sent.length, 1);
  const r2 = await waitlist.requestConfirmation({ db, email: "ana@example.com", env: ENV, transport: box.transport, now: new Date(T0.getTime() + 11 * 60 * 1000) });
  assert.equal(r2.status, "sent");
  assert.equal(box.sent.length, 2);
});

test("el enlace confirma el correo una sola vez", async () => {
  const db = fakeDb();
  const box = outbox();
  await waitlist.requestConfirmation({ db, email: "ana@example.com", env: ENV, transport: box.transport, now: T0 });
  const token = db.col.get("ana@example.com").token;
  const ok = await waitlist.confirm({ db, token, now: new Date(T0.getTime() + 3600 * 1000) });
  assert.equal(ok.status, "ok");
  assert.equal(ok.email, "ana@example.com");
  assert.equal(db.col.get("ana@example.com").confirmed, true);
  const again = await waitlist.confirm({ db, token });
  assert.equal(again.status, "already");
});

test("un correo confirmado no recibe otro enlace", async () => {
  const db = fakeDb({ "ana@example.com": { email: "ana@example.com", confirmed: true } });
  const box = outbox();
  const r = await waitlist.requestConfirmation({ db, email: "ana@example.com", fields: { role: "empresa" }, env: ENV, transport: box.transport, now: T0 });
  assert.equal(r.status, "confirmed");
  assert.equal(box.sent.length, 0);
  assert.equal(db.col.get("ana@example.com").role, "empresa");
});

test("enlace caducado o inventado no confirma", async () => {
  const db = fakeDb();
  const box = outbox();
  await waitlist.requestConfirmation({ db, email: "ana@example.com", env: ENV, transport: box.transport, now: T0 });
  const token = db.col.get("ana@example.com").token;
  const late = await waitlist.confirm({ db, token, now: new Date(T0.getTime() + waitlist.TOKEN_TTL_MS + 1000) });
  assert.equal(late.status, "expired");
  assert.equal(db.col.get("ana@example.com").confirmed, false);
  assert.equal((await waitlist.confirm({ db, token: "f".repeat(48) })).status, "invalid");
  assert.equal((await waitlist.confirm({ db, token: "abc" })).status, "invalid");
});

test("sin SMTP configurado no guarda nada y avisa", async () => {
  const db = fakeDb();
  await assert.rejects(() => waitlist.requestConfirmation({ db, email: "ana@example.com", env: {}, now: T0 }), /SMTP/);
  assert.equal(db.col.size, 0);
});
