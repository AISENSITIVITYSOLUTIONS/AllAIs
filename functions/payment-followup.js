// Tareas periódicas de cobro (cada 10 minutos):
//   1. Revisa en Mercado Pago las órdenes de pago único que siguen pendientes, por si
//      el aviso no llegó (una ficha de OXXO se paga horas después).
//   2. Seguimiento: a quien pulsó pagar y no terminó, un correo con un enlace de pago
//      directo, sin tarjeta registrada. Uno por persona cada 7 días.
//   3. Pagos únicos: recuerda renovar 3 días antes y avisa cuando el acceso terminó.
//
// El seguimiento va por correo porque AllAIs solo conoce el correo de sus cuentas.
// Solo aplica a intentos con checkoutStartedAt (los creados desde este cambio): los
// anteriores ya recibieron un correo personal.

const oneTime = require("./one-time");
const { getPlan, QUOTA_TIME_ZONE } = require("./plans");
const { isAdminEmail } = require("./admins");
const campaign = require("./campaign");
const { randomUUID } = require("node:crypto");

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const FOLLOWUP_AFTER = 10 * MINUTE;
const FOLLOWUP_UNTIL = DAY;
const FOLLOWUP_EVERY = 7 * DAY;
const RECHECK_AFTER = 30 * MINUTE;
const ORDER_LIFETIME = { mercado_pago: 10 * DAY, transferencia: 15 * DAY };
const REMIND_BEFORE = 3 * DAY;
const SITE = "https://allais.nni.ai";

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const age = (iso, now) => now.getTime() - new Date(iso).getTime();

// accessUntil es la medianoche posterior al último día: se muestra ese último día.
function lastDayText(accessUntil) {
  return new Intl.DateTimeFormat("es-MX", { timeZone: QUOTA_TIME_ZONE, day: "numeric", month: "long", year: "numeric" })
    .format(new Date(new Date(accessUntil).getTime() - MINUTE));
}

function layout({ subject, paragraphs, cta, url, footer = [] }) {
  const sign = ["El equipo de AllAIs by NNI", "Mensaje automático. Si necesitas ayuda, responde a este correo."];
  const text = ["Hola:", "", ...paragraphs.flatMap((p) => [p, ""]), `${cta}: ${url}`, "", ...sign, ...footer.flatMap((f) => ["", f.text])].join("\n");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:540px;margin:auto;color:#1c2536;font-size:15px;line-height:1.55">
<p style="font-size:18px;font-weight:bold;color:#0a1628">AllAIs by NNI</p><p>Hola:</p>
${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n")}
<p style="margin:22px 0"><a href="${escapeHtml(url)}" style="background:#0a1628;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold;display:inline-block">${escapeHtml(cta)}</a></p>
<p>${sign.map(escapeHtml).join("<br>")}</p>
${footer.map((f) => `<p style="font-size:12px;color:#6b7689">${f.html}</p>`).join("\n")}</div>`;
  return { subject, text, html };
}

function followUpMail({ order, unsubscribeUrl, whatsapp }) {
  const name = getPlan(order.plan)?.name || order.plan;
  const footer = [];
  if (whatsapp) footer.push({ text: `¿Dudas? Escríbenos por WhatsApp: https://wa.me/${whatsapp}`, html: `¿Dudas? <a href="https://wa.me/${whatsapp}">Escríbenos por WhatsApp</a>.` });
  footer.push({
    text: `Si no quieres recibir más correos de AllAIs, date de baja aquí: ${unsubscribeUrl}`,
    html: `Si no quieres recibir más correos de AllAIs, <a href="${escapeHtml(unsubscribeUrl)}">date de baja aquí</a>.`
  });
  return layout({
    subject: "Termina tu pago de AllAIs sin registrar tarjeta",
    paragraphs: [
      `Empezaste a contratar el plan ${name} de AllAIs y el pago no se completó. No se te cobró nada.`,
      `Si prefieres no dejar una tarjeta registrada, puedes pagar solo un mes: $${order.amount} MXN en OXXO, por transferencia o con tarjeta de débito. No se renueva solo.`,
      "Tu acceso se activa en cuanto Mercado Pago confirma el pago."
    ],
    cta: `Pagar 1 mes por $${order.amount} MXN`,
    url: order.initPoint,
    footer
  });
}

function activationMail(order) {
  return layout({
    subject: "Tu acceso a AllAIs ya está activo",
    paragraphs: [
      `Recibimos tu pago de $${order.amount} MXN. Tu plan ${getPlan(order.plan)?.name || order.plan} está activo hasta el ${lastDayText(order.accessUntil)}.`,
      "Es un pago único: no se renueva solo ni se te cobrará nada más. Te avisaremos unos días antes de que termine."
    ],
    cta: "Entrar a AllAIs",
    url: `${SITE}/?utm_source=correo&utm_medium=email&utm_campaign=pago_unico_activo`
  });
}

function renewalMail({ order, accessUntil, expired }) {
  const name = getPlan(order.plan)?.name || order.plan;
  const day = lastDayText(accessUntil);
  return layout({
    subject: expired ? "Tu acceso a AllAIs terminó" : "Tu acceso a AllAIs está por terminar",
    paragraphs: [
      expired
        ? `Tu plan ${name} terminó el ${day}. No se te cobró nada.`
        : `Tu plan ${name} está activo hasta el ${day}. Como fue un pago único, no se renueva solo.`,
      `Para ${expired ? "recuperarlo" : "seguir sin interrupciones"}, paga otro mes por $${order.amount} MXN en OXXO, por transferencia o con tarjeta.${expired ? "" : " Se suma a los días que te quedan."}`
    ],
    cta: `Renovar 1 mes por $${order.amount} MXN`,
    url: order.initPoint
  });
}

/**
 * deps:
 *   db, now, env
 *   sendMail(message)            correo saliente, o null si no está configurado
 *   sync(order)                  one-time.syncOrder + correo de activación
 *   checkPending(uid, data)      estado real de una suscripción a medias ("pending", "active", ...)
 *   createLink(user, planId, origin)  orden de 1 mes con enlace, o null si el plan ya no se vende
 */
async function runFollowUps({ db, now = new Date(), env = process.env, sendMail = null, sync, checkPending, createLink }) {
  const stats = { checked: 0, activated: 0, followUps: 0, reminders: 0, expired: 0, errors: 0 };
  const guard = async (label, id, fn) => {
    try { await fn(); } catch (error) {
      stats.errors += 1;
      console.error(`AllAIs seguimiento de pago: ${label}`, { id, message: error?.message });
      if (campaign.isFatalSmtpError(error)) sendMail = null; // insistir empeora el bloqueo
    }
  };
  // Se marca antes de enviar (nunca dos correos) y se desmarca si el envío falla.
  const sendOnce = async (ref, field, value, previous, message) => {
    await ref.set({ [field]: value }, { merge: true });
    try { await sendMail(message); } catch (error) {
      await ref.set({ [field]: previous ?? null }, { merge: true });
      throw error;
    }
  };

  // 1. Órdenes pendientes
  const orders = await db.collection(oneTime.COLLECTION).where("status", "==", "pending").limit(500).get();
  for (const doc of orders.docs) {
    const order = doc.data();
    await guard("orden", doc.id, async () => {
      const due = order.method === "mercado_pago" && !(order.lastCheckedAt && age(order.lastCheckedAt, now) < RECHECK_AFTER);
      if (due) {
        stats.checked += 1;
        const { result } = await sync(order);
        if (["activated", "extended"].includes(result)) stats.activated += 1;
        if (!["unpaid", "voucher"].includes(result)) return;
        await doc.ref.set({ lastCheckedAt: now.toISOString() }, { merge: true });
      }
      if (age(order.createdAt, now) > (ORDER_LIFETIME[order.method] || 10 * DAY)) {
        await doc.ref.set({ status: "expired" }, { merge: true });
      }
    });
  }

  // 2. Seguimiento a pagos a medias
  if (sendMail) {
    const pending = await db.collection("subscriptions").where("status", "==", "pending").limit(500).get();
    for (const doc of pending.docs) {
      const data = doc.data();
      if (!sendMail) break;
      if (!data.checkoutStartedAt || !data.email || isAdminEmail(data.email, env)) continue;
      const elapsed = age(data.checkoutStartedAt, now);
      if (elapsed < FOLLOWUP_AFTER || elapsed > FOLLOWUP_UNTIL) continue;
      if (data.followUpSentAt && age(data.followUpSentAt, now) < FOLLOWUP_EVERY) continue;
      await guard("seguimiento", doc.id, async () => {
        const mailRef = db.collection(campaign.COLLECTION).doc(campaign.mailingId(data.email));
        const mailing = await mailRef.get();
        if (mailing.exists && mailing.get("optOut")) return;
        // Quien ya pagó, tiene su ficha de OXXO o espera su transferencia no recibe nada.
        if (await checkPending(doc.id, data) !== "pending") return;
        const order = await createLink({ uid: doc.id, email: data.email }, data.plan, "seguimiento", data.orderId || null);
        if (!order) return;
        const token = (mailing.exists && mailing.get("token")) || randomUUID().replace(/-/g, "");
        await mailRef.set({ email: data.email, token }, { merge: true });
        const url = campaign.unsubscribeUrl(token);
        const mail = followUpMail({ order, unsubscribeUrl: url, whatsapp: String(env.PAGO_WHATSAPP || "").replace(/\D/g, "") });
        await sendOnce(doc.ref, "followUpSentAt", now.toISOString(), data.followUpSentAt, {
          to: data.email, ...mail,
          headers: { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
        });
        stats.followUps += 1;
      });
    }
  }

  // 3. Renovación y vencimiento de pagos únicos
  const prepaid = await db.collection("subscriptions").where("gateway", "==", oneTime.GATEWAY).limit(1000).get();
  for (const doc of prepaid.docs) {
    const data = doc.data();
    if (!["active", "expired"].includes(data.status) || !data.accessUntil) continue;
    const left = -age(data.accessUntil, now);
    await guard("renovación", doc.id, async () => {
      if (left <= 0 && data.status === "active") {
        await doc.ref.set({ status: "expired" }, { merge: true });
        stats.expired += 1;
      }
      if (!sendMail || left > REMIND_BEFORE || left < -2 * DAY) return;
      const expired = left <= 0;
      const field = expired ? "expiredNoticeFor" : "renewalNoticeFor";
      if (data[field] === data.accessUntil) return;
      const order = await createLink({ uid: doc.id, email: data.email }, data.plan, "renovacion", null, { renewing: !expired });
      if (!order) return;
      await sendOnce(doc.ref, field, data.accessUntil, data[field], { to: data.email, ...renewalMail({ order, accessUntil: data.accessUntil, expired }) });
      stats.reminders += 1;
    });
  }
  return stats;
}

module.exports = { runFollowUps, followUpMail, activationMail, renewalMail, lastDayText };
