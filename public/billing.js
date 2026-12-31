// Suscripciones de AllAIs con Mercado Pago. Solo interfaz: el cobro y el estado viven en la función /billing.
// Los montos mostrados deben coincidir con las variables MP_PRICE_* de functions/.env; el servidor es quien cobra.
//
// Los identificadores (lanzamiento, profesional_1..3) son los del backend y no cambian.
// Los nombres comerciales viven solo aquí.

const ICONS = {
  cube: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
  layers: '<path d="m12 2 9 5-9 5-9-5 9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
  chart: '<path d="M5 20V11"/><path d="M12 20V4"/><path d="M19 20v-6"/>'
};

const PLANS = [
  {
    id: "profesional_1",
    name: "Esencial",
    price: 199,
    tagline: "Resuelve tus tareas del día a día.",
    icon: "cube",
    features: [
      "300 consultas al mes",
      "Chat con los modelos habilitados",
      "15 imágenes + 30 s de video al mes",
      "Carga individual de documentos",
      "Exportación en PDF"
    ]
  },
  {
    id: "profesional_2",
    name: "Profesional",
    price: 299,
    tagline: "Investiga, compara y entrega mejor.",
    icon: "layers",
    featured: true,
    features: [
      "600 consultas al mes",
      "Todo lo incluido en Esencial",
      "40 imágenes + 60 s de video al mes",
      "Comparación de dos modelos",
      "Exportación en Word y PDF"
    ]
  },
  {
    id: "profesional_3",
    name: "Avanzado",
    price: 399,
    tagline: "Aborda proyectos más exigentes.",
    icon: "chart",
    features: [
      "1000 consultas al mes",
      "Todo lo incluido en Profesional",
      "80 imágenes + 90 s de video al mes",
      "Comparación de tres modelos",
      "Análisis de CSV y JSON"
    ]
  }
];

// Lanzamiento ofrece el mismo cupo que Esencial a precio promocional, no es un nivel aparte.
// Por eso lleva fecha límite: sin ella, el plan más barato sería el de mejor relación.
// Cierre de la promoción: cubre todo noviembre de 2026 (hasta el 30) y termina a la
// medianoche siguiente, hora de la Ciudad de México (UTC-6 todo el año).
// Esta fecha solo decide lo que se muestra; quien autoriza la contratación es el
// backend (functions/plans.js), con la misma fecha. Si alguien edita esta línea
// en su navegador, el servidor rechaza el plan igual.
// Dos fases: prueba de lanzamiento (noviembre, cobro diferido al 1-dic) y Precio
// fundador (del 1-dic al 31-ene: $99 al mes para los primeros 100 suscriptores).
const LAUNCH_TRIAL_ENDS_AT = Date.UTC(2026, 11, 1, 6, 0, 0);
const PROMO_ENDS_AT = Date.UTC(2027, 1, 1, 6, 0, 0);
const founderPhase = () => Date.now() >= LAUNCH_TRIAL_ENDS_AT;
// Se enciende cuando el servidor informa que ya no quedan lugares de Precio fundador.
let founderSoldOut = false;
const promoOpen = () => Date.now() < PROMO_ENDS_AT && !founderSoldOut;

const LAUNCH = {
  id: "lanzamiento",
  name: "Lanzamiento",
  price: 99,
  note: "300 consultas al mes, 10 al día · 10 imágenes al mes.",
  deadline: "Precio fundador: $99 al mes para los primeros 100 suscriptores, a más tardar el 31 de enero de 2027."
};

// Plan Familiar («Regala IA esta Navidad»): una suscripción para hasta 5 personas,
// cada una con su cuenta y su propio cupo. Se cobra desde el primer mes (sin prueba).
// El listón navideño se muestra hasta el Día de Reyes y el de enero hasta el cierre
// de la promoción; el plan sigue después al mismo precio.
const FAMILY = {
  id: "familiar",
  name: "Familiar",
  price: 300,
  people: 5,
  perPerson: 60
};
const CHRISTMAS_ENDS_AT = Date.UTC(2027, 0, 7, 6, 0, 0);
const christmasOn = () => Date.now() < CHRISTMAS_ENDS_AT;
const familySeasonOn = () => Date.now() < PROMO_ENDS_AT;

const ALL_PLANS = [...PLANS, LAUNCH, FAMILY];
const PLAN_NAME = Object.fromEntries(ALL_PLANS.map((plan) => [plan.id, plan.name]));

const STATUS_TEXT = {
  none: "",
  pending: "Tu pago se quedó a medias y no se cobró nada. Elige tu plan para terminarlo.",
  active: "Tu suscripción está activa.",
  paused: "Tu suscripción está pausada.",
  expired: "El periodo que pagaste terminó. Elige un plan para seguir.",
  cancelled: "Tu suscripción fue cancelada. Puedes contratar de nuevo cuando quieras.",
  unknown: "Estamos revisando tu suscripción."
};

const HEAD_NEW = {
  title: 'Elige el plan que impulse <em>tu trabajo</em>',
  sub: "Desde tus primeras ideas hasta proyectos de mayor alcance."
};
const HEAD_LIVE = {
  title: 'Tu suscripción en <em>AllAIs</em>',
  sub: "Cambia de plan cuando quieras. La tarjeta registrada no se vuelve a pedir."
};
const CANCEL_LABEL = "Cancelar suscripción";

// Paleta propia del panel: es una superficie de producto y se mantiene oscura en ambos temas,
// para que el contraste de la propuesta no dependa del tema de la app.
const STYLES = `
.billing-cta {
  position: relative;
  overflow: hidden;
  width: 100%;
  min-height: 52px;
  border: 0;
  border-radius: var(--radius-m);
  background: linear-gradient(120deg, #5b47e0, #8b7cff, #3a2f8a, #5b47e0);
  background-size: 300% 300%;
  color: #fff;
  font: inherit;
  font-weight: 700;
  font-size: 16px;
  letter-spacing: .01em;
  cursor: pointer;
  box-shadow: 0 10px 28px -10px rgba(139,124,255, .65);
  animation: billingFlow 6s ease infinite, billingPulse 2.4s ease-in-out infinite;
}
.billing-cta::after {
  content: "";
  position: absolute;
  top: 0; left: -75%;
  width: 50%; height: 100%;
  background: linear-gradient(100deg, transparent, rgba(255,255,255,.45), transparent);
  transform: skewX(-20deg);
  animation: billingShine 2.8s ease-in-out infinite;
}
.billing-cta:hover { transform: translateY(-1px); }
.billing-cta:focus-visible { outline: 3px solid var(--accent-ring); outline-offset: 3px; }
@keyframes billingFlow { 0%{background-position:0% 50%} 50%{background-position:100% 50%} 100%{background-position:0% 50%} }
@keyframes billingPulse {
  0%,100% { box-shadow: 0 10px 28px -10px rgba(139,124,255,.65), 0 0 0 0 rgba(139,124,255,.45); }
  50% { box-shadow: 0 12px 34px -8px rgba(139,124,255,.9), 0 0 0 8px rgba(139,124,255,0); }
}
@keyframes billingShine { 0%{left:-75%} 60%,100%{left:125%} }

.billing-dialog {
  width: min(1120px, 94vw);
  max-height: 94vh;
  padding: 0;
  border: 0;
  background: transparent;
  overflow: visible;
}
.billing-dialog::backdrop { background: rgba(4,10,22,.72); backdrop-filter: blur(4px); }

.billing-sheet {
  --bp-ink: #eef4fd;
  --bp-ink-2: #9db2ce;
  --bp-ink-3: #7d93b1;
  --bp-line: rgba(130,170,225,.20);
  --bp-panel: #112543;
  --bp-blue: #3b82f6;
  --bp-blue-2: #60a5fa;
  --bp-blue-3: #93c5fd;

  box-sizing: border-box;
  position: relative;
  max-height: 94vh;
  overflow-y: auto;
  padding: 34px 34px 24px;
  border: 1px solid var(--bp-line);
  border-radius: 24px;
  background:
    radial-gradient(90% 70% at 8% 0%, rgba(59,130,246,.20), transparent 60%),
    radial-gradient(80% 70% at 100% 100%, rgba(37,99,235,.18), transparent 60%),
    linear-gradient(160deg, #0d1e38, #091429 70%);
  color: var(--bp-ink);
  box-shadow: 0 40px 90px -30px rgba(0,0,0,.8);
  scrollbar-width: thin;
  scrollbar-color: rgba(130,170,225,.3) transparent;
}

.billing-close {
  position: absolute;
  top: 20px; right: 20px;
  display: grid;
  place-items: center;
  width: 40px; height: 40px;
  padding: 0;
  border: 1px solid var(--bp-line);
  border-radius: 12px;
  background: rgba(255,255,255,.04);
  color: var(--bp-ink-2);
  cursor: pointer;
  transition: color .15s ease, border-color .15s ease, background .15s ease;
}
.billing-close:hover { color: var(--bp-ink); border-color: var(--bp-blue-2); background: rgba(59,130,246,.14); }
.billing-close svg { width: 18px; height: 18px; stroke: currentColor; stroke-width: 2; fill: none; stroke-linecap: round; }

.billing-eyebrow { margin: 0 0 18px; font-size: .82rem; font-weight: 600; letter-spacing: .04em; color: var(--bp-ink-3); }
.billing-eyebrow b { color: var(--bp-ink); font-weight: 700; }
.billing-eyebrow b i { color: var(--bp-blue-2); font-style: normal; }

.billing-head { margin: 0 0 22px; text-align: center; }
.billing-head h2 {
  margin: 0 0 8px;
  font-family: inherit;
  font-size: clamp(1.5rem, 1rem + 1.7vw, 2.3rem);
  font-weight: 800;
  line-height: 1.15;
  letter-spacing: -.02em;
  color: #fff;
}
.billing-head h2 em { font-style: normal; color: var(--bp-blue-3); }
.billing-head .billing-sub { margin: 0; font-size: 1rem; color: var(--bp-ink-2); }
.billing-head .billing-status { min-height: 1.1em; margin: 10px 0 0; font-size: .92rem; font-weight: 600; color: var(--bp-blue-3); }

.billing-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 18px; align-items: stretch; }
.billing-card--launch { border-color: rgba(234,179,8,.35); background: rgba(234,179,8,.06); }
.billing-ribbon.billing-ribbon--launch { background: rgba(234,179,8,.18); color: #fde68a; border-color: rgba(234,179,8,.35); }
.billing-launch-deadline { margin: 0 0 14px; font-size: .82rem; color: var(--bp-ink-2); line-height: 1.4; }
.billing-launch-deadline b { color: #fde68a; }

.billing-card {
  box-sizing: border-box;
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 24px 22px;
  border: 1px solid var(--bp-line);
  border-radius: 18px;
  background: linear-gradient(180deg, rgba(23,47,82,.72), rgba(14,30,55,.72));
}
.billing-card.is-featured {
  /* Sobresale un poco por arriba y por abajo, como en la propuesta. */
  margin: -14px 0;
  padding-top: 44px;
  border-color: rgba(96,165,250,.55);
  background: linear-gradient(180deg, rgba(37,80,160,.5), rgba(14,32,66,.78));
  box-shadow: 0 0 0 1px rgba(96,165,250,.25), 0 24px 50px -24px rgba(59,130,246,.75);
}
.billing-ribbon {
  position: absolute;
  top: 0; left: 0; right: 0;
  padding: 7px 0;
  border-radius: 17px 17px 0 0;
  background: linear-gradient(90deg, var(--bp-blue), var(--bp-blue-2));
  color: #fff;
  font-size: .78rem;
  font-weight: 700;
  letter-spacing: .03em;
  text-align: center;
}

.billing-card-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.billing-card h3 { margin: 0; font-family: inherit; font-size: 1.45rem; font-weight: 700; letter-spacing: -.01em; color: #fff; }
.billing-card .billing-tagline { margin: 4px 0 0; font-size: .9rem; line-height: 1.4; color: var(--bp-ink-2); }
.billing-icon { flex: none; width: 28px; height: 28px; stroke: var(--bp-blue-2); stroke-width: 1.7; fill: none; stroke-linecap: round; stroke-linejoin: round; }

.billing-price { display: flex; align-items: baseline; gap: 8px; margin: 16px 0 14px; }
.billing-price strong { font-size: 2.6rem; font-weight: 800; letter-spacing: -.03em; line-height: 1; color: #fff; }
.billing-price span { font-size: .95rem; font-weight: 500; color: var(--bp-ink-2); }

.billing-features { list-style: none; margin: 0 0 20px; padding: 18px 0 0; border-top: 1px solid var(--bp-line); display: grid; gap: 11px; }
.billing-features li { display: flex; align-items: flex-start; gap: 10px; font-size: .92rem; line-height: 1.35; color: var(--bp-ink); }
.billing-check { flex: none; width: 20px; height: 20px; margin-top: 1px; color: var(--bp-blue-2); }

.billing-choose {
  margin-top: auto;
  width: 100%;
  padding: 13px 16px;
  border: 1px solid rgba(147,197,253,.45);
  border-radius: 12px;
  background: transparent;
  color: var(--bp-ink);
  font: inherit;
  font-size: 1rem;
  font-weight: 700;
  cursor: pointer;
  transition: background .15s ease, border-color .15s ease, color .15s ease, transform .15s ease;
}
.billing-choose:hover:not(:disabled) { background: rgba(59,130,246,.18); border-color: var(--bp-blue-2); transform: translateY(-1px); }
.billing-choose:focus-visible { outline: 3px solid rgba(96,165,250,.5); outline-offset: 2px; }
.billing-card.is-featured .billing-choose {
  border-color: transparent;
  background: linear-gradient(90deg, var(--bp-blue), var(--bp-blue-2));
  color: #fff;
  box-shadow: 0 14px 30px -14px rgba(59,130,246,.9);
}
.billing-card.is-featured .billing-choose:hover:not(:disabled) { filter: brightness(1.08); }
.billing-choose:disabled { cursor: default; }
.billing-card.is-current { border-color: var(--bp-blue-2); }
.billing-card.is-current .billing-choose {
  background: rgba(96,165,250,.16);
  border-color: var(--bp-blue-2);
  color: var(--bp-blue-3);
  box-shadow: none;
}
.billing-choose:disabled:not(.is-current-btn) { opacity: .45; }

.billing-launch {
  display: flex;
  align-items: center;
  gap: 18px;
  margin-top: 18px;
  padding: 18px 22px;
  border: 1px solid rgba(96,165,250,.38);
  border-radius: 16px;
  background: linear-gradient(90deg, rgba(37,99,235,.26), rgba(29,78,216,.14));
}
.billing-launch .billing-rocket { font-size: 1.5rem; line-height: 1; }
.billing-launch .billing-launch-title { font-size: 1.15rem; font-weight: 700; color: #fff; white-space: nowrap; }
.billing-launch .billing-launch-title b { color: var(--bp-blue-3); }
.billing-launch .billing-launch-title small { font-size: .85rem; font-weight: 600; color: var(--bp-blue-3); }
.billing-launch .billing-launch-note {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding-left: 18px;
  border-left: 1px solid rgba(147,197,253,.3);
  font-size: .95rem;
  line-height: 1.4;
  color: var(--bp-ink-2);
}
.billing-launch .billing-launch-note b { color: var(--bp-blue-3); font-weight: 700; }
.billing-launch .billing-choose { width: auto; flex: none; margin: 0; padding: 10px 20px; font-size: .92rem; }

.billing-manage { display: flex; justify-content: center; margin-top: 16px; }
.billing-card--family { border-color: rgba(220, 38, 38, .55); }
@media (min-width: 1101px) {
  .billing-card--family { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr 1.2fr; column-gap: 36px; align-content: start; }
  .billing-card--family > .billing-card-top { grid-column: 1; grid-row: 1; }
  .billing-card--family > .billing-price { grid-column: 1; grid-row: 2; }
  .billing-card--family > .billing-per-person { grid-column: 1; grid-row: 3; }
  .billing-card--family > .billing-choose { grid-column: 1; grid-row: 4; align-self: end; }
  .billing-card--family > .billing-features { grid-column: 2; grid-row: 1 / span 3; }
  .billing-card--family > .billing-launch-deadline { grid-column: 2; grid-row: 4; align-self: end; margin: 0; }
}
.billing-ribbon--family { background: linear-gradient(120deg, #b91c1c, #15803d); color: #fff; }
.billing-per-person { margin: -4px 0 10px; color: #86efac; font-weight: 700; font-size: 14px; }
.billing-family { margin: 18px auto 0; max-width: 560px; padding: 16px 18px; border-radius: 14px; background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.12); }
.billing-family[hidden] { display: none; }
.billing-family-title { margin: 0 0 4px; font-size: 17px; }
.billing-family-hint { margin: 0 0 10px; opacity: .8; font-size: 14px; }
.billing-family-list { list-style: none; margin: 0 0 12px; padding: 0; display: grid; gap: 6px; }
.billing-family-list li { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 10px; background: rgba(255,255,255,.06); font-size: 14px; word-break: break-all; }
.billing-family-list li.is-owner { opacity: .75; }
.billing-family-remove { border: 0; background: transparent; color: #fca5a5; cursor: pointer; font: inherit; font-size: 13px; }
.billing-family-form { display: flex; gap: 8px; }
.billing-family-form[hidden] { display: none; }
.billing-family-form input { flex: 1; min-width: 0; padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.25); color: inherit; font: inherit; }
.billing-family-add { padding: 10px 16px; border: 0; border-radius: 10px; background: #5b47e0; color: #fff; font: inherit; font-weight: 700; cursor: pointer; }
.billing-manage[hidden] { display: none; }
.billing-cancel {
  padding: 9px 18px;
  border: 1px solid var(--bp-line);
  border-radius: 12px;
  background: transparent;
  color: var(--bp-ink-3);
  font: inherit;
  font-size: .88rem;
  cursor: pointer;
  transition: border-color .15s ease, color .15s ease;
}
.billing-cancel:hover:not(:disabled) { border-color: #f87171; color: #fca5a5; }
.billing-cancel.is-confirming { border-color: #f87171; color: #fca5a5; font-weight: 700; }
.billing-cancel:disabled { opacity: .5; cursor: not-allowed; }
.billing-cancel:focus-visible { outline: 3px solid rgba(248,113,113,.45); outline-offset: 2px; }

.billing-message { min-height: 1.2em; margin: 14px 0 0; text-align: center; font-size: .92rem; color: #fca5a5; }
.billing-message.is-ok { color: var(--bp-blue-3); font-weight: 600; }

.billing-launch[hidden] { display: none; }
.billing-guarantee { margin: 8px 0 0; text-align: center; font-size: .78rem; line-height: 1.35; color: #fde68a; }
.billing-card--launch.is-featured { border-color: rgba(234,179,8,.6); background: linear-gradient(180deg, rgba(120,90,10,.32), rgba(14,32,66,.8)); box-shadow: 0 0 0 1px rgba(234,179,8,.3), 0 24px 50px -24px rgba(234,179,8,.6); }
.billing-card--launch.is-featured .billing-choose { background: linear-gradient(120deg, #eab308, #f59e0b); border-color: transparent; color: #1c1404; }

/* "¿Nada te convence?": se muestra una sola vez, al intentar cerrar sin elegir. */
.billing-exit { display: none; max-width: 520px; margin: 6px auto 0; text-align: center; }
.billing-sheet.is-exit .billing-exit { display: block; }
.billing-sheet.is-exit .billing-head,
.billing-sheet.is-exit .billing-grid,
.billing-sheet.is-exit .billing-manage { display: none; }
.billing-exit h3 { margin: 0 0 6px; font-size: 1.6rem; font-weight: 800; letter-spacing: -.01em; color: #fff; }
.billing-exit .billing-exit-lead { margin: 0 0 16px; font-size: 1rem; line-height: 1.45; color: var(--bp-ink-2); }
.billing-exit .billing-exit-lead b { color: #fde68a; }
.billing-exit ul { list-style: none; margin: 0 0 18px; padding: 12px 16px; border: 1px solid rgba(234,179,8,.3); border-radius: 14px; background: rgba(234,179,8,.06); text-align: left; }
.billing-exit li { display: flex; gap: 8px; padding: 4px 0; font-size: .92rem; line-height: 1.4; color: var(--bp-ink); }
.billing-exit li svg { flex: none; width: 16px; height: 16px; margin-top: 2px; stroke: #fde68a; }
.billing-exit .billing-choose { background: linear-gradient(120deg, #eab308, #f59e0b); border-color: transparent; color: #1c1404; font-size: 1rem; }
.billing-exit-links { display: flex; justify-content: center; gap: 18px; margin: 12px 0 0; }
.billing-exit-links button { border: 0; background: none; padding: 4px 0; font: inherit; font-size: .86rem; color: var(--bp-ink-3); text-decoration: underline; cursor: pointer; }
.billing-exit-links button:hover { color: var(--bp-ink); }

.billing-foot { margin: 18px 0 0; padding-top: 16px; border-top: 1px solid var(--bp-line); text-align: center; }
.billing-foot p { margin: 0 0 5px; font-size: .82rem; line-height: 1.45; color: var(--bp-ink-3); }
.billing-foot p:last-child { margin: 0; }

@media (max-width: 1100px) {
  .billing-grid { grid-template-columns: repeat(2, 1fr); }
}
@media (max-width: 600px) {
  .billing-grid { grid-template-columns: 1fr; }
  .billing-card.is-featured { order: -1; margin: 0; }
  .billing-card.is-pending { order: -2; }
  .billing-sheet { padding: 28px 20px 20px; border-radius: 20px; }
}
@media (prefers-reduced-motion: reduce) {
  .billing-cta { animation: none; }
  .billing-cta::after { animation: none; }
  .billing-choose:hover:not(:disabled) { transform: none; }
}

/* Aviso previo al checkout de Mercado Pago: le dice al usuario qué correo
   exacto debe usar y lo copia al portapapeles. Evita el rechazo de MP por
   "El e-mail no coincide con el de la suscripción". */
/* Es un <dialog> abierto con showModal(), no un div: el dialogo de planes
   tambien usa showModal() y vive en el "top layer" del navegador, una capa
   que ignora por completo el z-index. Un div normal queda SIEMPRE detras,
   aunque tenga z-index maximo — por eso este aviso parecia no aparecer. Dos
   elementos en el top layer se apilan por orden de showModal(), asi que al
   abrirse despues queda encima. */
/* Payment Gateway Dialog - usa <dialog>.showModal() para entrar al top layer */
.payment-gateway-dialog {
  border: none; padding: 0; margin: 0;
  width: 100vw; max-width: 100vw; height: 100dvh; max-height: 100dvh;
  background: linear-gradient(135deg, #0a0f18 0%, #151d2d 50%, #0d1420 100%);
  display: flex; align-items: center; justify-content: center;
  overflow: auto;
  animation: fadeIn 0.3s ease;
}
.payment-gateway-dialog::backdrop {
  background: transparent;
}
@keyframes fadeIn {
  from { opacity: 0; } to { opacity: 1; }
}
.payment-gateway-container {
  width: 100%; max-width: 900px;
  display: flex; flex-direction: column; gap: 48px;
}
.payment-gateway-header {
  text-align: center;
}
.payment-gateway-title {
  margin: 0 0 12px;
  font-size: 36px; font-weight: 800;
  background: linear-gradient(120deg, #68a0ff, #5a95ff, #7bb3ff);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
  letter-spacing: -0.5px;
}
.payment-gateway-subtitle {
  margin: 0;
  font-size: 16px; line-height: 1.6;
  color: #cbd5e1;
}
.payment-gateway-grid {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 32px;
}
.payment-gateway-option {
  background: linear-gradient(135deg, rgba(15, 22, 33, 0.8) 0%, rgba(26, 38, 55, 0.8) 100%);
  border: 1.5px solid rgba(104, 160, 255, 0.3);
  border-radius: 20px;
  padding: 40px 32px;
  text-align: center;
  display: flex; flex-direction: column; align-items: center; gap: 16px;
  transition: all 0.3s ease;
  cursor: pointer;
}
.payment-gateway-option:hover {
  border-color: rgba(104, 160, 255, 0.6);
  background: linear-gradient(135deg, rgba(15, 22, 33, 0.95) 0%, rgba(26, 38, 55, 0.95) 100%);
  transform: translateY(-4px);
  box-shadow: 0 20px 60px rgba(104, 160, 255, 0.2);
}
.payment-gateway-icon {
  font-size: 64px; line-height: 1;
  animation: bounce 0.6s ease;
}
@keyframes bounce {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-8px); }
}
.payment-gateway-name {
  margin: 0;
  font-size: 24px; font-weight: 700;
  color: #e6ecf5;
  letter-spacing: -0.3px;
}
.payment-gateway-description {
  margin: 0;
  font-size: 14px;
  color: #94a3b8;
  line-height: 1.5;
}
.payment-gateway-button {
  width: 100%;
  padding: 14px 24px;
  margin-top: 12px;
  background: linear-gradient(120deg, #68a0ff 0%, #4b7bd4 100%);
  color: #ffffff;
  border: 1.5px solid rgba(104, 160, 255, 0.6);
  border-radius: 12px;
  font-size: 15px; font-weight: 700;
  font-family: inherit;
  cursor: pointer;
  transition: all 0.2s ease;
  box-shadow: 0 8px 20px rgba(104, 160, 255, 0.25);
}
.payment-gateway-button:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 30px rgba(104, 160, 255, 0.35);
  filter: brightness(1.05);
}
.payment-gateway-button:active {
  transform: translateY(0);
}
.payment-gateway-footer {
  display: flex; justify-content: center;
}
.payment-gateway-cancel {
  padding: 12px 32px;
  background: transparent;
  color: #cbd5e1;
  border: 1.5px solid rgba(148, 163, 184, 0.4);
  border-radius: 12px;
  font-size: 15px; font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  transition: all 0.2s ease;
}
.payment-gateway-cancel:hover {
  background: rgba(148, 163, 184, 0.1);
  color: #e6ecf5;
  border-color: rgba(148, 163, 184, 0.6);
}
@media (max-width: 768px) {
  .payment-gateway-title { font-size: 28px; }
  .payment-gateway-grid { grid-template-columns: 1fr; gap: 24px; }
  .payment-gateway-option { padding: 32px 24px; }
  .payment-gateway-icon { font-size: 48px; }
  .payment-gateway-name { font-size: 20px; }
}

.billing-notice-overlay {
  position: fixed; inset: 0; z-index: 2147483647;
  display: none;
  align-items: center; justify-content: center;
  background: rgba(5, 10, 20, 0.72); backdrop-filter: blur(4px);
  padding: 20px;
  /* Anular los valores por defecto de <dialog> */
  width: 100%; height: 100%;
  max-width: none; max-height: none;
  border: 0; margin: 0;
  overflow: auto;
}
.billing-notice-overlay[open] { display: flex; }
.billing-notice-overlay::backdrop { background: transparent; }
.billing-notice-card {
  background: linear-gradient(135deg, #0f1621 0%, #1a2637 100%);
  color: #e6ecf5;
  max-width: 520px; width: 100%;
  border: 1px solid rgba(104, 160, 255, 0.4);
  border-radius: 20px;
  padding: 40px 32px;
  box-shadow: 0 25px 80px rgba(0, 0, 0, 0.8), inset 0 1px 0 rgba(255, 255, 255, 0.05);
  font-family: var(--font-ui, system-ui, sans-serif);
}
.billing-notice-title {
  margin: 0 0 16px;
  font-size: 22px; font-weight: 700;
  background: linear-gradient(120deg, #68a0ff 0%, #5a95ff 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
  letter-spacing: -0.3px;
}
.billing-notice-text {
  margin: 0 0 28px;
  font-size: 15px; line-height: 1.6;
  color: #cbd5e1;
  font-weight: 500;
}
.billing-notice-email {
  margin: 0 0 14px;
  padding: 14px 16px;
  background: rgba(104, 160, 255, 0.15);
  border: 1px solid rgba(104, 160, 255, 0.5);
  border-radius: 12px;
  font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  font-size: 15px; font-weight: 500;
  color: #ffffff;
  text-align: center;
  word-break: break-all;
  user-select: all;
}
label.billing-notice-text { display: block; margin-bottom: 14px; }
.billing-notice-input {
  box-sizing: border-box; width: 100%; margin: 0 0 14px; padding: 14px 16px;
  background: rgba(104, 160, 255, 0.15); color: #fff;
  border: 1px solid rgba(104, 160, 255, 0.5); border-radius: 12px;
  font: inherit; font-size: 16px;
}
.billing-notice-input:focus-visible { outline: 3px solid rgba(104, 160, 255, 0.5); outline-offset: 2px; }
.billing-notice-error { margin: 0 0 14px; font-size: 14px; color: #fca5a5; }
.billing-notice-error:empty { display: none; }
.billing-notice-hint {
  margin: 0 0 24px;
  font-size: 13px; line-height: 1.5;
  color: #94a3b8;
}
.billing-notice-actions {
  display: flex; gap: 12px; justify-content: center; flex-wrap: wrap;
}
.billing-notice-cancel, .billing-notice-go {
  padding: 14px 24px;
  border-radius: 12px;
  font-size: 15px; font-weight: 700;
  font-family: inherit;
  cursor: pointer;
  transition: all 0.2s ease;
  flex: 1; min-width: 140px;
  text-align: center;
  letter-spacing: 0.3px;
}
.billing-notice-cancel {
  background: rgba(148, 163, 184, 0.08);
  color: #cbd5e1;
  border: 1.5px solid rgba(148, 163, 184, 0.4);
}
.billing-notice-cancel:hover {
  background: rgba(148, 163, 184, 0.15);
  color: #e6ecf5;
  border-color: rgba(148, 163, 184, 0.6);
  transform: translateY(-2px);
}
.billing-notice-go {
  background: linear-gradient(120deg, #68a0ff 0%, #4b7bd4 100%);
  color: #ffffff;
  border: 1.5px solid rgba(104, 160, 255, 0.6);
  box-shadow: 0 8px 20px rgba(104, 160, 255, 0.25);
}
.billing-notice-go:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 30px rgba(104, 160, 255, 0.35);
  filter: brightness(1.05);
}
/* Sello "Pago seguro": candado + logotipos oficiales de PayPal y Mercado Pago.
   Los logotipos van sobre una ficha blanca para respetar sus colores oficiales
   (ambas marcas piden fondo claro para la versión a color). */
.pay-seal {
  display: inline-flex; flex-wrap: wrap; align-items: center; justify-content: center;
  gap: 10px 14px; margin: 0 auto; padding: 10px 14px;
  border: 1px solid rgba(52,211,153,.28); border-radius: 14px;
  background: linear-gradient(135deg, rgba(16,185,129,.10), rgba(59,130,246,.06));
}
.pay-seal-lock { display: inline-flex; align-items: center; gap: 8px; text-align: left; }
.pay-seal-lock svg { width: 22px; height: 22px; flex: none; color: #34d399; }
.pay-seal-lock b { display: block; font-size: .86rem; font-weight: 800; letter-spacing: .02em; color: #d1fae5; line-height: 1.15; }
.pay-seal-lock small { display: block; font-size: .72rem; color: #9db2ce; line-height: 1.25; }
.pay-seal-logos { display: inline-flex; align-items: center; gap: 8px; }
.pay-chip {
  display: inline-flex; align-items: center; justify-content: center;
  height: 34px; padding: 0 12px; border-radius: 9px; background: #fff;
  box-shadow: 0 1px 0 rgba(255,255,255,.6) inset, 0 4px 12px -6px rgba(0,0,0,.5);
}
.pay-chip img { display: block; height: 20px; width: auto; }
.pay-chip.is-mp img { height: 22px; }
.pay-seal-wrap { margin-top: 10px; }
.pay-seal-wrap .pay-seal-note, .billing-foot .pay-seal-note { margin: 8px auto 0; max-width: 520px; font-size: .74rem; line-height: 1.4; color: #7d93b1; text-align: center; }
@media (max-width: 520px) {
  .pay-seal { padding: 10px; }
  .pay-chip { height: 30px; padding: 0 10px; }
  .pay-chip img { height: 17px; }
  .pay-chip.is-mp img { height: 19px; }
}
/* Logotipo dentro de la tarjeta del selector de pasarela. */
.payment-gateway-logo {
  display: flex; align-items: center; justify-content: center;
  width: 100%; max-width: 240px; height: 84px; border-radius: 16px; background: #fff;
  box-shadow: 0 10px 30px -12px rgba(0,0,0,.6);
}
.payment-gateway-logo img { display: block; height: 38px; width: auto; }
.payment-gateway-logo.is-mp img { height: 44px; }
.payment-gateway-dialog { padding: 24px 16px; box-sizing: border-box; align-items: flex-start; }
.payment-gateway-dialog:not([open]) { display: none; }
.payment-gateway-container { margin: auto; gap: 28px; }
.payment-gateway-option { padding: 26px 24px; gap: 12px; cursor: default; }
.payment-gateway-option .payment-gateway-button { margin-top: auto; }
.payment-gateway-heading { margin: 0; font-size: 20px; font-weight: 700; color: #e6ecf5; }
.payment-gateway-tag { padding: 4px 12px; border-radius: 999px; background: rgba(52,211,153,.14); color: #6ee7b7; font-size: 12.5px; font-weight: 700; }
.payment-gateway-months { display: grid; gap: 10px; width: 100%; margin-top: auto; }
.payment-gateway-months .payment-gateway-button { margin-top: 0; }
.transfer-data { margin: 0 0 18px; display: grid; gap: 10px; }
.transfer-data div { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 2px 10px; padding: 10px 14px; border: 1px solid rgba(104,160,255,.35); border-radius: 12px; background: rgba(104,160,255,.1); }
.transfer-data dt { grid-column: 1; font-size: 12.5px; color: #94a3b8; }
.transfer-data dd { grid-column: 1; margin: 0; font-size: 16px; font-weight: 700; color: #fff; overflow-wrap: anywhere; }
.transfer-data button { grid-column: 2; grid-row: 1 / span 2; padding: 8px 12px; border: 1px solid rgba(104,160,255,.5); border-radius: 9px; background: transparent; color: #cfe0ff; font: inherit; font-size: 13px; cursor: pointer; }
a.billing-notice-go { text-decoration: none; }
.sr-only-pay { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
.payment-gateway-seal { text-align: center; margin-top: -16px; }

/* Muro de pago obligatorio: sin botón de cerrar ni salida a la cuenta gratuita. */
.billing-dialog.is-locked .billing-close,
.billing-dialog.is-locked .billing-exit-links { display: none; }
.billing-lock {
  margin: 0 0 18px; padding: 14px 16px; border-radius: 14px;
  border: 1px solid rgba(251,191,36,.45); background: rgba(251,191,36,.08);
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px;
}
.billing-lock[hidden] { display: none; }
.billing-lock p { margin: 0; color: var(--bp-ink, #e8eefc); font-size: 14px; line-height: 1.45; flex: 1 1 260px; }
.billing-lock-out {
  background: transparent; color: var(--bp-muted, #9fb0d0); border: 1px solid rgba(159,176,208,.4);
  border-radius: 999px; padding: 8px 14px; font: inherit; font-size: 13px; cursor: pointer;
}
.billing-lock-out:hover { color: var(--bp-ink, #e8eefc); border-color: var(--bp-ink, #e8eefc); }
.billing-lock-out:focus-visible { outline: 3px solid rgba(59,130,246,.45); outline-offset: 2px; }
`;

function node(tag, attrs = {}, text = "") {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  if (text) element.textContent = text;
  return element;
}

function svg(className, inner, viewBox = "0 0 24 24") {
  const element = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  element.setAttribute("viewBox", viewBox);
  element.setAttribute("aria-hidden", "true");
  element.setAttribute("class", className);
  element.innerHTML = inner;
  return element;
}

// Sello "Pago seguro" con los logotipos oficiales (public/assets/pay/).
// Se usa en el diálogo de planes, en el selector de pasarela y en plan-gate.js.
const PAY_LOGOS = {
  paypal: { src: "/assets/pay/paypal.svg", alt: "PayPal", cls: "is-pp" },
  mercado_pago: { src: "/assets/pay/mercadopago.svg", alt: "Mercado Pago", cls: "is-mp" }
};

function payLogo(id, className) {
  const logo = PAY_LOGOS[id];
  const box = node("span", { class: `${className} ${logo.cls}` });
  box.append(node("img", { src: logo.src, alt: logo.alt, width: "120", height: "32", loading: "lazy", decoding: "async" }));
  return box;
}

function lockIcon() {
  return svg("", '<path d="M12 2.5 4.5 5.4v5.9c0 4.6 3.1 8.8 7.5 10.2 4.4-1.4 7.5-5.6 7.5-10.2V5.4L12 2.5Z" fill="currentColor" opacity=".18"/><path d="M12 2.5 4.5 5.4v5.9c0 4.6 3.1 8.8 7.5 10.2 4.4-1.4 7.5-5.6 7.5-10.2V5.4L12 2.5Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><rect x="8.6" y="10.6" width="6.8" height="5.4" rx="1.2" fill="currentColor"/><path d="M10 10.6V9.3a2 2 0 0 1 4 0v1.3" fill="none" stroke="currentColor" stroke-width="1.6"/>');
}

function securePaySeal({ note = true, logos: withLogos = true } = {}) {
  const wrap = node("div", { class: "pay-seal-wrap" });
  const seal = node("div", { class: "pay-seal", role: "group", "aria-label": "Pago seguro con PayPal o Mercado Pago" });
  const lock = node("span", { class: "pay-seal-lock" });
  const text = node("span", {});
  text.append(node("b", {}, "Pago seguro"), node("small", {}, "Conexión cifrada"));
  lock.append(lockIcon(), text);
  const logos = node("span", { class: "pay-seal-logos" });
  logos.append(payLogo("paypal", "pay-chip"), payLogo("mercado_pago", "pay-chip"));
  seal.append(lock);
  if (withLogos) seal.append(logos);
  wrap.append(seal);
  if (note) {
    wrap.append(node("p", { class: "pay-seal-note" },
      "Pagas directamente en PayPal o Mercado Pago. AllAIs nunca ve ni guarda los datos de tu tarjeta."));
  }
  return wrap;
}

function checkIcon() {
  return svg("billing-check", '<circle cx="12" cy="12" r="10" fill="currentColor" opacity=".2"/><path d="m8 12.4 2.6 2.6L16 9.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>');
}

// Dispara un evento a Google Analytics 4 si gtag está cargado.
// Se usa para marcar los puntos de embudo que importan para Google Ads:
// pricing_viewed, subscription_started (con value+currency), subscription_mock,
// subscription_completed (cuando el backend confirma activa), billing_return.
// Los nombres se importan en GA4 como conversiones; subscription_started dispara al
// obtener el init_point; subscription_completed dispara al confirmar el plan activo.
function trackEvent(name, params) {
  if (typeof window.gtag !== "function") return;
  try {
    window.gtag("event", name, params || {});
  } catch (_) {
    // La analítica nunca debe romper el flujo de pago.
  }
}

async function billingRequest(path, options = {}) {
  const token = await window.AllAIsAuth.idToken();
  // Timeout defensivo: sin esto, un fetch que nunca responde deja el botón
  // "Un momento…" congelado para siempre. 20 s es holgado para crear un
  // preapproval en Mercado Pago.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(`/billing${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {})
      }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "No se pudo completar la operación.");
    if (typeof data.transferReady === "boolean") transferReady = data.transferReady;
    return data;
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error("La operación tardó demasiado. Revisa tu conexión e inténtalo de nuevo.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

let dialog = null;
// El servidor avisa si hay cuenta para recibir transferencias; sin ella no se ofrece.
let transferReady = false;
// Estado vigente de la suscripción. Decide si un clic contrata o cambia de plan.
let current = { status: "none", plan: null };
// Guarda el último status enviado a updateCtaButton para evitar disparar
// subscription_completed más de una vez por sesión.
let _lastCtaStatus = null;

// Incluye a quien usa el plan como miembro de un Plan Familiar.
function hasLiveSubscription() {
  return current.status === "active" || current.status === "pending";
}

// Solo la suscripción propia: un miembro de familia no puede cambiar ni cancelar
// el plan del titular, pero sí contratar uno propio.
function ownsSubscription() {
  return current.status === "active" && current.family?.role !== "member";
}

// Empezó a pagar y no terminó: puede volver a intentarlo con cualquier plan y
// pasarela (el servidor cierra el intento anterior).
function hasPendingCheckout() {
  return current.status === "pending" && current.family?.role !== "member";
}

function injectStyles() {
  if (document.getElementById("billingStyles")) return;
  const style = node("style", { id: "billingStyles" });
  style.textContent = STYLES;
  document.head.append(style);
}

// Actualiza el botón de la barra lateral según el estado de suscripción.
// Si el estado pasa a "active" por primera vez en la sesión y venía de una
// transición real (el usuario acaba de contratar), dispara subscription_completed.
function updateCtaButton({ fromReturn = false, isMockSub = false, planId = null } = {}) {
  const btn = document.getElementById("billingOpen");
  if (!btn) return;

  const status = current.status;
  const name = PLAN_NAME[current.plan] || current.plan || "";

  // Emitir subscription_completed solo cuando el status cambia a active y
  // viene de un retorno de MP o de una suscripción mock — nunca al cargar la página.
  const isNewActivation = (fromReturn || isMockSub) && status === "active" && _lastCtaStatus !== "active";
  if (isNewActivation) {
    const chosenPlan = ALL_PLANS.find((p) => p.id === (planId || current.plan));
    const paid = current.order?.amount || (chosenPlan ? chosenPlan.price : 0);
    trackEvent("subscription_completed", {
      plan: current.plan || planId,
      plan_name: chosenPlan ? chosenPlan.name : (current.plan || planId),
      value: isMockSub ? 0 : paid,
      currency: "MXN",
      is_trial: isMockSub || false
    });
  }
  _lastCtaStatus = status;

  if (status === "active") {
    btn.textContent = name ? `Plan ${name} ✓` : "Suscripción activa ✓";
    btn.style.animation = "none";
    btn.style.background = "linear-gradient(120deg, #166534, #15803d, #14532d)";
    btn.style.boxShadow = "0 8px 24px -8px rgba(21,128,61,.7)";
  } else if (status === "pending") {
    btn.textContent = "Completar suscripción →";
    btn.style.animation = "";
    btn.style.background = "";
    btn.style.boxShadow = "";
  } else {
    btn.textContent = "Suscríbete aquí!";
    btn.style.animation = "";
    btn.style.background = "";
    btn.style.boxShadow = "";
  }
}

function planCard(plan) {
  // Mientras haya Precio fundador, el plan destacado es ese; "Recomendado" vuelve al cerrar la promoción.
  const featured = plan.featured && !promoOpen();
  const card = node("article", { class: "billing-card" + (featured ? " is-featured" : ""), "data-plan": plan.id });
  if (featured) card.append(node("p", { class: "billing-ribbon" }, "Recomendado"));

  const top = node("div", { class: "billing-card-top" });
  const heading = node("div", {});
  heading.append(node("h3", {}, plan.name));
  heading.append(node("p", { class: "billing-tagline" }, plan.tagline));
  top.append(heading, svg("billing-icon", ICONS[plan.icon]));

  const price = node("div", { class: "billing-price" });
  price.append(node("strong", {}, `$${plan.price}`), node("span", {}, "MXN / mes"));

  const list = node("ul", { class: "billing-features" });
  plan.features.forEach((feature) => {
    const item = node("li", {});
    item.append(checkIcon(), node("span", {}, feature));
    list.append(item);
  });

  const choose = node("button", { type: "button", class: "billing-choose", "data-choose": plan.id }, `Elegir ${plan.name}`);
  choose.addEventListener("click", () => choosePlan(plan.id, choose));

  card.append(top, price, list, choose);
  return card;
}

function familyCard() {
  const season = familySeasonOn();
  const ribbon = christmasOn() ? "🎄 Regala IA esta Navidad" : season ? "🎁 Regala IA en enero" : "👨‍👩‍👧‍👦 Para toda la familia";
  const card = node("article", { class: "billing-card billing-card--family" + (season ? " is-featured" : ""), "data-plan": FAMILY.id });
  card.append(node("p", { class: "billing-ribbon billing-ribbon--family" }, ribbon));

  const top = node("div", { class: "billing-card-top" });
  const heading = node("div", {});
  heading.append(node("h3", {}, FAMILY.name));
  heading.append(node("p", { class: "billing-tagline" }, `Hasta ${FAMILY.people} personas, cada una con su cuenta.`));
  top.append(heading);

  const price = node("div", { class: "billing-price" });
  price.append(node("strong", {}, `$${FAMILY.price}`), node("span", {}, "MXN / mes"));
  const per = node("p", { class: "billing-per-person" }, `Equivale a $${FAMILY.perPerson} por persona`);

  const list = node("ul", { class: "billing-features" });
  [
    `${FAMILY.people} cuentas: tú y 4 familiares`,
    "150 consultas al mes por persona, 10 al día",
    "Los modelos de Esencial · 5 imágenes al mes por persona",
    "Invitas por correo y quitas cuando quieras"
  ].forEach((feature) => {
    const item = node("li", {});
    item.append(checkIcon(), node("span", {}, feature));
    list.append(item);
  });

  const note = node("p", { class: "billing-launch-deadline" });
  note.innerHTML = "Se cobra desde el primer mes, <b>sin periodo de prueba</b>. Cancelas cuando quieras y no se vuelve a cobrar.";

  const choose = node("button", { type: "button", class: "billing-choose", "data-choose": FAMILY.id }, season ? "Regalar el Plan Familiar" : "Elegir Familiar");
  choose.addEventListener("click", () => choosePlan(FAMILY.id, choose));

  card.append(top, price, per, list, note, choose);
  return card;
}

// Panel del titular del Plan Familiar: lista de miembros, invitar y quitar.
function familyPanel() {
  const panel = node("section", { class: "billing-family", id: "billingFamily", hidden: "" });
  panel.append(node("h3", { class: "billing-family-title", id: "billingFamilyTitle" }, "Tu familia"));
  panel.append(node("p", { class: "billing-family-hint", id: "billingFamilyHint" }, ""));
  panel.append(node("ul", { class: "billing-family-list", id: "billingFamilyList" }));
  const form = node("form", { class: "billing-family-form", id: "billingFamilyForm" });
  const input = node("input", { type: "email", required: "", id: "billingFamilyEmail", placeholder: "correo de Google de tu familiar", autocomplete: "off", "aria-label": "Correo de tu familiar" });
  const add = node("button", { type: "submit", class: "billing-family-add" }, "Invitar");
  form.append(input, add);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage("");
    add.disabled = true;
    try {
      const data = await billingRequest("/family/add", { method: "POST", body: JSON.stringify({ email: input.value }) });
      input.value = "";
      current.family = data.family;
      paintFamily();
      trackEvent("family_member_added", { members: data.family.members.length });
      setMessage(data.inviteSent
        ? `Listo: le enviamos la invitación a ${data.invited}.`
        : `Listo: ${data.invited} ya tiene acceso. Avísale que entre con ese correo.`, true);
    } catch (error) {
      setMessage(error.message);
    } finally {
      add.disabled = false;
    }
  });
  panel.append(form);
  return panel;
}

function paintFamily() {
  const panel = document.getElementById("billingFamily");
  if (!panel) return;
  const fam = current.family;
  const isOwner = (ownsSubscription() || hasPendingCheckout()) && current.plan === FAMILY.id && fam?.role === "owner";
  panel.hidden = !isOwner;
  if (!isOwner) return;
  const used = fam.members.length + 1;
  document.getElementById("billingFamilyTitle").textContent = `Tu familia · ${used} de ${fam.totalPeople || FAMILY.people} personas`;
  document.getElementById("billingFamilyHint").textContent = current.status === "active"
    ? "Cada persona entra a AllAIs con su correo de Google y tiene sus propias consultas."
    : "Puedes invitar desde ya; el acceso se activa cuando Mercado Pago confirme tu pago.";
  const list = document.getElementById("billingFamilyList");
  list.replaceChildren();
  list.append(node("li", { class: "is-owner" }, "Tú (titular)"));
  fam.members.forEach((email) => {
    const item = node("li", {});
    const remove = node("button", { type: "button", class: "billing-family-remove", "aria-label": `Quitar a ${email}` }, "Quitar");
    remove.addEventListener("click", async () => {
      setMessage("");
      remove.disabled = true;
      try {
        const data = await billingRequest("/family/remove", { method: "POST", body: JSON.stringify({ email }) });
        current.family = data.family;
        paintFamily();
        setMessage(`${email} ya no está en tu familia.`, true);
      } catch (error) {
        remove.disabled = false;
        setMessage(error.message);
      }
    });
    item.append(node("span", {}, email), remove);
    list.append(item);
  });
  document.getElementById("billingFamilyForm").hidden = fam.free <= 0;
}

function launchCard() {
  const founder = founderPhase();
  const card = node("article", { class: "billing-card billing-card--launch" + (founder ? " is-featured" : ""), "data-plan": LAUNCH.id });
  const ribbon = node("p", { class: "billing-ribbon billing-ribbon--launch" }, founder ? "🚀 Precio fundador" : "🚀 Lanzamiento");
  card.append(ribbon);

  const top = node("div", { class: "billing-card-top" });
  const heading = node("div", {});
  heading.append(node("h3", {}, LAUNCH.name));
  heading.append(node("p", { class: "billing-tagline" }, founder ? "Para los primeros 100 suscriptores." : "Precio promocional de arranque."));
  top.append(heading);

  const price = node("div", { class: "billing-price" });
  price.append(node("strong", {}, `$${LAUNCH.price}`), node("span", {}, "MXN / mes"));

  const list = node("ul", { class: "billing-features" });
  [
    "300 consultas al mes, 10 al día",
    "Los 4 modelos principales",
    "10 imágenes al mes",
    "Soporte por correo"
  ].forEach((feature) => {
    const item = node("li", {});
    item.append(checkIcon(), node("span", {}, feature));
    list.append(item);
  });

  const deadline = node("p", { class: "billing-launch-deadline" });
  deadline.innerHTML = founder
    ? `<b data-founder-seats>Primeros 100 suscriptores</b> o hasta el 31 de enero de 2027. 3 días gratis: registras tu tarjeta y cancelas antes sin ningún cargo.`
    : `Registras tu tarjeta ahora y <b>no se cobra nada hasta el 1 de diciembre de 2026</b>. Cancela antes sin ningún cargo.`;
  if (founder) {
    // Lugares libres reales (GET /billing/founder, vía promo.js). Sin lugares, el plan se oculta.
    window.AllAIsPromo?.founder?.().then((data) => {
      if (!data) return;
      if (!data.open) {
        founderSoldOut = true;
        if (!(ownsSubscription() && current.plan === LAUNCH.id)) card.hidden = true;
        return;
      }
      const left = data.left === 1 ? `Queda 1 lugar de ${data.seats}` : `Quedan ${data.left} lugares de ${data.seats}`;
      const seats = deadline.querySelector("[data-founder-seats]");
      if (seats) seats.textContent = left;
      founderSeatsText = left;
      const exitSeats = document.querySelector("[data-exit-seats]");
      if (exitSeats) exitSeats.textContent = left;
    });
  }

  const choose = node("button", { type: "button", class: "billing-choose", "data-choose": LAUNCH.id }, `Elegir ${LAUNCH.name}`);
  choose.addEventListener("click", () => choosePlan(LAUNCH.id, choose, { launchFreeTrial: true }));
  const guarantee = node("p", { class: "billing-guarantee" }, "$0 hoy · Cancelas en 3 días sin ningún cargo");

  card.append(top, price, list, deadline, choose, guarantee);
  return card;
}

// Muro de pago obligatorio. Cuando una cuenta gratuita agota su cupo, app.js
// llama a AllAIsBilling.lock(): el diálogo de planes se abre y no se puede
// cerrar. Las únicas salidas son suscribirse (PayPal o Mercado Pago) o salir
// de la cuenta. Si el diálogo se cierra para mostrar el selector de pago o el
// aviso previo a Mercado Pago y la persona cancela, se vuelve a abrir solo.
const paywall = { locked: false, onSignOut: null, timer: null, polls: 0 };

function lockPaywall({ onSignOut } = {}) {
  if (!dialog) return;
  paywall.onSignOut = typeof onSignOut === "function" ? onSignOut : null;
  if (!paywall.locked) {
    paywall.locked = true;
    paywall.polls = 0;
    trackEvent("paywall_locked");
  }
  dialog.classList.add("is-locked");
  const panel = document.getElementById("billingLock");
  if (panel) panel.hidden = false;
  dialog.querySelector(".billing-sheet")?.classList.remove("is-exit");
  ensurePaywallOpen();
  if (!paywall.timer) paywall.timer = window.setInterval(paywallTick, 800);
}

function unlockPaywall() {
  if (!paywall.locked) return;
  paywall.locked = false;
  paywall.onSignOut = null;
  if (paywall.timer) { window.clearInterval(paywall.timer); paywall.timer = null; }
  if (!dialog) return;
  dialog.classList.remove("is-locked");
  const panel = document.getElementById("billingLock");
  if (panel) panel.hidden = true;
  if (dialog.open) dialog.close();
}

function ensurePaywallOpen() {
  if (!paywall.locked || !dialog || dialog.open || checkoutBusy) return;
  // No tapar el selector de pago, el aviso de Mercado Pago ni el inicio de sesión.
  if (document.querySelector("dialog[open]")) return;
  setMessage("");
  dialog.showModal();
  refreshStatus();
}

function paywallTick() {
  if (!paywall.locked) return;
  ensurePaywallOpen();
  // Cada ~30 s revisamos si la suscripción ya quedó activa (p. ej. el webhook
  // llegó después del regreso del checkout). Si sí, recargamos para que el
  // backend entregue el cupo del plan nuevo.
  paywall.polls += 1;
  if (paywall.polls % 38 === 0) {
    refreshStatus().then(() => {
      if (paywall.locked && current.status === "active") window.location.reload();
    }).catch(() => {});
  }
}

function lockPanel() {
  const panel = node("div", { class: "billing-lock", id: "billingLock", role: "note", hidden: "" });
  panel.append(node("p", {}, "Usaste todas tus consultas gratuitas. Para seguir usando AllAIs, elige un plan y paga con tarjeta, en OXXO, por transferencia o con PayPal."));
  const out = node("button", { type: "button", class: "billing-lock-out" }, "Salir de mi cuenta");
  out.addEventListener("click", () => {
    trackEvent("paywall_sign_out");
    const signOut = paywall.onSignOut;
    unlockPaywall();
    if (signOut) signOut();
    else window.AllAIsAuth?.signOut?.().catch(() => {}).finally(() => window.location.reload());
  });
  panel.append(out);
  return panel;
}

// "¿Nada te convence? Entonces…": última oferta antes de cerrar, una vez por visita.
let exitOfferShown = false;
let founderSeatsText = "";

function exitPanel() {
  const panel = node("section", { class: "billing-exit", "aria-labelledby": "billingExitTitle" });
  panel.append(node("h3", { id: "billingExitTitle" }, "¿Nada te convence?"));
  const lead = node("p", { class: "billing-exit-lead" });
  lead.innerHTML = "Entonces no decidas hoy: <b>pruébalo 3 días sin pagar nada</b> y quédate solo si te sirve.";
  const list = node("ul", {});
  [
    "$0 hoy: registras tu tarjeta con Mercado Pago y no se cobra nada.",
    "ChatGPT, Claude, Gemini y DeepSeek lado a lado, 10 consultas al día.",
    "Cancelas dentro de los 3 días desde «Tu cuenta» y no pagas nada.",
    "Si te quedas: $99 MXN al mes en lugar de $199, con ese precio congelado para ti."
  ].forEach((text) => {
    const item = node("li", {});
    item.append(checkIcon(), node("span", {}, text));
    list.append(item);
  });
  const seats = node("p", { class: "billing-guarantee", "data-exit-seats": "" }, founderSeatsText || "Primeros 100 suscriptores");
  const go = node("button", { type: "button", class: "billing-choose" }, "Probar 3 días sin costo");
  go.addEventListener("click", () => {
    trackEvent("pricing_exit_offer_click", { plan: LAUNCH.id });
    choosePlan(LAUNCH.id, go, { launchFreeTrial: true });
  });
  const links = node("div", { class: "billing-exit-links" });
  const back = node("button", { type: "button" }, "Ver los planes otra vez");
  back.addEventListener("click", () => {
    trackEvent("pricing_exit_offer_back");
    dialog.querySelector(".billing-sheet").classList.remove("is-exit");
  });
  const leave = node("button", { type: "button" }, "Seguir con la cuenta gratuita");
  leave.addEventListener("click", () => {
    trackEvent("pricing_exit_offer_dismissed");
    dialog.close();
  });
  links.append(back, leave);
  panel.append(lead, list, go, seats, links);
  return panel;
}

// Cerrar el diálogo: la primera vez en la visita, si la persona no tiene plan y el
// Precio fundador sigue abierto, se muestra la última oferta en lugar de cerrar.
function requestClose() {
  // Muro de pago: con el cupo gratis agotado no se puede cerrar (Esc, fondo ni ×).
  if (paywall.locked) return;
  const sheet = dialog.querySelector(".billing-sheet");
  const offer = !exitOfferShown && promoOpen() && founderPhase() && !hasLiveSubscription() && current.status !== "pending";
  if (offer && !sheet.classList.contains("is-exit")) {
    exitOfferShown = true;
    sheet.classList.add("is-exit");
    sheet.scrollTop = 0;
    setMessage("");
    trackEvent("pricing_exit_offer_shown");
    return;
  }
  dialog.close();
}

function launchStrip() {
  const strip = node("div", { class: "billing-launch", "data-plan": LAUNCH.id, hidden: "" });
  return strip;
}

function buildDialog() {
  dialog = node("dialog", { class: "billing-dialog", id: "billingDialog", "aria-labelledby": "billingTitle" });
  const sheet = node("div", { class: "billing-sheet" });

  const close = node("button", { type: "button", class: "billing-close", "aria-label": "Cerrar" });
  close.append(svg("", '<path d="M6 6l12 12M18 6 6 18"/>'));
  close.addEventListener("click", () => requestClose());

  const eyebrow = node("p", { class: "billing-eyebrow" });
  const brand = node("b", {});
  brand.append(document.createTextNode("All"), node("i", {}, "AI"), document.createTextNode("s"));
  eyebrow.append(brand, document.createTextNode(" · Propuesta de planes"));

  const head = node("header", { class: "billing-head" });
  const title = node("h2", { id: "billingTitle" });
  title.innerHTML = HEAD_NEW.title;
  const sub = node("p", { id: "billingSub", class: "billing-sub" }, HEAD_NEW.sub);
  const status = node("p", { id: "billingStatus", class: "billing-status", role: "status" }, "");
  head.append(title, sub, status);

  const grid = node("div", { class: "billing-grid" });
  // En temporada navideña el Plan Familiar va primero.
  if (christmasOn()) grid.append(familyCard());
  if (promoOpen()) grid.append(launchCard());
  PLANS.forEach((plan) => grid.append(planCard(plan)));
  if (!christmasOn()) grid.append(familyCard());

  const manage = node("div", { class: "billing-manage", id: "billingManage", hidden: "" });
  const cancel = node("button", { type: "button", class: "billing-cancel", id: "billingCancel" }, CANCEL_LABEL);
  cancel.addEventListener("click", () => cancelSubscription(cancel));
  manage.append(cancel);

  const message = node("p", { id: "billingMessage", class: "billing-message", role: "alert" }, "");

  const foot = node("footer", { class: "billing-foot" });
  foot.append(
    node("p", {}, "Cada consulta corresponde a una respuesta de un modelo; la búsqueda web y los archivos tienen límites propios."),
  );
  foot.append(securePaySeal());

  sheet.append(close, eyebrow, head, lockPanel(), exitPanel(), grid, launchStrip(), familyPanel(), manage, message, foot);
  dialog.append(sheet);
  dialog.addEventListener("click", (event) => { if (event.target === dialog) requestClose(); });
  // Esc: misma regla que el botón de cerrar.
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); requestClose(); });
  dialog.addEventListener("close", () => {
    resetCancel();
    sheet.classList.remove("is-exit");
  });
  document.body.append(dialog);
}

function setMessage(text, ok = false) {
  const message = document.getElementById("billingMessage");
  if (!message) return;
  message.textContent = text || "";
  message.classList.toggle("is-ok", Boolean(text) && ok);
}

// La cancelación pide confirmación en dos pasos, sin usar confirm() del navegador.
function resetCancel() {
  const cancel = document.getElementById("billingCancel");
  if (!cancel) return;
  cancel.classList.remove("is-confirming");
  cancel.textContent = CANCEL_LABEL;
  cancel.disabled = false;
}

function paintPlans({ signedIn = true } = {}) {
  const live = signedIn && ownsSubscription();
  const pending = signedIn && hasPendingCheckout();

  // Terminada la promoción, Lanzamiento desaparece. Quien ya lo tenga contratado lo sigue viendo.
  const launchVisible = promoOpen() || (live && current.plan === LAUNCH.id);
  const launchCard = document.querySelector(`[data-plan="${LAUNCH.id}"]`);
  if (launchCard) launchCard.hidden = !launchVisible;

  ALL_PLANS.forEach((plan) => {
    const button = document.querySelector(`[data-choose="${plan.id}"]`);
    const card = document.querySelector(`[data-plan="${plan.id}"]`);
    if (!button || !card) return;
    if (plan.id === LAUNCH.id && !launchVisible) return;

    const isCurrent = live && plan.id === current.plan;
    card.classList.toggle("is-current", isCurrent);
    card.classList.toggle("is-pending", pending && plan.id === current.plan);
    button.classList.toggle("is-current-btn", isCurrent);
    // Con una suscripción vigente, los demás planes siguen pulsables: cambian de plan.
    // Pago único: el plan actual se puede renovar y los demás esperan al fin del periodo.
    const prepaid = live && current.oneTime;
    button.disabled = !signedIn || (prepaid ? !isCurrent : isCurrent);
    button.textContent = isCurrent
      ? (prepaid ? "Agregar más meses" : "Tu plan actual")
      : (pending && plan.id === current.plan)
        ? "Terminar mi pago"
      : (!live && plan.id === FAMILY.id && christmasOn())
        ? "Regalar el Plan Familiar"
        : `${live ? "Cambiar a" : "Elegir"} ${plan.name}`;
  });

  document.getElementById("billingManage").hidden = !((live && !current.oneTime) || pending);
  paintFamily();
  document.getElementById("billingTitle").innerHTML = live ? HEAD_LIVE.title : HEAD_NEW.title;
  document.getElementById("billingSub").textContent = live ? (current.oneTime ? "Tu acceso es de pago único: no se renueva solo." : HEAD_LIVE.sub) : HEAD_NEW.sub;
}

// accessUntil es la medianoche posterior al último día pagado: se muestra ese día.
function lastDay(iso) {
  return new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", day: "numeric", month: "long", year: "numeric" })
    .format(new Date(new Date(iso).getTime() - 60000));
}

function statusLine(data) {
  if (data.family?.role === "member") {
    return `Plan Familiar activo: te lo regaló ${data.family.ownerEmail || "tu familia"}. 🎁`;
  }
  const base = STATUS_TEXT[data.status] || "";
  if (data.plan === FAMILY.id && data.status === "pending") return "Plan Familiar. Tu pago se quedó a medias: pulsa «Terminar mi pago» para completarlo.";
  const name = PLAN_NAME[data.plan];
  if (!name) return base;
  if (data.oneTime && data.status === "active") return `Plan ${name}. Pagado hasta el ${lastDay(data.accessUntil)}.`;
  if (data.oneTime && data.status === "pending" && data.method === "transferencia") return `Plan ${name}. Se activa en cuanto confirmemos tu transferencia. Pulsa «Terminar mi pago» para ver los datos de nuevo.`;
  if (data.oneTime && data.status === "pending") return `Plan ${name}. Tu pago único está pendiente: si ya tienes tu ficha, se activa solo al acreditarse; si no, pulsa «Terminar mi pago».`;
  if (data.status === "active") return `Plan ${name}. Tu suscripción está activa.`;
  if (data.status === "pending") return `Plan ${name}. Tu pago se quedó a medias y no se cobró nada: pulsa «Terminar mi pago» para completarlo.`;
  return base;
}

// opts.fromReturn: true cuando se llama desde handleReturn (el usuario volvió de MP).
async function refreshStatus({ fromReturn = false, orderId = "" } = {}) {
  const statusEl = document.getElementById("billingStatus");
  if (!statusEl) return;
  resetCancel();

  const user = await window.AllAIsAuth.currentUser().catch(() => null);
  if (!user) {
    current = { status: "none", plan: null, family: null };
    statusEl.textContent = "Inicia sesión para elegir un plan.";
    paintPlans({ signedIn: false });
    updateCtaButton();
    return;
  }

  try {
    const data = await billingRequest(fromReturn ? `/status?sync=1${orderId ? `&order=${encodeURIComponent(orderId)}` : ""}` : "/status");
    current = { status: data.status, plan: data.plan || null, family: data.family || null, processing: Boolean(data.processing), oneTime: Boolean(data.oneTime), accessUntil: data.accessUntil || null, order: data.order || null };
    statusEl.textContent = statusLine(data);
    paintPlans();
    updateCtaButton({ fromReturn });
  } catch (error) {
    current = { status: "none", plan: null };
    statusEl.textContent = "";
    paintPlans();
    updateCtaButton();
    setMessage(error.message);
  }
}

// Mientras se crea el pago no hay ningún diálogo abierto. Este aviso ocupa ese
// hueco (puede tardar varios segundos) y evita que el muro se reabra encima.
let checkoutBusy = false;
function showConnecting(gateway) {
  const overlay = node("dialog", { class: "billing-notice-overlay" });
  const card = node("div", { class: "billing-notice-card", role: "status" });
  card.append(
    node("h3", { class: "billing-notice-title" }, gateway === "transferencia" ? "Preparando tus datos de pago…" : `Abriendo ${gateway === "paypal" ? "PayPal" : "Mercado Pago"}…`),
    node("p", { class: "billing-notice-text" }, gateway === "transferencia" ? "Un momento." : "Un momento, te llevamos a la página de pago seguro.")
  );
  overlay.append(card);
  overlay.addEventListener("cancel", (event) => event.preventDefault());
  document.body.append(overlay);
  overlay.showModal();
  return () => { try { overlay.close(); } catch { /* ya cerrado */ } overlay.remove(); };
}

// Antes de Mercado Pago: confirma con qué correo se va a pagar. Mercado Pago
// valida que coincida con el de la suscripción, y muchas personas tienen su cuenta
// de Mercado Pago con otro correo. Devuelve el correo, o null si cancela.
function askPayerEmail(email) {
  return new Promise((resolve) => {
    const overlay = node("dialog", { class: "billing-notice-overlay", "aria-labelledby": "payerEmailTitle" });
    const form = node("form", { class: "billing-notice-card", novalidate: "" });
    const label = node("label", { class: "billing-notice-text", for: "payerEmailInput" },
      "¿Con qué correo entras a Mercado Pago? Si no tienes cuenta, deja el tuyo.");
    const input = node("input", { type: "email", id: "payerEmailInput", class: "billing-notice-input", autocomplete: "email", required: "" });
    input.value = email;
    const hint = node("p", { class: "billing-notice-hint" },
      "Usa ese mismo correo en la página de Mercado Pago. Si es distinto, puede rechazar tu tarjeta.");
    const error = node("p", { class: "billing-notice-error", role: "alert" }, "");
    const actions = node("div", { class: "billing-notice-actions" });
    const cancel = node("button", { type: "button", class: "billing-notice-cancel" }, "Cancelar");
    actions.append(cancel, node("button", { type: "submit", class: "billing-notice-go" }, "Ir al pago"));
    form.append(node("h3", { class: "billing-notice-title", id: "payerEmailTitle" }, "Confirma tu correo de Mercado Pago"),
      label, input, hint, error, actions);
    overlay.append(form);
    document.body.append(overlay);
    overlay.showModal();

    const finish = (value) => {
      if (!value) trackEvent("checkout_notice_cancelled", { gateway: "mercado_pago" });
      try { overlay.close(); } catch { /* ya cerrado */ }
      overlay.remove();
      resolve(value);
    };
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const value = input.value.trim().toLowerCase();
      if (!value || !input.checkValidity()) {
        error.textContent = "Escribe un correo válido.";
        input.focus();
        return;
      }
      // Solo se mide si lo cambió, nunca el correo.
      trackEvent("checkout_payer_email", { changed: value !== String(email).toLowerCase() });
      finish(value);
    });
    cancel.addEventListener("click", () => finish(null));
    overlay.addEventListener("cancel", (event) => { event.preventDefault(); finish(null); });
  });
}

// Diálogo para elegir cómo pagar. Devuelve una promesa con
// { gateway: "pago_unico" | "transferencia" | "mercado_pago" | "paypal", months } o null (canceló).
// El pago único va primero: no pide tarjeta registrada, que es donde se abandonaba.
// Usa <dialog>.showModal() para entrar al top layer del browser, igual que
// billingDialog, evitando que quede tapado detrás de él.
function selectPaymentMethod(plan, { renewing = false } = {}) {
  return new Promise((resolve) => {
    // Limpiar cualquier selector previo que haya quedado en el DOM
    document.querySelectorAll(".payment-gateway-dialog").forEach(el => el.remove());

    const dlg = node("dialog", { class: "payment-gateway-dialog", "aria-labelledby": "payMethodTitle" });
    const container = node("div", { class: "payment-gateway-container" });
    const header = node("div", { class: "payment-gateway-header" });
    header.append(
      node("h2", { class: "payment-gateway-title", id: "payMethodTitle" }, renewing ? "Agrega más meses" : "¿Cómo quieres pagar?"),
      node("p", { class: "payment-gateway-subtitle" }, renewing
        ? `Plan ${plan.name}. Se suman a los días que te quedan.`
        : `Plan ${plan.name}, $${plan.price} MXN al mes.`)
    );

    const grid = node("div", { class: "payment-gateway-grid" });
    const close = (result) => {
      try { dlg.close(); dlg.remove(); } catch { /* ya removido */ }
      // Paso del embudo de pago: qué medio elige la persona o si abandona aquí.
      trackEvent(result ? "checkout_gateway_selected" : "checkout_gateway_cancelled", { gateway: result?.gateway || "none", months: result?.months || 0 });
      resolve(result);
    };
    const option = ({ logo, title, tag, text, buttons }) => {
      const card = node("div", { class: "payment-gateway-option" });
      if (logo) card.append(payLogo(logo, "payment-gateway-logo"));
      card.append(node("h3", { class: "payment-gateway-heading" }, title));
      if (tag) card.append(node("span", { class: "payment-gateway-tag" }, tag));
      card.append(node("p", { class: "payment-gateway-description" }, text));
      const box = node("div", { class: "payment-gateway-months" });
      buttons.forEach(([label, result]) => {
        const button = node("button", { type: "button", class: "payment-gateway-button" }, label);
        button.addEventListener("click", () => close(result));
        box.append(button);
      });
      card.append(box);
      grid.append(card);
    };
    const months = (gateway) => [
      [`1 mes · $${plan.price} MXN`, { gateway, months: 1 }],
      [`3 meses · $${plan.price * 3} MXN`, { gateway, months: 3 }]
    ];
    const trial = plan.id === FAMILY.id ? "Se cobra cada mes desde hoy." : "3 días gratis y después se cobra cada mes.";

    option({
      logo: "mercado_pago", title: "Pago único", tag: "Sin registrar tarjeta",
      text: "OXXO, transferencia, débito o crédito con Mercado Pago. No se renueva solo. Se activa al confirmarse el pago.",
      buttons: months("pago_unico")
    });
    if (transferReady) {
      option({
        title: "Transferencia directa", tag: "Sin registrar tarjeta",
        text: "Deposita a nuestra CLABE desde tu banco y mándanos el comprobante por WhatsApp. Activamos tu plan al recibirlo.",
        buttons: months("transferencia")
      });
    }
    if (!renewing) {
      option({
        logo: "mercado_pago", title: "Suscripción con tarjeta",
        text: `${trial} Registras tu tarjeta en Mercado Pago y cancelas cuando quieras.`,
        buttons: [["Suscribirme con tarjeta", { gateway: "mercado_pago" }]]
      });
      // El Plan Familiar no existe en PayPal.
      if (plan.id !== FAMILY.id) {
        option({
          logo: "paypal", title: "Suscripción con PayPal",
          text: `${trial} Pagas con tu cuenta de PayPal y cancelas cuando quieras.`,
          buttons: [["Suscribirme con PayPal", { gateway: "paypal" }]]
        });
      }
    }

    const footer = node("div", { class: "payment-gateway-footer" });
    const cancelBtn = node("button", { type: "button", class: "payment-gateway-cancel" }, "Cancelar");
    footer.append(cancelBtn);
    const seal = node("div", { class: "payment-gateway-seal" });
    seal.append(securePaySeal({ logos: false, note: false }));
    container.append(header, grid, seal, footer);
    dlg.append(container);
    document.body.append(dlg);

    cancelBtn.addEventListener("click", () => close(null));
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(null); });

    // Mostrar en el top layer — entra DESPUÉS de que billingDialog fue cerrado
    dlg.showModal();
  });
}

// Datos para depositar, con la referencia y el botón de WhatsApp para el comprobante.
function showTransfer(data) {
  return new Promise((resolve) => {
    const { transfer } = data;
    const overlay = node("dialog", { class: "billing-notice-overlay", "aria-labelledby": "transferTitle" });
    const card = node("div", { class: "billing-notice-card" });
    const list = node("dl", { class: "transfer-data" });
    [
      ["CLABE", transfer.clabe, true],
      ["Banco", transfer.bank],
      ["Titular", transfer.holder],
      ["Monto exacto", `$${transfer.amount} MXN`],
      ["Concepto o referencia", transfer.reference, true]
    ].forEach(([label, value, copy]) => {
      const row = node("div", {});
      row.append(node("dt", {}, label), node("dd", {}, value));
      if (copy) {
        const button = node("button", { type: "button", "aria-label": `Copiar ${label}` }, "Copiar");
        button.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(value); button.textContent = "Copiado"; } catch { button.textContent = "Cópialo a mano"; }
        });
        row.append(button);
      }
      list.append(row);
    });
    const actions = node("div", { class: "billing-notice-actions" });
    const done = node("button", { type: "button", class: "billing-notice-cancel" }, "Cerrar");
    const send = node("a", { class: "billing-notice-go", href: transfer.whatsappUrl, target: "_blank", rel: "noopener" }, "Enviar comprobante por WhatsApp");
    send.addEventListener("click", () => trackEvent("transfer_receipt_whatsapp", { months: data.months }));
    actions.append(done, send);
    card.append(
      node("h3", { class: "billing-notice-title", id: "transferTitle" }, "Haz tu transferencia"),
      node("p", { class: "billing-notice-text" }, "Transfiere desde la app de tu banco y mándanos el comprobante. Al recibirlo activamos tu plan y te avisamos por correo."),
      list, actions
    );
    overlay.append(card);
    document.body.append(overlay);
    overlay.showModal();
    const finish = () => { try { overlay.close(); } catch { /* ya cerrado */ } overlay.remove(); resolve(); };
    done.addEventListener("click", finish);
    overlay.addEventListener("cancel", (event) => { event.preventDefault(); finish(); });
  });
}

// Confirmación explícita antes de cambiar de plan: avisa el nuevo monto y que
// se aplicará en el próximo cobro. Sin esto, el cambio era un
// solo clic y el usuario solo se enteraba del nuevo monto por el correo.
// Devuelve una promesa que resuelve true (confirmó) o false (canceló).
function confirmPlanChange(plan) {
  return new Promise((resolve) => {
    const overlay = node("dialog", { class: "billing-notice-overlay" });
    const card = node("div", { class: "billing-notice-card" });
    const title = node("h3", { class: "billing-notice-title" }, "Confirma el cambio de plan");
    const p1 = node("p", { class: "billing-notice-text" },
      `Vas a cambiar al plan ${plan.name}.`);
    const amount = node("div", { class: "billing-notice-email" }, `$${plan.price} MXN al mes`);
    const p2 = node("p", { class: "billing-notice-hint" },
      "El nuevo monto se aplicará en tu próximo cobro. No se cobra nada en este momento.");

    const actions = node("div", { class: "billing-notice-actions" });
    const goBtn = node("button", { type: "button", class: "billing-notice-go" }, "Sí, cambiar de plan");
    const cancelBtn = node("button", { type: "button", class: "billing-notice-cancel" }, "Cancelar");
    actions.append(cancelBtn, goBtn);

    card.append(title, p1, amount, p2, actions);
    overlay.append(card);
    document.body.append(overlay);
    overlay.showModal();

    const close = (result) => {
      try { if (overlay.open) overlay.close(); } catch { /* ya cerrado */ }
      try { overlay.remove(); } catch { /* ya removido */ }
      resolve(result);
    };
    goBtn.addEventListener("click", () => close(true));
    cancelBtn.addEventListener("click", () => close(false));
    overlay.addEventListener("cancel", () => close(false));
  });
}

// Un clic contrata si no hay suscripción, o cambia de plan si ya la hay.
// opts.launchFreeTrial activa el flujo trial-with-card (Tarea #4b): se registra
// la tarjeta hoy pero el primer cobro se difiere al cierre de la promo (1-dic).
async function choosePlan(planId, button, opts = {}) {
  setMessage("");
  // GA4 — `pricing_click` (Tarea #2): intención comercial en el diálogo de
  // planes. Se dispara ANTES del request al backend para capturar también los
  // casos donde el usuario no está autenticado (y por tanto no llegará a
  // `subscription_started`). Es el evento de valor comercial de ALLAIS_05 §2.
  const chosenPlanForTrack = ALL_PLANS.find((p) => p.id === planId);
  trackEvent("pricing_click", {
    plan: planId,
    plan_name: chosenPlanForTrack ? chosenPlanForTrack.name : planId,
    value: chosenPlanForTrack ? chosenPlanForTrack.price : 0,
    currency: "MXN",
    changing: ownsSubscription()
  });
  const user = await window.AllAIsAuth.currentUser().catch(() => null);
  if (!user) {
    dialog.close();
    document.getElementById("accountButton")?.click();
    return { ok: false, reason: "no_auth" };
  }

  // Con pago único no hay suscripción que cambiar: solo se agregan meses al mismo plan.
  const renewing = ownsSubscription() && Boolean(current.oneTime);
  if (renewing && planId !== current.plan) {
    setMessage(`Podrás elegir otro plan cuando termine tu periodo, el ${lastDay(current.accessUntil)}.`);
    return { ok: false, reason: "prepaid" };
  }
  const changing = ownsSubscription() && !renewing;
  // Transparencia de cobros: si el usuario ya tiene plan y está cambiando a
  // otro, confirmamos el nuevo monto ANTES de ejecutar el cambio. Así la
  // plataforma avisa el cobro, no solo el correo de Mercado Pago.
  if (changing) {
    const target = ALL_PLANS.find((p) => p.id === planId);
    if (target) {
      const confirmed = await confirmPlanChange(target);
      if (!confirmed) return { ok: false, reason: "cancelled" };
    }
  }
  const label = button.textContent;
  button.disabled = true;
  button.textContent = changing ? "Cambiando…" : "Un momento…";
  // Restaura el botón a su estado original. Lo llamamos tanto en error como
  // ANTES del overlay de aviso: el bug "Un momento…" congelado ocurría porque
  // el label solo se restauraba en el catch, así que si el preapproval se creaba
  // bien y el usuario cerraba el overlay sin ir al pago, el botón se quedaba
  // atascado para siempre.
  const restore = () => { button.textContent = label; button.disabled = false; };
  let closeConnecting = () => {};
  try {
    // Seleccionar plataforma de pago antes de proseguir (solo para nuevas suscripciones)
    let gateway = "mercado_pago"; // default
    let months = 0;
    if (!changing) {
      restore(); // Restaurar antes de mostrar el diálogo
      // Cerrar el billingDialog antes de mostrar el selector de pago.
      // `dialog` es la variable de módulo (más fiable que getElementById).
      // El setTimeout(0) fuerza un tick de repintado para que el backdrop
      // del billingDialog desaparezca completamente antes de que aparezca
      // el selector (que también usa showModal y entra al top layer).
      if (dialog && dialog.open) {
        dialog.close();
        await new Promise(r => setTimeout(r, 0));
      }
      const choice = await selectPaymentMethod(ALL_PLANS.find((p) => p.id === planId), { renewing });
      if (!choice) return { ok: false, reason: "gateway_cancelled" };
      ({ gateway, months = 0 } = choice);
      button.disabled = true;
      button.textContent = "Un momento…";
    }

    if (months) return await payOneTime({ planId, months, gateway, restore, setClosing: (fn) => { closeConnecting = fn; } });

    // Tarea #4b — trial-with-card: el banner de Lanzamiento pasa
    // launchFreeTrial para que el backend difiera el primer cobro al 1-dic.
    const body = { plan: planId, gateway };
    if (!changing && gateway === "mercado_pago") {
      // El correo se confirma ANTES de crear la suscripción: Mercado Pago rechaza
      // las tarjetas si no coincide con el de la cuenta con la que se paga.
      const payerEmail = await askPayerEmail(user.email);
      if (!payerEmail) { restore(); return { ok: false, reason: "cancelled" }; }
      body.payerEmail = payerEmail;
    }
    if (!changing) {
      checkoutBusy = true;
      closeConnecting = showConnecting(gateway);
    }
    if (opts.launchFreeTrial) body.launchFreeTrial = true;
    const data = await billingRequest(changing ? "/change" : "/subscribe", {
      method: "POST",
      body: JSON.stringify(body)
    });

    if (changing) {
      await refreshStatus();
      setMessage(`Cambiaste al plan ${PLAN_NAME[planId]}.`, true);
      restore();
      return { ok: true, changed: true };
    }
    closeConnecting();
    if (data.mock) {
      // El aviso va después de refrescar: refreshStatus repinta los botones.
      trackEvent("subscription_mock", { plan: planId, trial_type: data.trialType || "standard" });
      await refreshStatus();
      // subscription_completed con is_trial=true para diferenciar prueba de pago real.
      updateCtaButton({ isMockSub: true, planId });
      setMessage("Suscripción de prueba activada (sin cobro).", true);
      restore();
      return { ok: true, mock: true };
    }
    // PayPal: el backend NO devuelve initPoint sino approvalUrl. Redirigimos
    // al checkout de PayPal para que el usuario apruebe la suscripción.
    if (gateway === "paypal") {
      if (!data.approvalUrl) throw new Error("PayPal no devolvió el enlace de aprobación. Inténtalo de nuevo.");
      const chosenPlanPaypal = ALL_PLANS.find((p) => p.id === planId);
      trackEvent("subscription_started", {
        plan: planId,
        plan_name: chosenPlanPaypal ? chosenPlanPaypal.name : planId,
        value: chosenPlanPaypal ? chosenPlanPaypal.price : 0,
        currency: "MXN",
        trial_type: data.trialType || "standard",
        gateway: "paypal"
      });
      restore();
      trackEvent("checkout_redirect", { gateway: "paypal" });
      window.location.href = data.approvalUrl;
      return { ok: true, redirected: true };
    }
    if (!data.initPoint) throw new Error("Mercado Pago no devolvió el enlace de pago.");
    // Conversión principal para Google Ads: value y currency habilitan optimización por ROAS.
    const chosenPlan = ALL_PLANS.find((p) => p.id === planId);
    trackEvent("subscription_started", {
      plan: planId,
      plan_name: chosenPlan ? chosenPlan.name : planId,
      value: chosenPlan ? chosenPlan.price : 0,
      currency: "MXN",
      trial_type: data.trialType || "standard"
    });
    // El preapproval ya está creado: restauramos el botón para que
    // no se quede congelado si la persona regresa con el botón Atrás.
    restore();
    trackEvent("checkout_redirect", { gateway: "mercado_pago" });
    window.location.href = data.initPoint;
    return { ok: true, redirected: true };
  } catch (error) {
    trackEvent("billing_error", { plan: planId, error_message: String(error?.message || "").slice(0, 100) });
    restore();
    closeConnecting();
    // Al elegir pasarela el diálogo de planes se cerró: hay que reabrirlo o la
    // persona nunca ve por qué falló.
    if (!changing && dialog && !dialog.open) {
      dialog.showModal();
      await refreshStatus();
    }
    setMessage(error.message);
    return { ok: false, error: error.message };
  } finally {
    checkoutBusy = false;
  }
}

// Pago de 1 o 3 meses: Mercado Pago (Checkout Pro) o transferencia directa.
// Los errores los maneja choosePlan.
async function payOneTime({ planId, months, gateway, restore, setClosing }) {
  checkoutBusy = true;
  const transfer = gateway === "transferencia";
  const close = showConnecting(gateway);
  setClosing(close);
  const data = await billingRequest("/one-time", {
    method: "POST",
    body: JSON.stringify({ plan: planId, months, method: transfer ? "transferencia" : "mercado_pago" })
  });
  if (transfer ? !data.transfer : !data.initPoint) throw new Error("No se pudo preparar tu pago. Inténtalo de nuevo.");
  trackEvent("subscription_started", {
    plan: planId, plan_name: PLAN_NAME[planId] || planId, value: data.amount, currency: "MXN",
    trial_type: "none", gateway, months
  });
  restore();
  if (!transfer) {
    trackEvent("checkout_redirect", { gateway });
    window.location.href = data.initPoint;
    return { ok: true, redirected: true };
  }
  close();
  await showTransfer(data);
  checkoutBusy = false;
  if (dialog && !dialog.open) dialog.showModal();
  await refreshStatus();
  return { ok: true, transfer: true };
}

async function cancelSubscription(button) {
  setMessage("");
  if (!button.classList.contains("is-confirming")) {
    button.classList.add("is-confirming");
    button.textContent = "¿Seguro? Pulsa para confirmar";
    return;
  }

  button.disabled = true;
  button.textContent = "Cancelando…";
  try {
    await billingRequest("/cancel", { method: "POST" });
    await refreshStatus();
    setMessage("Tu suscripción quedó cancelada.", true);
  } catch (error) {
    resetCancel();
    setMessage(error.message);
  }
}

// El botón ocupa el lugar del texto de "Plataforma" en la barra lateral.
function mountButton() {
  const panel = document.querySelector(".panel-platform");
  if (!panel || document.getElementById("billingOpen")) return;
  panel.querySelector("#platformPanelLabel")?.remove();
  panel.querySelector("#platformDescription")?.remove();
  const open = node("button", { type: "button", id: "billingOpen", class: "billing-cta" }, "Suscríbete aquí!");
  open.addEventListener("click", () => {
    setMessage("");
    trackEvent("pricing_viewed");
    dialog.showModal();
    refreshStatus();
  });
  panel.append(open);
}

// Al volver de Mercado Pago (back_url), se abre el diálogo para mostrar el estado.
function handleReturn() {
  const params = new URLSearchParams(window.location.search);
  // Mercado Pago vuelve con ?pago=retorno; PayPal con ?subscribe=success|cancelled.
  const paypal = params.get("subscribe");
  const oneTimeOrder = params.get("pago") === "unico" ? params.get("orden") || "" : "";
  if (!["retorno", "unico"].includes(params.get("pago")) && !["success", "cancelled"].includes(paypal)) return;
  trackEvent("billing_return");
  window.history.replaceState(null, "", window.location.pathname);
  dialog.showModal();
  // fromReturn=true para que refreshStatus pueda emitir subscription_completed
  // si el webhook ya confirmó la suscripción antes de que el usuario regresara.
  if (oneTimeOrder) checkOneTimeReturn(oneTimeOrder);
  else checkReturn(paypal === "cancelled");
}

// Regreso de un pago único. Con OXXO o transferencia el dinero llega después: se
// explica que la ficha ya está lista y que el acceso se activa solo.
async function checkOneTimeReturn(orderId) {
  for (let i = 0; i < 4; i += 1) {
    if (i) await new Promise((r) => setTimeout(r, 3000));
    if (!dialog.open) return;
    await refreshStatus({ fromReturn: true, orderId });
    const order = current.order;
    if (!order) break;
    if (order.status === "approved") {
      setMessage(`¡Listo! Tu plan está activo hasta el ${lastDay(current.accessUntil)}.`, true);
      return;
    }
    if (order.status === "review") {
      setMessage("Recibimos tu pago y lo estamos revisando. Te contactaremos por correo.", true);
      return;
    }
    if (order.voucher) {
      setMessage("Tu pago está en camino. Si elegiste OXXO o transferencia, complétalo con los datos que te dio Mercado Pago: tu acceso se activa solo y te avisamos por correo.", true);
      return;
    }
    if (i < 3) setMessage("Confirmando tu pago con Mercado Pago…", true);
  }
  setMessage(current.order ? "No vemos ningún pago todavía y no se cobró nada. Puedes intentarlo de nuevo, también con otro medio de pago." : "");
}

// La pasarela puede tardar unos segundos en confirmar: se consulta varias veces
// antes de decir que el pago quedó a medias.
async function checkReturn(cancelled) {
  const tries = cancelled ? 1 : 4;
  for (let i = 0; i < tries; i += 1) {
    if (i) await new Promise((r) => setTimeout(r, 3000));
    if (!dialog.open) return;
    await refreshStatus({ fromReturn: true });
    if (current.status === "active") {
      setMessage("¡Listo! Tu suscripción ya está activa.", true);
      return;
    }
    if (i < tries - 1) setMessage("Confirmando tu registro con la pasarela de pago…", true);
  }
  if (current.processing) {
    setMessage("PayPal recibió tu aprobación y está activando tu suscripción. Vuelve a abrir la página en unos minutos.", true);
    return;
  }
  setMessage(cancelled || current.status === "pending"
    ? "No se completó el pago y no se cobró nada. Puedes intentarlo de nuevo, también con el otro medio de pago."
    : "");
}

// API pública para que otras partes de la app abran el diálogo de planes sin
// depender de simular un click sobre #billingOpen. El click sintético falla en
// algunos contextos (por ejemplo cuando se dispara desde el handler de otro
// botón) y además deja al diálogo buscando una activación de usuario válida
// para `dialog.showModal()`. Esta API es idéntica a `window.AllAIsAuth`.
function publishPublicApi() {
  window.AllAIsBilling = window.AllAIsBilling || {};
  window.AllAIsBilling.openDialog = () => {
    if (!dialog) return;
    setMessage("");
    trackEvent("pricing_viewed");
    dialog.showModal();
    refreshStatus();
  };
  // API para la pantalla "Elige tu plan" (plan-gate.js, Tarea #4b parte 2):
  // ejecuta el mismo flujo de contratación que el diálogo, pasando el botón de
  // la tarjeta del gate para el estado "Un momento…". Devuelve el resultado
  // ({ ok, mock, redirected, error }) para que el gate decida si cerrarse.
  window.AllAIsBilling.subscribe = (planId, button, opts = {}) => choosePlan(planId, button, opts);
  // Consulta /billing/status y actualiza el estado interno. El gate la usa para
  // saber si el usuario ya tiene plan antes de mostrarse.
  window.AllAIsBilling.refreshStatus = () => refreshStatus();
  // Lectura síncrona del último estado conocido (tras refreshStatus).
  window.AllAIsBilling.hasSubscription = () => hasLiveSubscription();
  // Sello "Pago seguro" para otras pantallas (plan-gate.js).
  window.AllAIsBilling.securePaySeal = (opts) => securePaySeal(opts);
  window.AllAIsBilling.currentStatus = () => ({ status: current.status, plan: current.plan });
  // Muro de pago obligatorio (cupo gratis agotado): ver lockPaywall().
  window.AllAIsBilling.lock = (opts) => lockPaywall(opts);
  window.AllAIsBilling.unlock = () => unlockPaywall();
  window.AllAIsBilling.isLocked = () => paywall.locked;
}

function start() {
  injectStyles();
  buildDialog();
  publishPublicApi();
  mountButton();
  handleReturn();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start);
} else {
  start();
}
