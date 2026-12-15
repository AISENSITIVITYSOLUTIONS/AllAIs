const test = require("node:test");
const assert = require("node:assert/strict");
const { checkEmail, domainOf } = require("../email-guard");

test("acepta correos reales", () => {
  for (const email of ["ana@gmail.com", "Luis@NNI.ai", "x@unam.mx", "a.b+c@outlook.com"]) {
    assert.deepEqual(checkEmail(email), { ok: true }, email);
  }
});

test("rechaza correos desechables, incluidos subdominios", () => {
  for (const email of ["a@mailinator.com", "b@YOPMAIL.com", "c@10minutemail.com", "d@x.guerrillamail.com", "e@temp-mail.org"]) {
    assert.equal(checkEmail(email).reason, "disposable", email);
  }
});

test("rechaza dominios reservados o inválidos", () => {
  assert.equal(checkEmail("a@example.com").reason, "reserved");
  assert.equal(checkEmail("a@algo.test").reason, "reserved");
  assert.equal(checkEmail("no-es-correo").reason, "invalid");
  assert.equal(checkEmail("").reason, "invalid");
});

test("domainOf", () => {
  assert.equal(domainOf("a@B.com."), "b.com");
});
