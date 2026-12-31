// Panel de administración de AllAIs: visitas, consumo y códigos promocionales.
const $ = (selector) => document.querySelector(selector);
const METHOD_NAMES = { google: "Google", email: "Enlace por email", code: "Código maestro", promo: "Código promocional" };
let days = 90;
let lastCodes = [];

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" }) : "—");
const fmtDay = (key) => new Date(`${key}T12:00:00`).toLocaleDateString("es-MX", { day: "numeric", month: "short" });

async function api(path, options = {}, base = "/api") {
  const token = await window.AllAIsAuth.idToken();
  const response = await fetch(`${base}${path}`, {
    ...options,
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || "Error del servidor"), { status: response.status });
  return data;
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function renderBars(target, rows, labelFor = (k) => k) {
  target.replaceChildren();
  if (!rows.length) {
    target.append(el("p", "Sin datos en el periodo.", "empty"));
    return;
  }
  const max = Math.max(...rows.map((r) => r[1]));
  for (const [key, value] of rows) {
    const row = el("div", undefined, "row");
    const label = el("div", undefined, "label");
    label.style.setProperty("--w", `${Math.max(4, (value / max) * 100)}%`);
    label.append(el("span", labelFor(key)));
    label.title = labelFor(key);
    row.append(label, el("span", String(value), "n"));
    target.append(row);
  }
}

function renderChart(visitsByDay, queriesByDay) {
  const chart = $("#chart");
  chart.replaceChildren();
  const keys = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(Date.now() - i * 864e5);
    keys.push(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(d));
  }
  const max = Math.max(1, ...keys.map((k) => Math.max(visitsByDay[k] || 0, queriesByDay[k] || 0)));
  for (const key of keys) {
    const v = visitsByDay[key] || 0;
    const q = queriesByDay[key] || 0;
    // Una columna por día con sus dos barras: el ancho se reparte siempre dentro
    // de la tarjeta, sin desbordar a la derecha en periodos largos (90 días).
    const day = el("div", undefined, "day");
    day.title = `${fmtDay(key)}: ${v} visitas · ${q} consultas`;
    const a = document.createElement("i");
    a.style.height = `${(v / max) * 100}%`;
    const b = document.createElement("i");
    b.className = "q";
    b.style.height = `${(q / max) * 100}%`;
    day.append(a, b);
    chart.append(day);
  }
  $("#axisStart").textContent = fmtDay(keys[0]);
  $("#axisEnd").textContent = fmtDay(keys[keys.length - 1]);
  return keys;
}

const fmtNum = (n) => Number(n || 0).toLocaleString("es-MX");

function deltaPill(change) {
  if (change === null || change === undefined) return el("span", "nuevo", "delta flat");
  const rounded = Math.round(change);
  const cls = rounded > 0 ? "up" : rounded < 0 ? "down" : "flat";
  const sign = rounded > 0 ? "▲ +" : rounded < 0 ? "▼ " : "";
  return el("span", `${sign}${rounded} %`, `delta ${cls}`);
}

function compareRow(name, current, previous, change, prevLabel) {
  const row = el("div", undefined, "cmp");
  row.append(el("span", name, "name"), el("span", fmtNum(current), "val"));
  row.append(el("span", previous === null || previous === undefined ? "sin dato anterior" : `${prevLabel}: ${fmtNum(previous)}`, "prev"), deltaPill(change));
  return row;
}

function pctChange(cur, prev) {
  if (!prev) return cur ? null : 0;
  return ((cur - prev) / prev) * 100;
}

// Comparativos al lado de la gráfica: periodo actual frente al anterior de igual
// duración, más la tendencia de la última semana dentro de la serie diaria.
function renderCompare(data, keys) {
  const target = $("#compareRows");
  target.replaceChildren();
  const cmp = data.insights?.compare || {};
  const prevLabel = `${days} días previos`;
  $("#compareNote").textContent = `últimos ${days} días frente a los ${days} anteriores`;
  const rows = [
    ["Visitas", cmp.visits],
    ["Personas", cmp.uniqueEmails],
    ["Consultas", cmp.queries],
    ["Cuentas nuevas", cmp.newAccounts]
  ];
  for (const [name, c] of rows) {
    if (!c) continue;
    target.append(compareRow(name, c.current, c.previous, c.change, prevLabel));
  }
  if (keys.length >= 14) {
    const sum = (list) => list.reduce((acc, k) => acc + Number(data.visitsByDay[k] || 0), 0);
    const last = sum(keys.slice(-7));
    const prev = sum(keys.slice(-14, -7));
    target.append(compareRow("Visitas última semana", last, prev, pctChange(last, prev), "semana previa"));
  }
  const avg = data.totals.visits / days;
  const avgRow = el("div", undefined, "cmp");
  avgRow.append(el("span", "Promedio diario", "name"), el("span", avg.toLocaleString("es-MX", { maximumFractionDigits: 1 }), "val"));
  const prevAvg = cmp.visits?.previous;
  avgRow.append(el("span", prevAvg === null || prevAvg === undefined ? "visitas por día" : `antes: ${(prevAvg / days).toLocaleString("es-MX", { maximumFractionDigits: 1 })} al día`, "prev"), el("span", ""));
  target.append(avgRow);
  if (!target.childElementCount) target.append(el("p", "Sin datos para comparar.", "empty"));
}

function funnelStep(value, label, note, bad) {
  const step = el("div", undefined, `step${bad ? " bad" : ""}`);
  step.append(el("strong", value === null || value === undefined ? "—" : fmtNum(value)), el("span", label));
  if (note) step.append(el("em", note));
  return step;
}

function renderEvaluation(insights) {
  const card = $("#evalCard");
  if (!insights?.evaluation) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  const { evaluation, funnel } = insights;
  $("#evalHeadline").textContent = evaluation.headline;

  const f = $("#funnel");
  f.replaceChildren();
  const s = funnel.subscriptions || {};
  const share = (part, whole) => (whole ? `${((part / whole) * 100).toLocaleString("es-MX", { maximumFractionDigits: 1 })} %` : "");
  f.append(
    funnelStep(funnel.people, `personas en ${days} días`),
    funnelStep(funnel.freeAccounts, "cuentas gratuitas (total)"),
    funnelStep(funnel.courtesyExhausted, `agotaron las ${funnel.courtesyTotal} de cortesía`, share(funnel.courtesyExhausted, funnel.freeAccounts) && `${share(funnel.courtesyExhausted, funnel.freeAccounts)} de las cuentas`, evaluation.bottleneck === "muro"),
    funnelStep(s.total, "pulsaron pagar", s.pending ? `${fmtNum(s.pending)} pendientes · ${fmtNum(s.cancelled)} canceladas` : ""),
    funnelStep(s.active, "suscripciones activas", "", !s.active && evaluation.bottleneck === "checkout")
  );

  const points = $("#evalPoints");
  points.replaceChildren();
  for (const p of evaluation.points) {
    const box = el("div", undefined, `point ${p.tone || ""}`);
    box.append(el("b", p.title), el("p", p.text));
    points.append(box);
  }

  const actions = $("#evalActions");
  actions.replaceChildren();
  for (const a of evaluation.actions || []) actions.append(el("li", a));
  $("#evalActionsWrap").hidden = !(evaluation.actions || []).length;
}

function renderCodes(codes) {
  lastCodes = codes;
  const body = $("#codes");
  body.replaceChildren();
  if (!codes.length) {
    const tr = el("tr");
    const td = el("td", "Aún no hay códigos promocionales.", "empty");
    td.colSpan = 7;
    tr.append(td);
    body.append(tr);
    return;
  }
  for (const c of codes) {
    const tr = el("tr");
    const expired = c.expiresAt && new Date(c.expiresAt) < new Date();
    const status = el("span", !c.active ? "Inactivo" : expired ? "Caducado" : "Activo", `pill ${c.active && !expired ? "on" : "off"}`);
    const toggle = el("button", c.active ? "Desactivar" : "Activar", "btn");
    toggle.type = "button";
    toggle.addEventListener("click", () => saveCode({ ...c, expiresAt: c.expiresAt ? c.expiresAt.slice(0, 10) : "", active: !c.active }));
    const cells = [
      el("td", c.code),
      el("td", c.label || "—"),
      el("td"),
      el("td", c.maxUses ? `${c.uses} / ${c.maxUses}` : `${c.uses}`, "num"),
      el("td", String(c.dailyLimit), "num"),
      el("td", c.expiresAt ? new Date(c.expiresAt).toLocaleDateString("es-MX") : "Sin fecha"),
      el("td")
    ];
    cells[2].append(status);
    cells[6].append(toggle);
    tr.append(...cells);
    body.append(tr);
  }
}

function renderRecent(rows) {
  const body = $("#recent");
  body.replaceChildren();
  for (const r of rows) {
    const tr = el("tr");
    tr.append(
      el("td", fmtDate(r.at)),
      el("td", r.email || r.code || "—"),
      el("td", METHOD_NAMES[r.method] || r.method),
      el("td", [r.city, r.country].filter(Boolean).join(", ") || "Sin dato")
    );
    body.append(tr);
  }
}

async function load() {
  const data = await api(`/admin/stats?days=${days}`);
  $("#kVisits").textContent = data.totals.visits;
  $("#kVisitsNote").textContent = data.totals.excludedVisits
    ? `inicios de sesión en el periodo (sin contar ${data.totals.excludedVisits} tuyas)`
    : "inicios de sesión en el periodo (sin contar las tuyas)";
  $("#kPeople").textContent = data.totals.uniqueEmails;
  $("#kQueries").textContent = data.totals.queries;
  const keys = renderChart(data.visitsByDay, data.queriesByDay);
  renderCompare(data, keys);
  renderEvaluation(data.insights);
  renderBars($("#countries"), data.countries);
  renderBars($("#methods"), data.methods, (k) => METHOD_NAMES[k] || k);
  renderBars($("#topUsers"), data.topUsers, (k) => (k.startsWith("code:") ? `Código ${k.slice(5)}` : k));
  renderCodes(data.codes);
  renderRecent(data.recent);
  loadOneTime().catch((error) => { $("#otMsg").textContent = error.message; });
  loadQuotaExhausted().catch((error) => { $("#qxMsg").textContent = error.message; });
}

async function saveCode(values) {
  $("#codeMsg").textContent = "Guardando…";
  try {
    const result = await api("/admin/codes", { method: "POST", body: JSON.stringify(values) });
    $("#codeMsg").textContent = `Código ${result.code} guardado.`;
    await load();
  } catch (error) {
    $("#codeMsg").textContent = error.message;
  }
}

async function enter() {
  const user = await window.AllAIsAuth.currentUser();
  if (!user) {
    $("#gate").hidden = false;
    $("#panel").hidden = true;
    $("#period").hidden = true;
    $("#signOut").hidden = true;
    return;
  }
  try {
    await load();
    $("#who").textContent = `Sesión: ${user.email}`;
    $("#gate").hidden = true;
    $("#panel").hidden = false;
    $("#period").hidden = false;
    $("#signOut").hidden = false;
  } catch (error) {
    $("#gate").hidden = false;
    $("#gateMsg").textContent = error.status === 403 ? `La cuenta ${user.email} no tiene acceso al panel.` : error.message;
    $("#signOut").hidden = false;
  }
}

$("#signIn").addEventListener("click", async () => {
  $("#gateMsg").textContent = "";
  try {
    await window.AllAIsAuth.signInWithGoogle("es");
    await enter();
  } catch {
    $("#gateMsg").textContent = "No se pudo iniciar sesión con Google.";
  }
});

$("#signOut").addEventListener("click", async () => {
  await window.AllAIsAuth.signOut();
  $("#gateMsg").textContent = "";
  await enter();
});

$("#period").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-days]");
  if (!button) return;
  days = Number(button.dataset.days);
  document.querySelectorAll("#period button").forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
  await load();
});

$("#randomCode").addEventListener("click", () => {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 8; i += 1) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  $("#codeForm").code.value = `${code.slice(0, 4)}-${code.slice(4)}`;
});

$("#codeForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  await saveCode({
    code: form.code.value,
    label: form.label.value,
    maxUses: form.maxUses.value,
    dailyLimit: form.dailyLimit.value,
    expiresAt: form.expiresAt.value,
    active: form.active.checked
  });
  form.reset();
  form.dailyLimit.value = 50;
});

// ---------- Correos de campaña ----------
// "Simular" no envía nada: cuenta destinatarios y muestra el texto. "Enviar lote"
// manda como máximo los correos indicados; se repite hasta que no queden pendientes.
$("#mailForm").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-mail]");
  if (!button) return;
  const form = event.currentTarget;
  const mode = button.dataset.mail;
  const msg = $("#mailMsg");
  const body = { template: form.template.value, limit: Number(form.limit.value) || 50, dryRun: mode !== "send", test: mode === "test" };
  button.disabled = true;
  msg.textContent = "Un momento…";
  try {
    const r = await api("/admin/campaign", { method: "POST", body: JSON.stringify(body) });
    if (r.test) {
      msg.textContent = `Prueba enviada a ${r.to}.`;
    } else if (r.dryRun) {
      const s = r.skipped;
      msg.textContent = `Simulación: ${r.pending} pendientes de ${r.total} registrados (este lote: ${r.wouldSend}). Excluidos: ${s.subscriber} suscriptores, ${s.optOut} bajas, ${s.alreadySent} ya enviados, ${s.admin} internos.`
        + (r.configured ? "" : " Falta configurar el correo saliente.")
        + (r.inWindow ? "" : " Esta plantilla está fuera de su fecha de envío.");
      $("#mailPreview").textContent = `Asunto: ${r.preview.subject}\n\n${r.preview.text}`;
      $("#mailPreview").hidden = false;
    } else {
      msg.textContent = `Enviados: ${r.sent}. Pendientes: ${r.remaining}.` + (r.failed.length ? ` Fallaron ${r.failed.length}: ${r.failed[0].error}` : "");
    }
  } catch (error) {
    msg.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

// ---------- Pagos únicos y transferencias ----------
const PLAN_LABELS = { lanzamiento: "Lanzamiento", profesional_1: "Esencial", profesional_2: "Profesional", profesional_3: "Avanzado", familiar: "Familiar" };
const OT_STATUS = { pending: "Pendiente", approved: "Activo", review: "Revisar", refunded: "Retirado", cancelled: "Descartado", expired: "Vencido" };
const OT_RESULT = {
  activated: "Acceso activado.", extended: "Meses agregados al acceso que ya tenía.", already: "Esa referencia ya se había atendido.",
  review: "No se activó: la persona ya tiene otro plan activo.", rejected: "Transferencia descartada.", revoked: "Acceso retirado."
};
const billing = (path, body) => api(`/admin/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {}, "/billing");

async function oneTimeAction(path, body) {
  const msg = $("#otMsg");
  msg.textContent = "Un momento…";
  try {
    const { result } = await billing(path, body);
    await loadOneTime();
    msg.textContent = OT_RESULT[result] || "Listo.";
    return true;
  } catch (error) {
    msg.textContent = error.message;
    return false;
  }
}

// Mueve dinero o accesos: pide un segundo clic.
function confirmButton(label, className, run) {
  const button = el("button", label, className);
  button.type = "button";
  button.addEventListener("click", async () => {
    if (button.dataset.armed !== "1") {
      button.dataset.armed = "1";
      button.textContent = "¿Seguro?";
      setTimeout(() => { button.dataset.armed = ""; button.textContent = label; }, 4000);
      return;
    }
    button.disabled = true;
    await run();
    button.disabled = false;
  });
  return button;
}

async function loadOneTime() {
  const { orders, transferReady } = await billing("orders");
  const waiting = orders.filter((o) => o.method === "transferencia" && o.status === "pending").length;
  $("#otTotal").textContent = `· ${waiting} ${waiting === 1 ? "transferencia" : "transferencias"} por confirmar${transferReady ? "" : " · falta configurar la CLABE"}`;
  const body = $("#otRows");
  body.replaceChildren();
  if (!orders.length) {
    const tr = el("tr");
    const td = el("td", "Aún no hay pagos únicos.", "empty");
    td.colSpan = 8;
    tr.append(td);
    body.append(tr);
    return;
  }
  for (const o of orders) {
    const tr = el("tr");
    const status = el("td");
    const text = o.status === "pending" && o.voucher ? "Ficha generada" : OT_STATUS[o.status] || o.status;
    status.append(el("span", text, `pill ${o.status === "approved" ? "on" : "off"}`));
    if (o.reviewReason) status.title = o.reviewReason;
    const actions = el("td");
    if (o.method === "transferencia" && ["pending", "expired", "cancelled"].includes(o.status)) actions.append(confirmButton("Activar", "btn primary", () => oneTimeAction("activate", { orderId: o.id })), " ");
    if (o.method === "transferencia" && o.status === "pending") actions.append(confirmButton("Descartar", "btn", () => oneTimeAction("reject", { orderId: o.id })));
    if (o.status === "approved") actions.append(confirmButton("Retirar acceso", "btn", () => oneTimeAction("reject", { orderId: o.id })));
    tr.append(
      el("td", o.id), el("td", o.email), el("td", `${PLAN_LABELS[o.plan] || o.plan} · ${o.months} ${o.months === 1 ? "mes" : "meses"}`),
      el("td", `$${fmtNum(o.amount)}`, "num"), el("td", o.method === "transferencia" ? "Transferencia" : "Mercado Pago"),
      status, el("td", fmtDate(o.paidAt || o.createdAt)), actions
    );
    body.append(tr);
  }
}

$("#otForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button");
  button.disabled = true;
  if (await oneTimeAction("activate", { email: form.email.value, plan: form.plan.value, months: Number(form.months.value) })) form.email.value = "";
  button.disabled = false;
});

enter();

// ---------- Cuota agotada ----------
// Cuentas gratuitas que vuelven a usar lo gratis sin pagar. Se marcan solas al
// volver 3 días distintos después de la cortesía; desde aquí se marcan o se quitan a mano.
const QX_REASONS = { repite: "Volvió 3+ días sin pagar", cortesia: "Usó sus 12 gratis", manual: "Marcada a mano" };
let lastQx = [];

function renderQuotaExhausted(data) {
  lastQx = data.accounts || [];
  $("#qxTotal").textContent = `· ${data.total} cuentas`;
  const body = $("#qxRows");
  body.replaceChildren();
  if (!lastQx.length) {
    const tr = el("tr");
    const td = el("td", "Aún no hay cuentas en Cuota agotada.", "empty");
    td.colSpan = 6;
    tr.append(td);
    body.append(tr);
    return;
  }
  for (const a of lastQx.slice(0, 300)) {
    const tr = el("tr");
    const undo = el("button", "Quitar", "btn");
    undo.type = "button";
    undo.addEventListener("click", () => markQuotaExhausted([a.email], false));
    const last = el("td");
    last.append(undo);
    tr.append(
      el("td", a.email),
      el("td", String(a.count), "num"),
      el("td", fmtDate(a.at)),
      el("td", QX_REASONS[a.reason] || a.reason),
      el("td", fmtDate(a.lastUse)),
      last
    );
    body.append(tr);
  }
}

async function loadQuotaExhausted() {
  renderQuotaExhausted(await api("/admin/quota-exhausted"));
}

async function markQuotaExhausted(emails, exhausted) {
  const msg = $("#qxMsg");
  msg.textContent = "Guardando…";
  try {
    const result = await api("/admin/quota-exhausted", { method: "POST", body: JSON.stringify({ emails, exhausted }) });
    msg.textContent = `${result.emails.length} correo(s) ${exhausted ? "en Cuota agotada" : "sin marca"}.`;
    await loadQuotaExhausted();
  } catch (error) {
    msg.textContent = error.message;
  }
}

$("#qxForm").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-qx]");
  if (!button) return;
  const form = event.currentTarget;
  const mode = button.dataset.qx;
  if (mode === "csv") {
    const rows = [["email", "consultas_gratis", "marcada", "motivo", "ultimo_uso"], ...lastQx.map((a) => [a.email, a.count, a.at || "", a.reason, a.lastUse || ""])];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = "allais-cuota-agotada.csv";
    link.click();
    return;
  }
  const emails = form.emails.value.split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);
  if (!emails.length) {
    $("#qxMsg").textContent = "Escribe al menos un correo.";
    return;
  }
  await markQuotaExhausted(emails, mode === "mark");
  form.emails.value = "";
});
