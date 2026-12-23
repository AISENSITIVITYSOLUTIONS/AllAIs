// Comparativos y evaluación del panel /admin.html.
//
// Funciones puras: reciben conteos ya calculados en adminStats (index.js) y
// devuelven (1) los comparativos contra el periodo anterior de igual duración y
// (2) un texto de evaluación del embudo visita → cortesía agotada → pago.
// El texto se arma con reglas fijas a partir de los números, sin inventar datos.

const { offerAt } = require("./free-tier");

function pctChange(current, previous) {
  const cur = Number(current || 0);
  const prev = Number(previous || 0);
  if (!prev) return cur ? null : 0; // null = "nuevo" (no había base para comparar)
  return Math.round(((cur - prev) / prev) * 1000) / 10;
}

function compareTotals(current, previous) {
  const keys = ["visits", "uniqueEmails", "queries", "newAccounts"];
  const out = {};
  for (const key of keys) {
    const cur = current[key];
    const prev = previous[key];
    if (cur === null || cur === undefined) continue;
    out[key] = { current: cur, previous: prev ?? null, change: prev === null || prev === undefined ? null : pctChange(cur, prev) };
  }
  return out;
}

function summarizeSubscriptions(docs, isExcluded = () => false) {
  const summary = { total: 0, active: 0, pending: 0, cancelled: 0, other: 0, mercadoPago: 0, paypal: 0, pendingMercadoPago: 0, pendingPaypal: 0 };
  for (const s of docs) {
    if (isExcluded(s.email)) continue;
    summary.total += 1;
    const status = String(s.status || "").toLowerCase();
    const paypal = s.gateway === "paypal" || Boolean(s.subscriptionId && !s.preapprovalId);
    if (paypal) summary.paypal += 1; else summary.mercadoPago += 1;
    if (status === "active" || status === "authorized") summary.active += 1;
    else if (status === "pending") {
      summary.pending += 1;
      if (paypal) summary.pendingPaypal += 1; else summary.pendingMercadoPago += 1;
    } else if (status === "cancelled" || status === "canceled") summary.cancelled += 1;
    else summary.other += 1;
  }
  return summary;
}

const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
const fmt = (n) => Number(n || 0).toLocaleString("es-MX");
const fmtPct = (n) => `${String(n).replace(".", ",")} %`;

/**
 * Evaluación de por qué no hay suscripciones activas.
 * input: { days, people, queries, newAccounts, compare, freeAccounts,
 *          courtesyExhausted, courtesyTotal, subs }
 * Devuelve { headline, bottleneck, points: [{ title, text, tone }], actions: [] }.
 */
function buildEvaluation(input) {
  const { days, people = 0, queries = 0, newAccounts = null, compare = {}, freeAccounts = null, courtesyExhausted = null, courtesyTotal = 12, subs } = input;
  const points = [];
  const actions = [];
  const perPerson = people ? Math.round((queries / people) * 10) / 10 : 0;

  // 1. Tráfico
  const visitsChange = compare.visits?.change;
  const trend = visitsChange === null || visitsChange === undefined ? "" : visitsChange >= 0
    ? ` y las visitas subieron ${fmtPct(visitsChange)} frente a los ${days} días anteriores`
    : ` aunque las visitas bajaron ${fmtPct(Math.abs(visitsChange))} frente a los ${days} días anteriores`;
  if (people >= 100) {
    points.push({ tone: "good", title: "Hay tráfico suficiente", text: `${fmt(people)} personas entraron en los últimos ${days} días e hicieron ${fmt(queries)} consultas (${String(perPerson).replace(".", ",")} por persona)${trend}. Con este volumen, que nadie pague no se explica por falta de visitas.` });
  } else {
    points.push({ tone: "warn", title: "Poco tráfico", text: `Solo ${fmt(people)} personas entraron en los últimos ${days} días${trend}. Con tan pocas visitas es normal no tener ventas todavía.` });
    actions.push("Aumentar el tráfico calificado (anuncios y redes) antes de ajustar precios.");
  }

  // 2. Cortesía gratuita: ¿la gente llega al muro de pago?
  let exhaustedShare = null;
  if (freeAccounts && courtesyExhausted !== null) {
    exhaustedShare = pct(courtesyExhausted, freeAccounts);
    const tone = exhaustedShare < 25 ? "bad" : "warn";
    points.push({
      tone,
      title: "Pocos llegan al muro de pago",
      text: `De ${fmt(freeAccounts)} cuentas gratuitas, ${fmt(courtesyExhausted)} (${fmtPct(exhaustedShare)}) han agotado las ${courtesyTotal} consultas de cortesía. ${exhaustedShare < 50 ? "La mayoría nunca ve la oferta de pago porque lo gratuito les alcanza: usan AllAIs de forma ocasional." : "Muchos sí ven la oferta de pago, así que el freno está después del muro."}`
    });
    if (exhaustedShare < 50) actions.push(`Mostrar el plan Fundador antes de agotar la cortesía (por ejemplo, en la consulta ${offerAt(courtesyTotal)}) y con un beneficio concreto que lo gratuito no da.`);
  } else if (perPerson && perPerson < courtesyTotal) {
    points.push({ tone: "warn", title: "Uso ligero", text: `En promedio cada persona hizo ${String(perPerson).replace(".", ",")} consultas en el periodo, menos que las ${courtesyTotal} de cortesía: la mayoría no necesita pagar para lo que usa.` });
  }

  // 3. Intención de pago y checkout
  if (subs) {
    const intent = subs.total;
    if (!intent) {
      points.push({ tone: "bad", title: "Nadie ha pulsado pagar", text: "No hay ningún intento de suscripción registrado: la oferta no está convenciendo o no se ve. El problema está antes del pago, en el valor percibido." });
      actions.push("Revisar la página de planes: precio, qué incluye cada plan y por qué conviene frente a usar ChatGPT o Gemini gratis.");
    } else if (!subs.active) {
      const share = pct(intent, people);
      points.push({
        tone: "bad",
        title: "El pago se abandona dentro de la pasarela",
        text: `${fmt(intent)} personas pulsaron pagar (${fmtPct(share)} de quienes entraron en el periodo), pero ninguna completó el registro de tarjeta: ${fmt(subs.pending)} siguen pendientes y ${fmt(subs.cancelled)} canceladas. Es el cuello de botella más claro, porque son personas que ya decidieron comprar.`
      });
      if (subs.pendingPaypal) points.push({ tone: "warn", title: "PayPal sin aprobaciones", text: `${fmt(subs.pendingPaypal)} intentos con PayPal siguen en aprobación pendiente. Conviene probar el botón de PayPal en vivo con una compra real.` });
      actions.push("Hacer una compra propia completa con Mercado Pago y con PayPal, con tarjeta real, para ver dónde se traba.");
      actions.push(`Contactar uno por uno a las ${fmt(subs.pending)} personas con pago pendiente y ofrecer ayuda o un medio alterno.`);
    } else {
      points.push({ tone: "good", title: "Ya hay suscripciones", text: `${fmt(subs.active)} suscripciones activas de ${fmt(intent)} intentos (${fmtPct(pct(subs.active, intent))}).` });
    }
  }

  // 4. Cuentas nuevas
  const newChange = compare.newAccounts?.change;
  if (newAccounts !== null && newAccounts !== undefined && newChange !== null && newChange !== undefined && newChange < -20) {
    points.push({ tone: "warn", title: "Menos cuentas nuevas", text: `Se registraron ${fmt(newAccounts)} cuentas nuevas, ${fmtPct(Math.abs(newChange))} menos que en el periodo anterior. Sin altas nuevas el embudo se vacía.` });
  }

  let bottleneck = "valor";
  if (subs && subs.total && !subs.active) bottleneck = "checkout";
  else if (exhaustedShare !== null && exhaustedShare < 50) bottleneck = "muro";
  else if (people < 100) bottleneck = "trafico";
  if (subs && subs.active) bottleneck = null;

  const headlines = {
    checkout: "Hay interés real, pero nadie termina el pago: el freno principal está en la pasarela (Mercado Pago / PayPal), no en el tráfico.",
    muro: "La gente usa AllAIs, pero casi nadie agota la cortesía gratuita, así que pocas personas llegan a ver la oferta de pago.",
    trafico: "El volumen de visitas todavía es bajo para esperar suscripciones.",
    valor: "Las personas usan la app, pero la oferta de pago no las convence."
  };
  return {
    bottleneck,
    headline: bottleneck ? headlines[bottleneck] : "Ya hay suscripciones activas.",
    points,
    actions
  };
}

module.exports = { pctChange, compareTotals, summarizeSubscriptions, buildEvaluation };
