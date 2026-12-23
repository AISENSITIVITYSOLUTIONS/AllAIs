// Uso gratuito: cortesía inicial, tope diario reducido y "Cuota agotada".
//
// Una cuenta sin suscripción tiene FREE_COURTESY_TOTAL consultas de cortesía en
// total (con el tope diario habitual). Cuando las agota pasa a ser "frecuente":
// conserva FREE_DAILY_AFTER_COURTESY consultas al día. Pero si vuelve a usarlas
// FREE_REPEAT_DAYS_LIMIT días distintos sin pagar, queda en "Cuota agotada": ya
// no tiene consultas gratis y solo ve la oferta de planes. Así quien solo vuelve
// a usarlo sin pagar se separa de los clientes reales.
//
// FREE_DAILY_AFTER_COURTESY = 0 corta en cuanto se agota la cortesía.
// FREE_REPEAT_DAYS_LIMIT = 0 desactiva el corte por días (2 al día para siempre).
//
// Además, un administrador puede marcar o desmarcar a mano una cuenta con
// "Cuota agotada" (campo quotaExhausted del documento; ver setQuotaExhausted).
//
// El total histórico vive en freeUsage/<correo>.count. La primera vez se siembra
// con lo ya consumido (documentos diarios de "usage"), para que las cuentas que
// ya eran frecuentes antes de este cambio no reciban una cortesía nueva.

const { dayKey } = require("./plans");

const COLLECTION = "freeUsage";
const DEFAULT_COURTESY = 12;
const DEFAULT_DAILY_AFTER = 2;
const DEFAULT_REPEAT_DAYS = 3;

function intFromEnv(raw, fallback) {
  const n = Math.floor(Number(raw === undefined || raw === "" ? fallback : raw));
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function limitsFromEnv(env = process.env) {
  return {
    courtesyTotal: intFromEnv(env.FREE_COURTESY_TOTAL, DEFAULT_COURTESY),
    dailyAfter: intFromEnv(env.FREE_DAILY_AFTER_COURTESY, DEFAULT_DAILY_AFTER),
    repeatDays: intFromEnv(env.FREE_REPEAT_DAYS_LIMIT, DEFAULT_REPEAT_DAYS)
  };
}

// En qué consulta de cortesía se ofrece un plan por primera vez (a la mitad:
// la 6 de 12). Así la oferta se ve antes de agotar lo gratuito.
function offerAt(courtesyTotal) {
  return Math.max(3, Math.round(Number(courtesyTotal || 0) / 2));
}

function lifetimeRef(db, email) {
  return db.collection(COLLECTION).doc(String(email).toLowerCase());
}

// Suma lo consumido antes de que existiera el contador histórico.
async function seedFromHistory(db, email) {
  const snapshot = await db.collection("usage").where("email", "==", email).get();
  let total = 0;
  snapshot.forEach((doc) => { total += Number(doc.get("count") || 0); });
  return total;
}

async function readLifetime({ db, email, now = new Date(), seed = seedFromHistory }) {
  const ref = lifetimeRef(db, email);
  const snapshot = await ref.get();
  if (snapshot.exists) {
    return {
      ref,
      count: Number(snapshot.get("count") || 0),
      marked: snapshot.get("quotaExhausted"),
      reason: snapshot.get("quotaExhaustedReason") || null,
      repeatDays: Number(snapshot.get("repeatDays") || 0),
      lastRepeatDay: snapshot.get("lastRepeatDay") || null
    };
  }
  let count = 0;
  try {
    count = await seed(db, email);
  } catch (error) {
    // Sin historial legible se empieza en cero: nunca se bloquea por un fallo de lectura.
    console.warn("AllAIs free-tier seed failed", error?.message);
  }
  await ref.set({ email, count, seededAt: now.toISOString(), updatedAt: now.toISOString() }, { merge: true });
  return { ref, count, marked: undefined, reason: null, repeatDays: 0, lastRepeatDay: null };
}

/**
 * Ajusta el derecho gratuito de una cuenta con correo. Los planes de pago, los
 * administradores y los accesos sin correo se devuelven sin cambios.
 *
 * Una cuenta en "Cuota agotada" sale con blocked: true (quota.js la rechaza sin
 * consumir). Mientras le quede cortesía y no haya consultas diarias después,
 * lleva courtesyLimit para que quota.js no deje rebasar el total.
 */
async function applyFreeTier({ db, entitlement, email, limits = limitsFromEnv(), now = new Date(), seed }) {
  if (!entitlement || entitlement.source !== "free" || !email) return entitlement;
  const { ref, count, marked, reason, repeatDays, lastRepeatDay } = await readLifetime({ db, email, now, seed });
  const exhausted = count >= limits.courtesyTotal;
  // Ya usó sus consultas diarias el número de días permitido; el último día que
  // usó termina normal y el corte aplica desde el día siguiente.
  const repeatLimit = Number(limits.repeatDays || 0);
  const repeated = repeatLimit > 0 && repeatDays >= repeatLimit && lastRepeatDay !== dayKey(now);
  const autoReason = limits.dailyAfter === 0 ? "cortesia" : "repite";
  const autoBlocked = exhausted && (limits.dailyAfter === 0 || repeated);
  // marked === false: un administrador la desmarcó a mano; eso gana a la regla automática.
  const blocked = marked === true || (autoBlocked && marked !== false);

  if (autoBlocked && marked === undefined) {
    // Primera vez que se detecta: queda registrada para el panel y las campañas.
    try {
      await ref.set({
        quotaExhausted: true,
        quotaExhaustedAt: now.toISOString(),
        quotaExhaustedReason: autoReason
      }, { merge: true });
    } catch (error) {
      console.warn("AllAIs free-tier mark failed", error?.message);
    }
  }

  const unblockedAfter = exhausted && !blocked;
  const daily = unblockedAfter ? (limits.dailyAfter > 0 ? limits.dailyAfter : entitlement.daily) : entitlement.daily;
  return {
    ...entitlement,
    daily,
    blocked,
    courtesyLimit: !exhausted && limits.dailyAfter === 0 ? limits.courtesyTotal : null,
    lifetimeRef: ref,
    courtesy: {
      total: limits.courtesyTotal,
      used: Math.min(count, limits.courtesyTotal),
      remaining: blocked ? 0 : Math.max(0, limits.courtesyTotal - count),
      exhausted,
      blocked,
      reason: blocked ? (marked === true ? (reason || autoReason) : autoReason) : null,
      dailyAfter: limits.dailyAfter,
      repeatDays,
      repeatLimit
    }
  };
}

/** Marca (true) o desmarca (false) a mano una cuenta con "Cuota agotada". */
async function setQuotaExhausted({ db, email, exhausted, by, now = new Date() }) {
  const ref = lifetimeRef(db, email);
  await ref.set({
    email: String(email).toLowerCase(),
    quotaExhausted: Boolean(exhausted),
    quotaExhaustedAt: now.toISOString(),
    quotaExhaustedReason: exhausted ? "manual" : "desmarcada",
    quotaExhaustedBy: by || null,
    updatedAt: now.toISOString()
  }, { merge: true });
}

module.exports = {
  offerAt,
  COLLECTION,
  limitsFromEnv,
  lifetimeRef,
  readLifetime,
  applyFreeTier,
  seedFromHistory,
  setQuotaExhausted
};
