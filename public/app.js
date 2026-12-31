// El acceso por email o código ya no se muestra en el diálogo de entrada: solo Google.
// Quien tenga un código promocional lo puede canjear abriendo /?codigo (vuelve a mostrar la caja).
const EMAIL_ACCESS_ENABLED = new URLSearchParams(window.location.search).has("codigo");

const state = {
  pendingPrompt: false,
  accessCode: "",
  authMode: "",
  email: "",
  quota: null,
  plan: null,
  language: localStorage.getItem("nni_language") || "es",
  providers: [],
  selectedTask: "write",
  selectedProvider: "openai",
  history: [],
  attachments: [],
  pendingAttachmentKind: "file",
  openrouterModels: [],
  openrouterModel: "",
  openrouterShowAll: false,
  openrouterLoaded: false,
  openrouterTierMeta: null,
  openrouterAdmin: false,
  conversations: [],
  currentConversationId: null,
  conversationMessages: [],
  imageMode: false,
  videoMode: false,
  videoModel: "",
  videoModels: []
};

const $ = (selector) => document.querySelector(selector);
const cleanAccessCode = (value) => String(value || "").replace(/[^\x20-\x7E]/g, "").trim();
const isEmailValue = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || "").trim());
const CONSENT_KEY = "allais_privacy_consent";
const isAuthenticated = () => Boolean(state.accessCode || state.authMode === "email");
const API_BASE = "/api";
// Firebase Hosting no transmite respuestas parciales; para el texto en tiempo real se llama directo a la función.
const STREAM_ENDPOINT = "https://api-6wsxvgd6ra-uc.a.run.app/chat";
const STREAM_HOSTS = new Set(["allais.nni.ai", "allais-nni.web.app", "allais-nni.firebaseapp.com"]);

function trackEvent(eventName, params = {}) {
  if (typeof window.gtag !== "function") return;

  window.gtag("event", eventName, {
    app_name: "AllAIs",
    ...params
  });
}

const elements = {
  providerList: $("#providerList"),
  openrouterModelRow: $("#openrouterModelRow"),
  openrouterModel: $("#openrouterModel"),
  openrouterShowAll: $("#openrouterShowAll"),
  historyPanel: $("#historyPanel"),
  historyList: $("#historyList"),
  imageModeToggle: $("#imageModeToggle"),
  imageModeLabel: $("#imageModeLabel"),
  videoModeToggle: $("#videoModeToggle"),
  videoModeLabel: $("#videoModeLabel"),
  taskGrid: $("#taskGrid"),
  taskMoreButton: $("#taskMoreButton"),
  taskMoreMenu: $("#taskMoreMenu"),
  promptForm: $("#promptForm"),
  promptInput: $("#promptInput"),
  attachButton: $("#attachButton"),
  attachmentMenu: $("#attachmentMenu"),
  attachmentInput: $("#attachmentInput"),
  attachmentList: $("#attachmentList"),
  conversation: $("#conversation"),
  webSearchToggle: $("#webSearchToggle"),
  webSearchLabel: $("#webSearchLabel"),
  loginButton: $("#loginButton"),
  loginBox: $("#loginBox"),
  accessCodeInput: $("#accessCodeInput"),
  accessLabel: $("#accessLabel"),
  accessHint: $("#accessHint"),
  consentRow: $("#consentRow"),
  consentCheckbox: $("#consentCheckbox"),
  consentText: $("#consentText"),
  quotaNote: $("#quotaNote"),
  googleButton: $("#googleButton"),
  googleLabel: $("#googleLabel"),
  authDivider: $("#authDivider"),
  authDividerText: $("#authDividerText"),
  limitNote: $("#limitNote"),
  authDialog: $("#authDialog"),
  authClose: $("#authClose"),
  authTitle: $("#authTitle"),
  authSubtitle: $("#authSubtitle"),
  accountButton: $("#accountButton"),
  accountName: $("#accountName"),
  accountStatus: $("#accountStatus"),
  accountAvatar: $("#accountAvatar"),
  topbarAccount: $("#topbarAccount"),
  sessionState: $("#sessionState"),
  accountSubscription: $("#accountSubscription"),
  sendButton: $("#sendButton"),
  sendLabel: $("#sendLabel"),
  composerHint: $("#composerHint"),
  formatChips: $("#formatChips"),
  topbarModel: $("#topbarModel"),
  themeToggle: $("#themeToggle"),
  menuButton: $("#menuButton"),
  sidebarClose: $("#sidebarClose"),
  sidebarScrim: $("#sidebarScrim"),
  newChatButton: $("#newChatButton"),
  topbarNewChat: $("#topbarNewChat"),
  topbarNewChatLabel: $("#topbarNewChatLabel"),
  languageButtons: document.querySelectorAll(".language-button"),
  accessPanelLabel: $("#accessPanelLabel"),
  providersPanelLabel: $("#providersPanelLabel"),
  historyPanelLabel: $("#historyPanelLabel"),
  platformPanelLabel: $("#platformPanelLabel"),
  platformDescription: $("#platformDescription"),
  heroTitle: $("#heroTitle"),
  selectedProviderNote: $("#selectedProviderNote"),
  videoModelSelect: $("#videoModelSelect")
};

const taskConfig = {
  write: {
    mode: "general",
  },
  learn: {
    mode: "education",
  },
  research: {
    mode: "research",
  },
  analyze: {
    mode: "security",
  },
  summarize: {
    mode: "general",
  },
  strategy: {
    mode: "market",
  },
  code: {
    mode: "general",
  },
  other: {
    mode: "general"
  }
};

const secondaryTaskIds = new Set(["summarize", "strategy", "code", "other"]);

const translations = {
  es: {
    newChat: "Nueva consulta",
    history: "Historial",
    historyEmpty: "Aún no tienes consultas guardadas.",
    untitledChat: "Consulta",
    deleteChat: "Borrar conversación",
    imageMode: "Imagen",
    imageTaskLabel: "Imagen",
    imageGenerating: "Generando imagen…",
    imageNeedPrompt: "Describe la imagen que quieres generar.",
    videoMode: "Video",
    videoTaskLabel: "Video",
    videoGenerating: "Generando video… (puede tardar de 2 a 5 min)",
    videoNeedPrompt: "Describe el video que quieres generar.",
    access: "Acceso",
    accessPlaceholder: "tu@email.com",
    accessLabel: "Registra tu email para acceso",
    google: "Continuar con Google",
    googleError: "No se pudo iniciar sesión con Google. Intenta de nuevo o usa tu email.",
    orEmail: "o con tu email",
    limitNote: (n) => `Tienes un límite de ${n} consultas diarias.`,
    unlimitedNote: "Sin límite de consultas.",
    guest: "Invitado",
    guestStatus: "Sin sesión · consultas desactivadas",
    teamAccount: "Invitado con código promocional",
    sessionActive: "Sesión activa",
    signIn: "Iniciar sesión",
    signOut: "Cerrar sesión",
    accountLabel: "Tu cuenta",
    authTitle: "Entra a AllAIs by NNI",
    authSubtitle: "Entra con tu cuenta de Google. No necesitas contraseña.",
    accessHint: "¿Tienes tu código promocional? También puedes entrar con él.",
    consentHtml: 'Acepto el <a href="/privacidad.html" target="_blank" rel="noopener">aviso de privacidad</a>',
    consentNeeded: "Acepta el aviso de privacidad para continuar.",
    sendingLink: "Enviando enlace…",
    emailRejected: "No aceptamos correos temporales o inexistentes. Usa tu correo personal o de trabajo.",
    linkSent: (email) => `Te enviamos un enlace a ${email}. Ábrelo en este dispositivo para entrar.`,
    linkError: "No pudimos enviar el enlace. Revisa el correo e inténtalo de nuevo.",
    linkExpired: "El enlace expiró o ya se usó. Escribe tu email para recibir uno nuevo.",
    confirmEmailPrompt: "Confirma el email con el que solicitaste el enlace:",
    signedInAs: (email) => `Sesión iniciada como ${email}`,
    quotaRemaining: (n) => (n === 1 ? "Te queda 1 consulta hoy" : `Te quedan ${n} consultas hoy`),
    quotaEmptyNote: (time) => `Sin consultas por hoy · se renuevan ${time}`,
    quotaExhausted: (limit, time) => `Alcanzaste tu límite de ${limit} consultas de hoy. Se renovará ${time}.`,
    quotaExhaustedMonthly: (limit, time) => `Alcanzaste tu límite de ${limit} consultas de este periodo. Se renovará ${time}.`,
    quotaUpgradeSubscribe: "Suscríbete y obtén más consultas al mes.",
    quotaFreeNote: "Cuota agotada · elige un plan para seguir",
    quotaExhaustedFree: () => "Cuota agotada: ya usaste tus consultas gratis. Elige un plan para seguir usando AllAIs.",
    quotaUpgradeNext: (planName) => `Actualiza al Plan ${planName} para obtener más consultas al mes.`,
    quotaUpgradeBtn: "Ver planes",
    offerProgress: (used, total) => `Llevas ${used} de tus ${total} consultas gratis.`,
    offerFounder: "Con el Precio fundador generas 10 imágenes al mes, que la cuenta gratis no incluye, y tienes 300 consultas al mes (hasta 10 al día).",
    offerFounderTerms: "3 días de prueba: hoy no se cobra nada. Después, $99 MXN al mes; cancelas cuando quieras.",
    offerBasic: "Con el plan Esencial generas 15 imágenes y 30 s de video al mes, que la cuenta gratis no incluye, y tienes 300 consultas al mes.",
    offerBasicTerms: "3 días de prueba: hoy no se cobra nada. Después, $199 MXN al mes; cancelas cuando quieras.",
    offerTry: "Probar 3 días sin costo",
    offerLater: "Ahora no",
    resetTomorrow: (time) => `mañana a las ${time}`,
    resetToday: (time) => `hoy a las ${time}`,
    showCode: "Mostrar código",
    hideCode: "Ocultar código",
    enter: "Entrar",
    exit: "Salir",
    signedOut: "Sesión no iniciada",
    savedLocally: "Código eliminado al abrir. Inicia sesión para continuar.",
    invalidCode: "Código no válido. Si no tienes código, escribe tu correo o entra con Google.",
    welcome: "Bienvenido. Sesión iniciada.",
    needAccess: "Entra gratis con Google o con tu correo: tu mensaje se envía en cuanto inicies sesión.",
    providers: "Modelos conectables",
    platform: "Plataforma",
    platformDescription: "Un gateway profesional para operar modelos de IA sin exponer claves privadas ni perder control del uso.",
    heroTitle: "¿Qué quieres hacer?",
    heroModeSingleTitle: 'Usa <span class="hero-hl">un solo</span> modelo',
    heroModeSingleDesc: "Pregunta a la IA de tu preferencia y recibe una respuesta directa.",
    heroModeSingleCta: "Trabajar con un modelo",
    heroModeMultiTitle: 'Usa <span class="hero-hl">varios</span> modelos al mismo tiempo',
    heroModeMultiDesc: "Lanza una pregunta a varios modelos y compara para decidir mejor.",
    heroModeMultiCta: "Comparar modelos",
    heroModeMultiBadge: "Recomendado",
    heroMultiComingSoon: "El modo comparación llega muy pronto. Mientras tanto, empieza con un modelo.",
    composerHint: "Enter envía; Shift + Enter agrega una línea.",
    themeToggle: "Cambiar tema claro u oscuro",
    openPanel: "Abrir panel",
    closePanel: "Cerrar panel",
    attach: "Agregar archivos",
    copyPrompt: "Copiar prompt",
    copyResponse: "Copiar respuesta",
    copied: "Copiado",
    thinking: "Generando respuesta",
    retryWith: "Reintentar con:",
    streamCut: "La conexión se interrumpió antes de terminar la respuesta.",
    send: "Enviar",
    processing: "Procesando...",
    webSearch: "Buscar en la web",
    moreTasks: "Más",
    exportWord: "Word",
    exportPdf: "PDF",
    showMore: "Mostrar más",
    showLess: "Mostrar menos",
    returnToComposer: "Ir al cuadro de escritura",
    addFiles: "Agregar archivos",
    addImages: "Agregar imágenes",
    addVideos: "Agregar videos",
    analyzeAttachments: "Analiza los archivos adjuntos.",
    attachmentTooLarge: "El archivo supera 10 MB o el total de 12 MB por consulta.",
    attachmentReadError: "No se pudo leer el archivo. Prueba con otro formato.",
    attachmentTextTooLong: "El texto del archivo supera el límite de 200,000 caracteres. Divide el archivo e inténtalo otra vez.",
    unsupportedAttachment: "Este formato no está habilitado para el modelo seleccionado.",
    notSupported: "No disponible para este modelo",
    removeAttachment: "Quitar archivo",
    sources: "Fuentes consultadas",
    error: "Error de conexion",
    emptyAnswer: "Sin respuesta.",
    providerFallback: "modelo",
    taskPrefix: "Tarea",
    objectivePrefix: "Objetivo del usuario",
    subPayerEmail: "Correo MP",
    subNextPayment: "Próximo cobro",
    subAccessUntil: "Acceso hasta",
    subExpired: "Terminada",
    subFirstCharge: "Primer cobro",
    subManage: "Administrar suscripción",
    subDemo: "Demo",
    subTrial: "En prueba",
    subLaunchTrial: "Prueba de lanzamiento",
    subLaunchTrialNote: "Prueba gratis activa. No se te cobrará nada hasta el 1 de diciembre de 2026. Puedes cancelar antes sin ningún cargo.",
    subActive: "Activo",
    subPending: "Pendiente",
    subPaused: "Pausada",
    subCancelled: "Cancelada",
    subAmount: (amount) => `$${amount} MXN/mes`,
    tasks: {
      write: {
        label: "Escribir",
        description: "Mensajes, emails, cartas, propuestas y textos.",
        placeholder: "",
        options: []
      },
      learn: {
        label: "Aprender",
        description: "Explicaciones claras por nivel de conocimiento.",
        placeholder: "",
        options: ["Explicación simple", "Clase breve", "Guía paso a paso", "Ejemplo cotidiano", "Preguntas de repaso"]
      },
      research: {
        label: "Investigar",
        description: "Preguntas, hipótesis, métodos y revisión inicial.",
        placeholder: "",
        options: ["Pregunta de investigación", "Hipótesis", "Marco conceptual", "Diseño metodológico", "Revisión inicial"]
      },
      analyze: {
        label: "Analizar",
        description: "Lectura crítica, patrones, riesgos y argumentos.",
        placeholder: "",
        options: ["Análisis crítico", "Riesgos", "Escenarios", "Comparación", "Argumentos principales"]
      },
      summarize: {
        label: "Resumir",
        description: "Síntesis ejecutiva, académica o didáctica.",
        placeholder: "",
        options: ["Resumen ejecutivo", "Resumen académico", "Síntesis breve", "Puntos clave", "Conclusiones"]
      },
      strategy: {
        label: "Crear estrategia",
        description: "Decisiones, mercados, comunicación y escenarios.",
        placeholder: "",
        options: ["Estrategia comercial", "Plan de acción", "Comunicación", "Mercado", "Decisión ejecutiva"]
      },
      code: {
        label: "Programar",
        description: "Ayuda técnica, depuración y explicación.",
        placeholder: "",
        options: ["Corregir error", "Explicar código", "Crear función", "Mejorar interfaz", "Arquitectura"]
      },
      other: {
        label: "Otro",
        description: "Describe libremente lo que necesitas resolver.",
        placeholder: "Describe libremente lo que necesitas resolver...",
        options: ["Consulta general", "Exploración", "Idea inicial", "Ayuda puntual"]
      }
    },
    tones: {
      professional: "Profesional",
      academic: "Académico",
      strategic: "Estratégico",
      educational: "Educativo",
      brief: "Breve",
      detailed: "Detallado",
      child: "Para niño de 10 años",
      beginner: "Principiante",
      expert: "Experto"
    },
    toneInstructions: {
      professional: "Usa un tono profesional, claro y directo.",
      academic: "Usa un tono academico, riguroso y conceptualmente preciso.",
      strategic: "Usa un tono estrategico, ejecutivo y orientado a decisiones.",
      educational: "Usa un tono educativo, claro, gradual y facil de comprender.",
      brief: "Responde de forma breve, practica y sin rodeos.",
      detailed: "Responde con detalle, estructura y explicacion suficiente.",
      child: "Explica como si el lector tuviera 10 anos, con ejemplos sencillos.",
      beginner: "Explica para una persona principiante, evitando tecnicismos innecesarios.",
      expert: "Responde para una persona experta, con precision y profundidad."
    },
    modes: {
      market: "Ingeniería de mercados",
      research: "Investigación aplicada",
      education: "Educación y formación",
      security: "Inteligencia estratégica",
      general: "General"
    }
  },
  en: {
    newChat: "New request",
    history: "History",
    historyEmpty: "No saved requests yet.",
    untitledChat: "Request",
    deleteChat: "Delete conversation",
    imageMode: "Image",
    imageTaskLabel: "Image",
    imageGenerating: "Generating image…",
    imageNeedPrompt: "Describe the image you want to generate.",
    videoMode: "Video",
    videoTaskLabel: "Video",
    videoGenerating: "Generating video… (may take 2-5 min)",
    videoNeedPrompt: "Describe the video you want to generate.",
    access: "Access",
    accessPlaceholder: "you@email.com",
    accessLabel: "Register your email to get access",
    google: "Continue with Google",
    googleError: "Couldn't sign in with Google. Try again or use your email.",
    orEmail: "or with your email",
    limitNote: (n) => `You have a limit of ${n} queries per day.`,
    unlimitedNote: "No query limit.",
    guest: "Guest",
    guestStatus: "Not signed in · queries disabled",
    teamAccount: "Guest with promo code",
    sessionActive: "Signed in",
    signIn: "Sign in",
    signOut: "Sign out",
    accountLabel: "Your account",
    authTitle: "Sign in to AllAIs by NNI",
    authSubtitle: "Sign in with your Google account. No password needed.",
    accessHint: "Have a promo code? You can also sign in with it.",
    consentHtml: 'I accept the <a href="/privacidad.html" target="_blank" rel="noopener">privacy notice</a>',
    consentNeeded: "Accept the privacy notice to continue.",
    sendingLink: "Sending link…",
    emailRejected: "Temporary or non-existent email addresses are not accepted. Please use your personal or work email.",
    linkSent: (email) => `We sent a link to ${email}. Open it on this device to sign in.`,
    linkError: "We couldn't send the link. Check the email address and try again.",
    linkExpired: "The link expired or was already used. Enter your email to get a new one.",
    confirmEmailPrompt: "Confirm the email you used to request the link:",
    signedInAs: (email) => `Signed in as ${email}`,
    quotaRemaining: (n) => (n === 1 ? "1 query left today" : `${n} queries left today`),
    quotaEmptyNote: (time) => `No queries left today · renews ${time}`,
    quotaExhausted: (limit, time) => `You reached your limit of ${limit} queries for today. It renews ${time}.`,
    quotaExhaustedMonthly: (limit, time) => `You reached your limit of ${limit} queries for this period. It renews ${time}.`,
    quotaUpgradeSubscribe: "Subscribe to get more queries per month.",
    quotaFreeNote: "Quota used up · choose a plan to continue",
    quotaExhaustedFree: () => "Quota used up: you have used your free queries. Choose a plan to keep using AllAIs.",
    quotaUpgradeNext: (planName) => `Upgrade to the ${planName} Plan to get more queries per month.`,
    quotaUpgradeBtn: "View plans",
    offerProgress: (used, total) => `You have used ${used} of your ${total} free queries.`,
    offerFounder: "With the Founder price you can create 10 images a month, which the free account does not include, and you get 300 queries a month (up to 10 a day).",
    offerFounderTerms: "3-day trial: nothing is charged today. Then $99 MXN a month; cancel anytime.",
    offerBasic: "With the Esencial plan you can create 15 images and 30 s of video a month, which the free account does not include, and you get 300 queries a month.",
    offerBasicTerms: "3-day trial: nothing is charged today. Then $199 MXN a month; cancel anytime.",
    offerTry: "Try 3 days at no cost",
    offerLater: "Not now",
    resetTomorrow: (time) => `tomorrow at ${time}`,
    resetToday: (time) => `today at ${time}`,
    showCode: "Show code",
    hideCode: "Hide code",
    enter: "Enter",
    exit: "Sign out",
    signedOut: "Session not started",
    savedLocally: "Access code cleared on open. Sign in to continue.",
    invalidCode: "Invalid code. If you don't have one, type your email or sign in with Google.",
    welcome: "Welcome. Session started.",
    needAccess: "Sign in free with Google or your email: your message is sent as soon as you sign in.",
    providers: "Connectable models",
    platform: "Platform",
    platformDescription: "A professional gateway to operate AI models without exposing private keys or losing usage control.",
    heroTitle: "What do you want to do?",
    heroModeSingleTitle: 'Use <span class="hero-hl">a single</span> model',
    heroModeSingleDesc: "Ask the AI of your choice and get a direct answer.",
    heroModeSingleCta: "Work with one model",
    heroModeMultiTitle: 'Use <span class="hero-hl">several</span> models at once',
    heroModeMultiDesc: "Send one question to several models and compare to decide better.",
    heroModeMultiCta: "Compare models",
    heroModeMultiBadge: "Recommended",
    heroMultiComingSoon: "The comparison mode is coming very soon. For now, start with one model.",
    composerHint: "Enter sends; Shift + Enter adds a line.",
    themeToggle: "Switch light or dark theme",
    openPanel: "Open panel",
    closePanel: "Close panel",
    attach: "Add files",
    copyPrompt: "Copy prompt",
    copyResponse: "Copy response",
    copied: "Copied",
    thinking: "Generating response",
    retryWith: "Try again with:",
    streamCut: "The connection was interrupted before the answer finished.",
    send: "Send",
    processing: "Processing...",
    webSearch: "Search the web",
    moreTasks: "More",
    exportWord: "Word",
    exportPdf: "PDF",
    showMore: "Show more",
    showLess: "Show less",
    returnToComposer: "Go to message composer",
    addFiles: "Add files",
    addImages: "Add images",
    addVideos: "Add videos",
    analyzeAttachments: "Analyze the attached files.",
    attachmentTooLarge: "The file exceeds 10 MB or the 12 MB total per request.",
    attachmentReadError: "The file could not be read. Try another format.",
    attachmentTextTooLong: "The file text exceeds the 200,000-character limit. Split the file and try again.",
    unsupportedAttachment: "This file type is not enabled for the selected model.",
    notSupported: "Unavailable for this model",
    removeAttachment: "Remove file",
    sources: "Sources consulted",
    error: "Connection error",
    emptyAnswer: "No response.",
    providerFallback: "model",
    taskPrefix: "Task",
    objectivePrefix: "User objective",
    subPayerEmail: "MP email",
    subNextPayment: "Next payment",
    subAccessUntil: "Access until",
    subExpired: "Ended",
    subFirstCharge: "First charge",
    subManage: "Manage subscription",
    subDemo: "Demo",
    subTrial: "Trial",
    subLaunchTrial: "Launch trial",
    subLaunchTrialNote: "Free trial active. You won't be charged anything until December 1, 2026. You can cancel before then at no cost.",
    subActive: "Active",
    subPending: "Pending",
    subPaused: "Paused",
    subCancelled: "Cancelled",
    subAmount: (amount) => `$${amount} MXN/mo`,
    tasks: {
      write: {
        label: "Write",
        description: "Messages, emails, letters, proposals and texts.",
        placeholder: "",
        options: []
      },
      learn: {
        label: "Learn",
        description: "Clear explanations by knowledge level.",
        placeholder: "",
        options: ["Simple explanation", "Short lesson", "Step-by-step guide", "Everyday example", "Review questions"]
      },
      research: {
        label: "Research",
        description: "Questions, hypotheses, methods and initial review.",
        placeholder: "",
        options: ["Research question", "Hypothesis", "Conceptual framework", "Methodological design", "Initial review"]
      },
      analyze: {
        label: "Analyze",
        description: "Critical reading, patterns, risks and arguments.",
        placeholder: "",
        options: ["Critical analysis", "Risks", "Scenarios", "Comparison", "Main arguments"]
      },
      summarize: {
        label: "Summarize",
        description: "Executive, academic or didactic synthesis.",
        placeholder: "",
        options: ["Executive summary", "Academic summary", "Brief synthesis", "Key points", "Conclusions"]
      },
      strategy: {
        label: "Create strategy",
        description: "Decisions, markets, communication and scenarios.",
        placeholder: "",
        options: ["Commercial strategy", "Action plan", "Communication", "Market", "Executive decision"]
      },
      code: {
        label: "Code",
        description: "Technical help, debugging and explanation.",
        placeholder: "",
        options: ["Fix error", "Explain code", "Create function", "Improve interface", "Architecture"]
      },
      other: {
        label: "Other",
        description: "Freely describe what you need to solve.",
        placeholder: "Freely describe what you need to solve...",
        options: ["General request", "Exploration", "Initial idea", "Quick help"]
      }
    },
    tones: {
      professional: "Professional",
      academic: "Academic",
      strategic: "Strategic",
      educational: "Educational",
      brief: "Brief",
      detailed: "Detailed",
      child: "For a 10-year-old child",
      beginner: "Beginner",
      expert: "Expert"
    },
    toneInstructions: {
      professional: "Use a professional, clear and direct tone.",
      academic: "Use an academic, rigorous and conceptually precise tone.",
      strategic: "Use a strategic, executive and decision-oriented tone.",
      educational: "Use an educational, clear and gradual tone.",
      brief: "Respond briefly, practically and directly.",
      detailed: "Respond with detail, structure and sufficient explanation.",
      child: "Explain as if the reader were 10 years old, with simple examples.",
      beginner: "Explain for a beginner, avoiding unnecessary jargon.",
      expert: "Respond for an expert, with precision and depth."
    },
    modes: {
      market: "Market engineering",
      research: "Applied research",
      education: "Education and training",
      security: "Strategic intelligence",
      general: "General"
    }
  },
  fr: {
    newChat: "Nouvelle demande",
    history: "Historique",
    historyEmpty: "Aucune demande enregistrée.",
    untitledChat: "Demande",
    deleteChat: "Supprimer la conversation",
    imageMode: "Image",
    imageTaskLabel: "Image",
    imageGenerating: "Génération de l'image…",
    imageNeedPrompt: "Décrivez l'image à générer.",
    videoMode: "Vidéo",
    videoTaskLabel: "Vidéo",
    videoGenerating: "Génération de la vidéo… (2 à 5 min)",
    videoNeedPrompt: "Décrivez la vidéo à générer.",
    access: "Accès",
    accessPlaceholder: "vous@email.com",
    accessLabel: "Inscrivez votre email pour accéder",
    google: "Continuer avec Google",
    googleError: "Impossible de se connecter avec Google. Réessayez ou utilisez votre email.",
    orEmail: "ou avec votre email",
    limitNote: (n) => `Vous avez une limite de ${n} requêtes par jour.`,
    unlimitedNote: "Aucune limite de requêtes.",
    guest: "Invité",
    guestStatus: "Non connecté · requêtes désactivées",
    teamAccount: "Invité avec code promotionnel",
    sessionActive: "Session active",
    signIn: "Se connecter",
    signOut: "Se déconnecter",
    accountLabel: "Votre compte",
    authTitle: "Accéder à AllAIs by NNI",
    authSubtitle: "Connectez-vous avec votre compte Google. Aucun mot de passe nécessaire.",
    accessHint: "Vous avez un code promotionnel ? Vous pouvez aussi l'utiliser pour entrer.",
    consentHtml: 'J\'accepte l\'<a href="/privacidad.html" target="_blank" rel="noopener">avis de confidentialité</a>',
    consentNeeded: "Acceptez l'avis de confidentialité pour continuer.",
    sendingLink: "Envoi du lien…",
    emailRejected: "Les adresses e-mail temporaires ou inexistantes ne sont pas acceptées. Utilisez votre adresse personnelle ou professionnelle.",
    linkSent: (email) => `Nous avons envoyé un lien à ${email}. Ouvrez-le sur cet appareil pour entrer.`,
    linkError: "Impossible d'envoyer le lien. Vérifiez l'adresse et réessayez.",
    linkExpired: "Le lien a expiré ou a déjà été utilisé. Saisissez votre email pour en recevoir un nouveau.",
    confirmEmailPrompt: "Confirmez l'email utilisé pour demander le lien :",
    signedInAs: (email) => `Connecté en tant que ${email}`,
    quotaRemaining: (n) => (n === 1 ? "Il vous reste 1 requête aujourd'hui" : `Il vous reste ${n} requêtes aujourd'hui`),
    quotaEmptyNote: (time) => `Plus de requêtes aujourd'hui · renouvellement ${time}`,
    quotaExhausted: (limit, time) => `Vous avez atteint votre limite de ${limit} requêtes pour aujourd'hui. Elle sera renouvelée ${time}.`,
    quotaExhaustedMonthly: (limit, time) => `Vous avez atteint votre limite de ${limit} requêtes pour cette période. Elle sera renouvelée ${time}.`,
    quotaUpgradeSubscribe: "Abonnez-vous pour plus de requêtes par mois.",
    quotaFreeNote: "Quota épuisé · choisissez un forfait pour continuer",
    quotaExhaustedFree: () => "Quota épuisé : vous avez utilisé vos requêtes gratuites. Choisissez un forfait pour continuer à utiliser AllAIs.",
    quotaUpgradeNext: (planName) => `Passez au Plan ${planName} pour plus de requêtes par mois.`,
    quotaUpgradeBtn: "Voir les plans",
    offerProgress: (used, total) => `Vous avez utilisé ${used} de vos ${total} requêtes gratuites.`,
    offerFounder: "Avec le Prix fondateur, vous créez 10 images par mois, non incluses dans le compte gratuit, et vous avez 300 requêtes par mois (jusqu'à 10 par jour).",
    offerFounderTerms: "3 jours d'essai : rien n'est prélevé aujourd'hui. Ensuite, 99 MXN par mois ; annulez quand vous voulez.",
    offerBasic: "Avec le plan Esencial, vous créez 15 images et 30 s de vidéo par mois, non incluses dans le compte gratuit, et vous avez 300 requêtes par mois.",
    offerBasicTerms: "3 jours d'essai : rien n'est prélevé aujourd'hui. Ensuite, 199 MXN par mois ; annulez quand vous voulez.",
    offerTry: "Essayer 3 jours sans frais",
    offerLater: "Pas maintenant",
    resetTomorrow: (time) => `demain à ${time}`,
    resetToday: (time) => `aujourd'hui à ${time}`,
    showCode: "Afficher le code",
    hideCode: "Masquer le code",
    enter: "Entrer",
    exit: "Sortir",
    signedOut: "Session non démarrée",
    savedLocally: "Code d'accès effacé à l'ouverture. Connectez-vous pour continuer.",
    invalidCode: "Code invalide. Si vous n'en avez pas, saisissez votre email ou connectez-vous avec Google.",
    welcome: "Bienvenue. Session démarrée.",
    needAccess: "Connectez-vous gratuitement avec Google ou votre email : votre message part dès la connexion.",
    providers: "Modèles connectables",
    platform: "Plateforme",
    platformDescription: "Une passerelle professionnelle pour utiliser des modèles d'IA sans exposer les clés privées ni perdre le contrôle de l'usage.",
    heroTitle: "Que voulez-vous faire ?",
    heroModeSingleTitle: 'Utilisez <span class="hero-hl">un seul</span> modèle',
    heroModeSingleDesc: "Posez votre question à l'IA de votre choix et obtenez une réponse directe.",
    heroModeSingleCta: "Travailler avec un modèle",
    heroModeMultiTitle: 'Utilisez <span class="hero-hl">plusieurs</span> modèles à la fois',
    heroModeMultiDesc: "Envoyez une question à plusieurs modèles et comparez pour mieux décider.",
    heroModeMultiCta: "Comparer les modèles",
    heroModeMultiBadge: "Recommandé",
    heroMultiComingSoon: "Le mode comparaison arrive très bientôt. En attendant, commencez avec un modèle.",
    composerHint: "Entrée envoie ; Maj + Entrée ajoute une ligne.",
    themeToggle: "Basculer le thème clair ou sombre",
    openPanel: "Ouvrir le panneau",
    closePanel: "Fermer le panneau",
    attach: "Ajouter des fichiers",
    copyPrompt: "Copier le prompt",
    copyResponse: "Copier la réponse",
    copied: "Copié",
    thinking: "Génération de la réponse",
    retryWith: "Réessayer avec :",
    streamCut: "La connexion a été interrompue avant la fin de la réponse.",
    send: "Envoyer",
    processing: "Traitement...",
    webSearch: "Rechercher sur le web",
    moreTasks: "Plus",
    exportWord: "Word",
    exportPdf: "PDF",
    showMore: "Afficher plus",
    showLess: "Afficher moins",
    returnToComposer: "Aller à la zone de saisie",
    addFiles: "Ajouter des fichiers",
    addImages: "Ajouter des images",
    addVideos: "Ajouter des vidéos",
    analyzeAttachments: "Analyse les fichiers joints.",
    attachmentTooLarge: "Le fichier dépasse 10 Mo ou le total de 12 Mo par requête.",
    attachmentReadError: "Impossible de lire le fichier. Essayez un autre format.",
    attachmentTextTooLong: "Le texte dépasse la limite de 200 000 caractères. Divisez le fichier et réessayez.",
    unsupportedAttachment: "Ce type de fichier n'est pas activé pour le modèle sélectionné.",
    notSupported: "Indisponible pour ce modèle",
    removeAttachment: "Supprimer le fichier",
    sources: "Sources consultées",
    error: "Erreur de connexion",
    emptyAnswer: "Aucune réponse.",
    providerFallback: "modèle",
    taskPrefix: "Tâche",
    objectivePrefix: "Objectif de l'utilisateur",
    subPayerEmail: "Email MP",
    subNextPayment: "Prochain paiement",
    subAccessUntil: "Accès jusqu’au",
    subExpired: "Terminé",
    subFirstCharge: "Premier paiement",
    subManage: "Gérer l'abonnement",
    subDemo: "Démo",
    subTrial: "Essai",
    subLaunchTrial: "Essai de lancement",
    subLaunchTrialNote: "Essai gratuit actif. Vous ne serez débité de rien jusqu'au 1er décembre 2026. Vous pouvez annuler avant sans aucuns frais.",
    subActive: "Actif",
    subPending: "En attente",
    subPaused: "Suspendu",
    subCancelled: "Annulé",
    subAmount: (amount) => `${amount} MXN/mois`,
    tasks: {
      write: {
        label: "Écrire",
        description: "Messages, emails, lettres, propositions et textes.",
        placeholder: "",
        options: []
      },
      learn: {
        label: "Apprendre",
        description: "Explications claires selon le niveau de connaissance.",
        placeholder: "",
        options: ["Explication simple", "Courte leçon", "Guide étape par étape", "Exemple quotidien", "Questions de révision"]
      },
      research: {
        label: "Rechercher",
        description: "Questions, hypothèses, méthodes et première revue.",
        placeholder: "",
        options: ["Question de recherche", "Hypothèse", "Cadre conceptuel", "Design méthodologique", "Revue initiale"]
      },
      analyze: {
        label: "Analyser",
        description: "Lecture critique, tendances, risques et arguments.",
        placeholder: "",
        options: ["Analyse critique", "Risques", "Scénarios", "Comparaison", "Arguments principaux"]
      },
      summarize: {
        label: "Résumer",
        description: "Synthèse exécutive, académique ou pédagogique.",
        placeholder: "",
        options: ["Résumé exécutif", "Résumé académique", "Synthèse brève", "Points clés", "Conclusions"]
      },
      strategy: {
        label: "Créer une stratégie",
        description: "Décisions, marchés, communication et scénarios.",
        placeholder: "",
        options: ["Stratégie commerciale", "Plan d'action", "Communication", "Marché", "Décision exécutive"]
      },
      code: {
        label: "Code",
        description: "Aide technique, débogage et explication.",
        placeholder: "",
        options: ["Corriger une erreur", "Expliquer du code", "Créer une fonction", "Améliorer l'interface", "Architecture"]
      },
      other: {
        label: "Autre",
        description: "Décrivez librement ce que vous devez résoudre.",
        placeholder: "Décrivez librement ce que vous devez résoudre...",
        options: ["Demande générale", "Exploration", "Idée initiale", "Aide rapide"]
      }
    },
    tones: {
      professional: "Professionnel",
      academic: "Académique",
      strategic: "Stratégique",
      educational: "Pédagogique",
      brief: "Bref",
      detailed: "Détaillé",
      child: "Pour un enfant de 10 ans",
      beginner: "Débutant",
      expert: "Expert"
    },
    toneInstructions: {
      professional: "Utilise un ton professionnel, clair et direct.",
      academic: "Utilise un ton académique, rigoureux et conceptuellement précis.",
      strategic: "Utilise un ton stratégique, exécutif et orienté décision.",
      educational: "Utilise un ton pédagogique, clair et progressif.",
      brief: "Réponds brièvement, de façon pratique et directe.",
      detailed: "Réponds avec détail, structure et explication suffisante.",
      child: "Explique comme si le lecteur avait 10 ans, avec des exemples simples.",
      beginner: "Explique pour une personne débutante, sans jargon inutile.",
      expert: "Réponds pour une personne experte, avec précision et profondeur."
    },
    modes: {
      market: "Ingénierie des marchés",
      research: "Recherche appliquée",
      education: "Éducation et formation",
      security: "Intelligence stratégique",
      general: "Général"
    }
  }
};

const providerTranslations = {
  es: {
    openai: {
      name: "ChatGPT / OpenAI",
      description: "Uso general, redacción, análisis, síntesis, código y asistentes robustos."
    },
    claude: {
      name: "Claude",
      description: "Lectura larga, razonamiento editorial, análisis fino y escritura sobria."
    },
    gemini: {
      name: "Gemini",
      description: "Modelo de Google para razonamiento general, síntesis y tareas multimodales."
    },
    deepseek: {
      name: "DeepSeek",
      description: "Modelo eficiente para programación, razonamiento técnico y análisis estructurado."
    }
  },
  en: {
    openai: {
      name: "ChatGPT / OpenAI",
      description: "General use, writing, analysis, synthesis, coding and reliable assistants."
    },
    claude: {
      name: "Claude",
      description: "Long reading, editorial reasoning, fine-grained analysis and sober writing."
    },
    gemini: {
      name: "Gemini",
      description: "Google model for general reasoning, synthesis and multimodal tasks."
    },
    deepseek: {
      name: "DeepSeek",
      description: "Efficient model for programming, technical reasoning and structured analysis."
    }
  },
  fr: {
    openai: {
      name: "ChatGPT / OpenAI",
      description: "Usage général, rédaction, analyse, synthèse, code et assistants fiables."
    },
    claude: {
      name: "Claude",
      description: "Lecture longue, raisonnement éditorial, analyse fine et écriture sobre."
    },
    gemini: {
      name: "Gemini",
      description: "Modèle de Google pour le raisonnement général, la synthèse et les tâches multimodales."
    },
    deepseek: {
      name: "DeepSeek",
      description: "Modèle efficace pour la programmation, le raisonnement technique et l'analyse structurée."
    }
  }
};

const systemPrompts = {
  market:
    "Actua como estratega senior de ingenieria de mercados para NNI. Responde con claridad ejecutiva, criterio comercial y foco en conversion, reputacion y viabilidad operativa.",
  research:
    "Actua como investigador senior. Responde con rigor metodologico, cautela conceptual y estructura analitica.",
  education:
    "Actua como disenador instruccional experto. Convierte la respuesta en material claro, ensenable y adaptable a clase.",
  security:
    "Actua como analista de inteligencia estrategica. Prioriza riesgos, patrones, escenarios, evidencia y limites de inferencia.",
  general:
    "Actua como asistente profesional de NNI. Responde de forma sobria, precisa y util."
};

function updateTaskUI(taskId) {
  const copy = translations[state.language];
  const task = copy.tasks[taskId] || copy.tasks.other;
  state.selectedTask = taskId;

  document.querySelectorAll(".task-card[data-task]").forEach((button) => {
    button.classList.toggle("active", button.dataset.task === taskId);
    const taskCopy = copy.tasks[button.dataset.task];
    if (taskCopy) {
      button.querySelector("strong").textContent = taskCopy.label;
    }
  });

  document.querySelectorAll(".task-more-option[data-task]").forEach((button) => {
    const taskCopy = copy.tasks[button.dataset.task];
    button.classList.toggle("active", button.dataset.task === taskId);
    if (taskCopy) {
      button.textContent = taskCopy.label;
    }
  });

  if (elements.taskMoreButton) {
    const activeMoreTask = secondaryTaskIds.has(taskId);
    elements.taskMoreButton.classList.toggle("active", activeMoreTask);
    elements.taskMoreButton.querySelector("strong").textContent = activeMoreTask ? task.label : copy.moreTasks;
  }

  closeTaskMoreMenu();
  renderFormatChips(task);
  elements.promptInput.placeholder = task.placeholder;
  resizePromptInput();
}

function renderFormatChips(task) {
  if (!elements.formatChips) return;
  elements.formatChips.replaceChildren();
  elements.formatChips.hidden = !(task.options || []).length;
  for (const option of task.options || []) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "format-chip";
    chip.textContent = option;
    chip.addEventListener("click", () => {
      const allOptions = Object.values(translations[state.language].tasks).flatMap((item) => item.options || []);
      let current = elements.promptInput.value;
      const prefix = allOptions.find((item) => current.startsWith(`${item}: `));
      if (prefix) current = current.slice(prefix.length + 2);
      elements.promptInput.value = `${option}: ${current}`;
      elements.promptInput.focus();
      elements.promptInput.setSelectionRange(elements.promptInput.value.length, elements.promptInput.value.length);
      resizePromptInput();
      trackEvent("format_chip_selected", { task: state.selectedTask, format: option });
    });
    elements.formatChips.append(chip);
  }
}

function closeTaskMoreMenu() {
  if (!elements.taskMoreMenu || !elements.taskMoreButton) return;
  elements.taskMoreMenu.hidden = true;
  elements.taskMoreButton.setAttribute("aria-expanded", "false");
}

function toggleTaskMoreMenu() {
  if (!elements.taskMoreMenu || !elements.taskMoreButton) return;
  const open = elements.taskMoreMenu.hidden;
  elements.taskMoreMenu.hidden = !open;
  elements.taskMoreButton.setAttribute("aria-expanded", String(open));
}

function setSessionState(ok, message) {
  elements.sessionState.textContent = message;
  elements.sessionState.className = ok === null ? "session-state" : ok ? "session-state success" : "session-state error";
}

function clearAccessError() {
  elements.loginBox.classList.remove("invalid-code");
  elements.accessCodeInput.removeAttribute("aria-invalid");
}

function showAccessError(message) {
  setSessionState(false, message);
  elements.loginBox.classList.remove("invalid-code");
  void elements.loginBox.offsetWidth;
  elements.loginBox.classList.add("invalid-code");
  elements.accessCodeInput.setAttribute("aria-invalid", "true");
  elements.accessCodeInput.focus({ preventScroll: false });
}

// Toast efímero para avisos breves (p. ej. "modo comparación muy pronto" del
// hero split). Autocontenido: crea su nodo, se desvanece y se elimina solo.
let _heroToastTimer = null;
function showHeroToast(message) {
  let toast = document.getElementById("heroToast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "heroToast";
    toast.className = "hero-toast";
    toast.setAttribute("role", "status");
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  requestAnimationFrame(() => toast.classList.add("is-visible"));
  window.clearTimeout(_heroToastTimer);
  _heroToastTimer = window.setTimeout(() => {
    toast.classList.remove("is-visible");
  }, 3600);
}

function setLanguage(language) {
  const previousLanguage = state.language;
  state.language = translations[language] ? language : "es";
  localStorage.setItem("nni_language", state.language);
  if (previousLanguage !== state.language) {
    trackEvent("language_changed", {
      language: state.language
    });
  }

  const copy = translations[state.language];
  document.documentElement.lang = state.language;
  if (elements.newChatButton) elements.newChatButton.innerHTML = `
    <span class="new-chat-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" role="img">
        <path d="M5 19h11.5" />
        <path d="M5 19V7.5A2.5 2.5 0 0 1 7.5 5H14" />
        <path d="M9.2 14.8 18.4 5.6a1.7 1.7 0 0 1 2.4 2.4l-9.2 9.2-3.1.7.7-3.1Z" />
      </svg>
    </span>
    ${copy.newChat}
  `;
  if (elements.topbarNewChatLabel) elements.topbarNewChatLabel.textContent = copy.newChat;
  if (elements.providersPanelLabel) elements.providersPanelLabel.textContent = copy.providers;
  if (elements.historyPanelLabel) elements.historyPanelLabel.textContent = copy.history;
  if (elements.imageModeLabel) elements.imageModeLabel.textContent = copy.imageMode;
  if (elements.videoModeLabel) elements.videoModeLabel.textContent = copy.videoMode;
  renderHistoryList();
  if (elements.platformPanelLabel) elements.platformPanelLabel.textContent = copy.platform;
  if (elements.platformDescription) elements.platformDescription.textContent = copy.platformDescription;
  if (elements.heroTitle) elements.heroTitle.textContent = copy.heroTitle;
  // Hero split (Tarea #5): dos formas de trabajar. Los textos se setean por
  // id porque viven dentro de los botones del hero.
  const setText = (id, value) => { const n = document.getElementById(id); if (n) n.textContent = value; };
  const setHTML = (id, value) => { const n = document.getElementById(id); if (n) n.innerHTML = value; };
  setHTML("heroModeSingleTitle", copy.heroModeSingleTitle);
  setHTML("heroModeMultiTitle", copy.heroModeMultiTitle);
  setText("heroModeMultiBadge", copy.heroModeMultiBadge);
  if (elements.composerHint) elements.composerHint.textContent = copy.composerHint;
  if (elements.webSearchLabel) elements.webSearchLabel.textContent = copy.webSearch;
  if (elements.accessCodeInput) elements.accessCodeInput.placeholder = copy.accessPlaceholder;
  if (elements.sendButton && !elements.sendButton.disabled && elements.sendLabel) elements.sendLabel.textContent = copy.send;
  if (elements.themeToggle) elements.themeToggle.setAttribute("aria-label", copy.themeToggle);
  if (elements.themeToggle) elements.themeToggle.setAttribute("title", copy.themeToggle);
  if (elements.menuButton) elements.menuButton.setAttribute("aria-label", copy.openPanel);
  if (elements.sidebarClose) elements.sidebarClose.setAttribute("aria-label", copy.closePanel);
  if (elements.attachButton) elements.attachButton.setAttribute("aria-label", copy.attach);
  if (elements.attachButton) elements.attachButton.setAttribute("title", copy.attach);
  if (elements.accessLabel) elements.accessLabel.textContent = copy.accessLabel;
  if (elements.accessHint) elements.accessHint.textContent = copy.accessHint;
  if (elements.googleLabel) elements.googleLabel.textContent = copy.google;
  if (elements.authDividerText) elements.authDividerText.textContent = copy.orEmail;
  if (elements.limitNote) elements.limitNote.textContent = limitNoteText(copy);
  if (elements.consentText) elements.consentText.innerHTML = copy.consentHtml;
  if (elements.loginButton) elements.loginButton.textContent = isAuthenticated() ? copy.exit : copy.enter;
  renderQuota();
  renderAccount();

  updateTaskUI(state.selectedTask);
  renderProviders();

  (elements.languageButtons || []).forEach((button) => {
    const active = button.dataset.lang === state.language;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  syncAttachmentMenu();
  renderAttachmentList();

  if (!isAuthenticated() && elements.sessionState && !elements.sessionState.classList.contains("error")) {
    setSessionState(false, copy.signedOut);
  } else if (state.authMode === "email") {
    setSessionState(true, copy.signedInAs(state.email));
  }
  if (window.AllAIsTour?.updateLang) window.AllAIsTour.updateLang();
}

function logout() {
  const copy = translations[state.language];
  if (state.authMode === "email" && window.AllAIsAuth) {
    window.AllAIsAuth.signOut().catch(() => {});
  }
  state.accessCode = "";
  state.authMode = "";
  state.email = "";
  state.quota = null;
  resetOpenRouterCatalog();
  state.conversations = [];
  state.currentConversationId = null;
  state.conversationMessages = [];
  clearAccessError();
  if (elements.historyPanel) elements.historyPanel.hidden = true;
  renderHistoryList();
  elements.loginBox.classList.remove("authenticated");
  elements.accessCodeInput.value = "";
  elements.loginButton.textContent = copy.enter;
  syncConsentVisibility();
  renderQuota();
  renderAccount();
  setSessionState(null, copy.signedOut);
}

function openAuthDialog() {
  const dialog = elements.authDialog;
  if (!dialog || dialog.open) return;
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
  document.body.classList.add("auth-open");
  // GA4 — `access_code_view`: el campo del código es ahora un input dentro del
  // diálogo, no un elemento del landing. El evento se dispara cuando el diálogo
  // abre y el usuario ve el campo. Lo marcamos una sola vez por sesión para no
  // inflarlo con reaperturas del mismo visitante.
  if (!sessionStorage.getItem("allais_access_code_viewed")) {
    sessionStorage.setItem("allais_access_code_viewed", "1");
    trackEvent("access_code_view", { language: state.language });
  }
  window.setTimeout(() => {
    if (!isAuthenticated()) (EMAIL_ACCESS_ENABLED ? elements.accessCodeInput : elements.googleButton).focus({ preventScroll: true });
    else elements.loginButton.focus({ preventScroll: true });
  }, 60);
  // Cargar info de suscripción al abrir el diálogo (solo para usuarios con sesión Firebase)
  if (state.authMode === "email") loadSubscriptionInfo();
}

function closeAuthDialog() {
  const dialog = elements.authDialog;
  if (!dialog || !dialog.open) return;
  if (typeof dialog.close === "function") dialog.close();
  else dialog.removeAttribute("open");
  document.body.classList.remove("auth-open");
}

function renderAccount() {
  const copy = translations[state.language];
  const signed = isAuthenticated();
  const name = state.authMode === "email" ? state.email : state.authMode === "code" ? copy.teamAccount : copy.guest;
  elements.accountName.textContent = name;
  elements.accountStatus.textContent = signed ? copy.sessionActive : copy.guestStatus;
  elements.accountStatus.classList.toggle("is-active", signed);
  elements.accountButton.textContent = signed ? copy.signOut : copy.signIn;
  elements.accountAvatar.textContent = signed ? (state.email || "N").charAt(0).toUpperCase() : "";
  elements.limitNote.textContent = limitNoteText(copy);
  elements.accountAvatar.classList.toggle("is-guest", !signed);
  elements.googleButton.hidden = signed;
  elements.authDivider.hidden = signed || !EMAIL_ACCESS_ENABLED;
  document.getElementById("googleConsent").hidden = signed;
  elements.topbarAccount.classList.toggle("is-signed", signed);
  elements.topbarAccount.setAttribute("aria-label", signed ? `${copy.accountLabel}: ${name}` : copy.signIn);
  elements.topbarAccount.querySelector(".topbar-account-label").textContent = signed ? (state.email ? state.email.charAt(0).toUpperCase() : "N") : copy.signIn;
  elements.authTitle.textContent = signed ? copy.accountLabel : copy.authTitle;
  elements.authSubtitle.textContent = signed ? copy.signedInAs(name) : copy.authSubtitle;
  // Ocultar sección de suscripción al desautenticar; los datos se cargan en openAuthDialog
  if (!signed && elements.accountSubscription) {
    elements.accountSubscription.hidden = true;
    elements.accountSubscription.innerHTML = "";
  }
}

// Muestra la info de suscripción en el div #accountSubscription.
// data: respuesta de /billing/status, o null para ocultar la sección.
function renderSubscriptionInfo(data) {
  const el = elements.accountSubscription;
  if (!el) return;
  if (!data || data.status === "none" || !data.status) {
    el.hidden = true;
    el.innerHTML = "";
    return;
  }

  const copy = translations[state.language];
  const locale = state.language === "es" ? "es-MX" : state.language === "fr" ? "fr-FR" : "en-US";

  const formatDate = (iso) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    return new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" }).format(d);
  };

  // Badge de estado
  let badgeClass = "sub-badge--active";
  let badgeText = copy.subActive;
  const isTrial = data.status === "active" && data.trialEndsAt && new Date(data.trialEndsAt) > new Date();
  // Tarea #4b: la prueba de lanzamiento (trial-with-card) tiene su propio badge
  // y una nota explícita del cobro diferido, tanto en pending (tarjeta recién
  // registrada) como en active (ya autorizada, esperando el 1-dic).
  const isLaunchTrial = data.trialType === "launch_free_trial" &&
    ["pending", "active"].includes(data.status) &&
    data.firstChargeAt && new Date(data.firstChargeAt) > new Date();

  if (data.mock) {
    badgeClass = "sub-badge--demo";
    badgeText = copy.subDemo;
  } else if (isLaunchTrial) {
    badgeClass = "sub-badge--trial";
    badgeText = copy.subLaunchTrial;
  } else if (isTrial) {
    badgeClass = "sub-badge--trial";
    badgeText = copy.subTrial;
  } else if (data.status === "pending") {
    badgeClass = "sub-badge--pending";
    badgeText = copy.subPending;
  } else if (data.status === "paused") {
    badgeClass = "sub-badge--pending";
    badgeText = copy.subPaused;
  } else if (data.status === "cancelled") {
    badgeClass = "sub-badge--cancelled";
    badgeText = copy.subCancelled;
  } else if (data.status === "expired") {
    badgeClass = "sub-badge--cancelled";
    badgeText = copy.subExpired;
  }

  const planName = data.planLabel || data.plan || "—";
  let html = `<div class="sub-header"><span class="sub-plan-name">${planName}</span><span class="sub-badge ${badgeClass}">${badgeText}</span></div>`;

  // Correo del titular de MP
  if (data.payerEmail && !data.mock) {
    html += `<div class="sub-detail"><span class="sub-label">${copy.subPayerEmail}</span><span class="sub-value">${data.payerEmail}</span></div>`;
  }

  // Fecha del próximo cobro / primer cobro
  if (data.oneTime) {
    // Pago único: no hay próximo cobro, solo la fecha en que termina el acceso.
    const until = data.accessUntil && formatDate(new Date(new Date(data.accessUntil).getTime() - 60000).toISOString());
    if (until) html += `<div class="sub-detail"><span class="sub-label">${copy.subAccessUntil}</span><span class="sub-value">${until}</span></div>`;
  } else if (!data.mock) {
    const dateIso = isLaunchTrial ? data.firstChargeAt : isTrial ? data.trialEndsAt : data.nextPaymentAt;
    const dateStr = formatDate(dateIso);
    const label = (isLaunchTrial || isTrial) ? copy.subFirstCharge : copy.subNextPayment;
    const amountStr = data.amount ? copy.subAmount(data.amount) : null;
    if (dateStr || amountStr) {
      const value = [dateStr, amountStr].filter(Boolean).join(" · ");
      html += `<div class="sub-detail"><span class="sub-label">${label}</span><span class="sub-value">${value}</span></div>`;
    }
  }

  // Nota explícita de la prueba de lanzamiento: deja claro el cobro diferido.
  if (isLaunchTrial) {
    html += `<p class="sub-trial-note">${copy.subLaunchTrialNote}</p>`;
  }

  // Botón "Administrar suscripción" (solo para suscripciones reales activas o pendientes)
  const canManage = !data.mock && ["active", "pending"].includes(data.status);
  if (canManage) {
    html += `<button type="button" class="sub-manage-btn">${copy.subManage}</button>`;
  }

  el.innerHTML = html;
  el.hidden = false;

  if (canManage) {
    el.querySelector(".sub-manage-btn")?.addEventListener("click", () => {
      closeAuthDialog();
      window.setTimeout(() => { document.getElementById("billingOpen")?.click(); }, 120);
    });
  }
}

// Carga la info de suscripción desde /billing/status y la renderiza.
// Solo para usuarios autenticados con Firebase (authMode === "email").
async function loadSubscriptionInfo() {
  if (state.authMode !== "email") {
    renderSubscriptionInfo(null);
    return;
  }
  try {
    const token = await window.AllAIsAuth?.idToken?.();
    const response = await fetch("/billing/status", {
      headers: token ? { authorization: `Bearer ${token}` } : {}
    });
    if (!response.ok) return;
    const data = await response.json();
    renderSubscriptionInfo(data);
  } catch (_) {
    // La info de suscripción no es crítica; si falla, no interrumpir la UX
  }
}

function syncConsentVisibility() {
  const show = !isAuthenticated() && isEmailValue(elements.accessCodeInput.value);
  elements.consentRow.hidden = !show;
}

// Cuentas con plan sin tope (administrador) reciben quota null del servidor.
function limitNoteText(copy) {
  if (isAuthenticated() && state.plan && !state.quota) return copy.unlimitedNote;
  return copy.limitNote(state.quota?.limit || 10);
}

function formatResetTime(resetAt) {
  const copy = translations[state.language];
  const reset = new Date(resetAt);
  if (Number.isNaN(reset.getTime())) return "";
  const locale = { es: "es-MX", en: "en-US", fr: "fr-FR" }[state.language] || "es-MX";
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZoneName: "short" }).format(reset);
  const sameDay = reset.toDateString() === new Date().toDateString();
  return sameDay ? copy.resetToday(time) : copy.resetTomorrow(time);
}

// Elige qué plan sugerir al usuario cuando se le agota el cupo.
// Para el plan Lanzamiento diferencia si el límite agotado es diario (día a día)
// o mensual: en el diario basta con pasarse a Esencial (sin límite diario);
// en el mensual conviene saltar al Profesional para subir también el tope mensual.
// Devuelve null si ya está en el plan máximo (profesional_3).
function nextPlanSuggestion(planId, isMonthly) {
  if (!planId) return { kind: "subscribe" };
  if (planId === "lanzamiento") {
    return isMonthly
      ? { kind: "upgrade", planName: "Profesional" }
      : { kind: "upgrade", planName: "Esencial" };
  }
  if (planId === "profesional_1") return { kind: "upgrade", planName: "Profesional" };
  if (planId === "profesional_2") return { kind: "upgrade", planName: "Avanzado" };
  return null; // profesional_3 ya es el máximo
}

// Texto del aviso de límite. "courtesy" es la cuenta gratuita en "Cuota agotada":
// ya usó sus consultas gratis y no se renuevan.
function quotaLimitText(copy, quota, code) {
  if (code === "QUOTA_EXHAUSTED" || quota?.scope === "courtesy") return copy.quotaExhaustedFree();
  const text = (code === "MONTHLY_LIMIT" || quota?.scope === "monthly") ? copy.quotaExhaustedMonthly : copy.quotaExhausted;
  return text(quota?.limit || 10, formatResetTime(quota?.resetAt));
}

// Agrega al mensaje de cuota agotada un texto y un botón que abre el diálogo de planes.
// Se usa tanto en el pre-chequeo del navegador como en la respuesta 429 del backend.
function appendUpgradeOffer(responseContent, planId, isMonthly) {
  if (!responseContent) return;
  const suggestion = nextPlanSuggestion(planId, isMonthly);
  if (!suggestion) return;
  const copy = translations[state.language];
  const wrap = document.createElement("div");
  wrap.className = "quota-upgrade-offer";
  const text = document.createElement("p");
  text.className = "quota-upgrade-text";
  text.textContent = suggestion.kind === "subscribe"
    ? copy.quotaUpgradeSubscribe
    : copy.quotaUpgradeNext(suggestion.planName);
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "quota-upgrade-btn";
  btn.textContent = copy.quotaUpgradeBtn;
  btn.addEventListener("click", () => {
    // Preferimos la API pública de billing.js (window.AllAIsBilling.openDialog)
    // porque un click sintético sobre #billingOpen no siempre dispara
    // dialog.showModal() de forma confiable. El click al botón del sidebar
    // queda como fallback por si billing.js aún no cargó.
    if (window.AllAIsBilling?.openDialog) {
      window.AllAIsBilling.openDialog();
    } else {
      document.getElementById("billingOpen")?.click();
    }
  });
  wrap.appendChild(text);
  wrap.appendChild(btn);
  responseContent.appendChild(wrap);
}

// Oferta a mitad de la cortesía (consulta 6 de 12): una tarjeta bajo la respuesta,
// una sola vez por cuenta y sin interrumpir. quota.free lo calcula el servidor.
async function maybeShowFreeOffer(responseContent, quota = state.quota) {
  const free = quota?.free;
  if (!responseContent || !free?.offer || state.authMode !== "email" || state.plan) return;
  const key = `allais_free_offer:${state.email}`;
  try {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, "1");
  } catch { return; }

  // Precio fundador mientras siga abierto; después, el plan Esencial.
  const promo = window.AllAIsPromo;
  const seats = promo ? await promo.founder() : null;
  const founder = Boolean(promo && promo.founderPhase() && Date.now() < promo.PROMO_ENDS_AT && (!seats || seats.open));
  const plan = founder ? "lanzamiento" : "profesional_1";
  const copy = translations[state.language];

  const card = document.createElement("div");
  card.className = "quota-upgrade-offer";
  const line = (className, text) => {
    const p = document.createElement("p");
    p.className = className;
    p.textContent = text;
    return p;
  };
  const actions = document.createElement("div");
  actions.className = "free-offer-actions";
  const go = document.createElement("button");
  go.type = "button";
  go.className = "quota-upgrade-btn";
  go.textContent = copy.offerTry;
  go.addEventListener("click", () => {
    trackEvent("free_offer_click", { plan });
    if (window.AllAIsBilling?.subscribe) window.AllAIsBilling.subscribe(plan, go, founder ? { launchFreeTrial: true } : {});
    else document.getElementById("billingOpen")?.click();
  });
  const later = document.createElement("button");
  later.type = "button";
  later.className = "free-offer-later";
  later.textContent = copy.offerLater;
  later.addEventListener("click", () => {
    trackEvent("free_offer_dismissed", { plan });
    card.remove();
  });
  actions.append(go, later);
  card.append(
    line("free-offer-title", copy.offerProgress(free.used, free.total)),
    line("quota-upgrade-text", founder ? copy.offerFounder : copy.offerBasic),
    line("free-offer-terms", founder ? copy.offerFounderTerms : copy.offerBasicTerms),
    actions
  );
  responseContent.append(card);
  trackEvent("free_offer_shown", { plan, used: free.used });
}

// Muro de pago obligatorio: una cuenta sin plan que agotó su cupo gratis (12 de
// cortesía; después "Cuota agotada") ve la pantalla de planes sin poder cerrarla.
// Solo puede suscribirse (PayPal o Mercado Pago) o salir de su cuenta. El cupo
// lo sigue aplicando el backend; esto solo evita que se cierre la pantalla.
function paywallShouldLock() {
  return state.authMode === "email" && !state.plan && Boolean(state.quota) && state.quota.remaining <= 0;
}

let paywallRetry = null;
function syncPaywall() {
  const billing = window.AllAIsBilling;
  if (!billing?.lock) {
    // billing.js es un módulo y puede cargar después: reintentamos en breve.
    if (paywallShouldLock() && !paywallRetry) {
      paywallRetry = window.setTimeout(() => { paywallRetry = null; syncPaywall(); }, 400);
    }
    return;
  }
  if (paywallShouldLock()) {
    billing.lock({ onSignOut: () => logout() });
  } else if (billing.isLocked?.()) {
    billing.unlock();
  }
}

function renderQuota() {
  syncPaywall();
  const note = elements.quotaNote;
  if (!note) return;
  const quota = state.quota;
  if (!state.authMode || !quota) {
    note.hidden = true;
    note.textContent = "";
    return;
  }
  const copy = translations[state.language];
  if (quota.remaining > 0) {
    note.hidden = true;
    note.textContent = "";
    note.classList.remove("exhausted");
    return;
  }
  note.hidden = false;
  note.classList.add("exhausted");
  note.textContent = quota.scope === "courtesy" ? copy.quotaFreeNote : copy.quotaEmptyNote(formatResetTime(quota.resetAt));
}

function clientContext() {
  const params = new URLSearchParams(window.location.search);
  const utm = ["utm_source", "utm_medium", "utm_campaign"]
    .map((key) => (params.get(key) ? `${key}=${params.get(key)}` : ""))
    .filter(Boolean)
    .join("&");
  return {
    referrer: document.referrer || "",
    utm,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
    language: navigator.language || ""
  };
}

async function authHeaders() {
  const headers = { "content-type": "application/json" };
  if (window.AllAIsAuth?.appCheckToken) {
    const appCheckToken = await window.AllAIsAuth.appCheckToken();
    if (appCheckToken) headers["x-firebase-appcheck"] = appCheckToken;
  }
  if (state.authMode === "email" && window.AllAIsAuth) {
    const token = await window.AllAIsAuth.idToken();
    if (token) headers.authorization = `Bearer ${token}`;
  }
  return headers;
}

async function startEmailSession({ restored = false } = {}) {
  const copy = translations[state.language];
  state.authMode = "email";
  const response = await fetch(`${API_BASE}/session`, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({
      authType: "email",
      consent: localStorage.getItem(CONSENT_KEY) === "1",
      client: clientContext()
    })
  });
  const data = await readApiJson(response);
  if (!response.ok || !data.ok) {
    state.authMode = "";
    throw new Error(data.message || "session_failed");
  }
  state.email = data.email;
  state.quota = data.quota || null;
  state.plan = data.plan || null;
  clearAccessError();
  elements.accessCodeInput.value = "";
  elements.loginBox.classList.add("authenticated");
  elements.loginButton.textContent = copy.exit;
  syncConsentVisibility();
  renderQuota();
  renderAccount();
  setSessionState(true, copy.signedInAs(state.email));
  // Solo un inicio de sesión real cuenta como registro (Pixel: CompleteRegistration);
  // la restauración al recargar la página se mide aparte para no inflar el embudo.
  trackEvent(restored ? "session_restored" : "email_session_started");
  loadConversations();
  // El catálogo depende de la cuenta: el administrador recibe todos los modelos.
  resetOpenRouterCatalog();
  closeAuthDialog();
  // Si la persona escribió un mensaje antes de entrar, se envía ahora: primero
  // el valor, después los planes (que aparecen al agotar el cupo).
  if (state.pendingPrompt && (elements.promptInput.value.trim() || state.attachments.length)) {
    state.pendingPrompt = false;
    trackEvent("pending_prompt_sent");
    window.setTimeout(() => elements.promptForm.requestSubmit(), 350);
    return;
  }
  state.pendingPrompt = false;
  // Tarea #4b parte 2: tras un inicio de sesión real, si el usuario no tiene plan
  // mostramos "Elige tu plan". Al recargar la página (sesión restaurada) no se
  // vuelve a abrir: el gate limita su propia frecuencia.
  if (!restored) window.setTimeout(() => { window.AllAIsPlanGate?.maybeShow(); }, 300);
}

async function signInWithGoogle() {
  const copy = translations[state.language];
  if (!window.AllAIsAuth) {
    showAccessError(copy.googleError);
    return;
  }
  clearAccessError();
  elements.googleButton.disabled = true;
  try {
    localStorage.setItem(CONSENT_KEY, "1");
    const user = await window.AllAIsAuth.signInWithGoogle(state.language);
    if (user) await startEmailSession();
    trackEvent("google_sign_in");
  } catch (error) {
    console.warn("AllAIs Google sign-in", error);
    showAccessError(copy.googleError);
  } finally {
    elements.googleButton.disabled = false;
  }
}

async function restoreEmailSession() {
  if (!window.AllAIsAuth) return;
  const copy = translations[state.language];
  try {
    const linkedUser = await window.AllAIsAuth.completeLinkIfPresent(() => window.prompt(copy.confirmEmailPrompt) || "");
    const user = linkedUser || (await window.AllAIsAuth.currentUser());
    if (user) await startEmailSession({ restored: !linkedUser });
  } catch (error) {
    console.warn("AllAIs email session", error);
    if (/expired|invalid-action-code|invalid-email/i.test(String(error?.code || error?.message))) {
      showAccessError(copy.linkExpired);
    }
  }
}

function drawAttentionToAccess() {
  closeSidebar();
  openAuthDialog();
  elements.loginBox.classList.remove("needs-attention");
  void elements.loginBox.offsetWidth;
  elements.loginBox.classList.add("needs-attention");
  (EMAIL_ACCESS_ENABLED ? elements.accessCodeInput : elements.googleButton).focus({ preventScroll: false });
  window.setTimeout(() => {
    elements.loginBox.classList.remove("needs-attention");
  }, 1600);
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.append(textarea);
  textarea.select();
  document.execCommand("copy");
  textarea.remove();
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_ATTACHMENT_TOTAL_BYTES = 12 * 1024 * 1024;
const MAX_ATTACHMENT_TEXT_CHARS = 200_000;
const TEXT_FILE_EXTENSIONS = new Set(["txt", "md", "csv", "json", "html", "xml", "log", "yaml", "yml"]);

function selectedCapabilities() {
  // Modo video: solo se admite una imagen, y solo si el modelo parte de un primer cuadro.
  if (state.videoMode) {
    return { files: false, images: Boolean(selectedVideoModel()?.acceptsImage), pdf: false, videos: false };
  }
  // OpenRouter: depende del modelo elegido (lo que acepta según su catálogo).
  if (state.selectedProvider === "openrouter") {
    const model = state.openrouterModels.find((m) => m.id === state.openrouterModel);
    const input = Array.isArray(model?.input) ? model.input : ["text"];
    return { files: true, images: input.includes("image"), pdf: input.includes("file"), videos: input.includes("video") };
  }
  const provider = state.providers.find((item) => item.id === state.selectedProvider);
  if (provider?.capabilities) return provider.capabilities;
  return {
    files: true,
    images: ["openai", "claude", "gemini"].includes(state.selectedProvider),
    pdf: ["claude", "gemini"].includes(state.selectedProvider),
    videos: state.selectedProvider === "gemini"
  };
}

function syncAttachmentMenu() {
  if (!elements.attachmentMenu) return;
  const copy = translations[state.language];
  const capabilities = selectedCapabilities();
  const labels = { file: copy.addFiles, image: copy.addImages, video: copy.addVideos };
  for (const button of elements.attachmentMenu.querySelectorAll("[data-attachment-kind]")) {
    const kind = button.dataset.attachmentKind;
    const enabled = kind === "file" ? capabilities.files !== false : kind === "image" ? capabilities.images === true : capabilities.videos === true;
    button.textContent = enabled ? labels[kind] : `${labels[kind]} — ${copy.notSupported}`;
    button.disabled = !enabled;
    button.title = enabled ? "" : copy.unsupportedAttachment;
    button.setAttribute("aria-disabled", String(!enabled));
  }
}

function renderAttachmentList() {
  if (!elements.attachmentList) return;
  elements.attachmentList.replaceChildren();
  elements.attachmentList.hidden = state.attachments.length === 0;
  const icons = { text: "TXT", pdf: "PDF", image: "IMG", video: "VID" };
  for (const attachment of state.attachments) {
    const chip = document.createElement("div");
    chip.className = "attachment-chip";
    const icon = document.createElement("span");
    icon.className = "attachment-kind-icon";
    icon.textContent = icons[attachment.kind] || "FILE";
    const filename = document.createElement("span");
    filename.className = "attachment-filename";
    filename.textContent = attachment.name;
    filename.title = attachment.name;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-attachment";
    remove.dataset.removeAttachment = attachment.id;
    remove.setAttribute("aria-label", `${translations[state.language].removeAttachment}: ${attachment.name}`);
    remove.textContent = "×";
    chip.append(icon, filename, remove);
    elements.attachmentList.append(chip);
  }
}

function bytesToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function extractDocxText(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const decoder = new TextDecoder();
  let endRecord = -1;
  for (let offset = Math.max(0, bytes.length - 65_557); offset <= bytes.length - 22; offset += 1) {
    if (view.getUint32(offset, true) === 0x06054b50) endRecord = offset;
  }
  if (endRecord < 0) throw new Error("Invalid DOCX archive.");
  const directorySize = view.getUint32(endRecord + 12, true);
  let cursor = view.getUint32(endRecord + 16, true);
  const directoryEnd = cursor + directorySize;
  while (cursor < directoryEnd && view.getUint32(cursor, true) === 0x02014b50) {
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (name === "word/document.xml") {
      const localNameLength = view.getUint16(localOffset + 26, true);
      const localExtraLength = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
      let xmlBytes;
      if (method === 0) xmlBytes = compressed;
      else if (method === 8 && typeof DecompressionStream !== "undefined") {
        const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        const reader = stream.getReader();
        const chunks = [];
        let total = 0;
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          total += value.length;
          if (total > 2_000_000) { await reader.cancel(); throw new Error("DOCX content exceeds the safe extraction limit."); }
          chunks.push(value);
        }
        xmlBytes = new Uint8Array(total);
        let writeOffset = 0;
        for (const chunk of chunks) { xmlBytes.set(chunk, writeOffset); writeOffset += chunk.length; }
      } else throw new Error("Unsupported DOCX compression.");
      const xml = new DOMParser().parseFromString(decoder.decode(xmlBytes), "application/xml");
      const paragraphs = [...xml.getElementsByTagNameNS("*", "p")].map((paragraph) =>
        [...paragraph.getElementsByTagNameNS("*", "t")].map((node) => node.textContent || "").join("")
      ).filter(Boolean);
      return paragraphs.join("\n");
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error("DOCX document body was not found.");
}

// Lee archivos XML de un .zip (pptx/docx) sin librerías: name → texto.
async function readZipXmlEntries(file, wanted) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const decoder = new TextDecoder();
  let endRecord = -1;
  for (let offset = Math.max(0, bytes.length - 65_557); offset <= bytes.length - 22; offset += 1) {
    if (view.getUint32(offset, true) === 0x06054b50) endRecord = offset;
  }
  if (endRecord < 0) throw new Error("Invalid Office archive.");
  const directorySize = view.getUint32(endRecord + 12, true);
  let cursor = view.getUint32(endRecord + 16, true);
  const directoryEnd = cursor + directorySize;
  const entries = new Map();
  let totalOut = 0;
  while (cursor < directoryEnd && view.getUint32(cursor, true) === 0x02014b50) {
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;
    if (!wanted(name)) continue;
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
    let xmlBytes;
    if (method === 0) xmlBytes = compressed;
    else if (method === 8 && typeof DecompressionStream !== "undefined") {
      xmlBytes = new Uint8Array(await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    } else throw new Error("Unsupported Office compression.");
    totalOut += xmlBytes.length;
    if (totalOut > 20_000_000) throw new Error("Office content exceeds the safe extraction limit.");
    entries.set(name, decoder.decode(xmlBytes));
  }
  return entries;
}

// Texto de una presentación .pptx: cada diapositiva con su número, más las notas del orador.
async function extractPptxText(file) {
  const slideNumber = (name) => Number((name.match(/(\d+)\.xml$/) || [])[1] || 0);
  const entries = await readZipXmlEntries(file, (name) =>
    /^ppt\/slides\/slide\d+\.xml$/.test(name) || /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(name));
  const paragraphsOf = (xmlText) => {
    const xml = new DOMParser().parseFromString(xmlText, "application/xml");
    return [...xml.getElementsByTagNameNS("*", "p")]
      .map((p) => [...p.getElementsByTagNameNS("*", "t")].map((t) => t.textContent || "").join("").trim())
      .filter(Boolean);
  };
  const notes = new Map();
  for (const [name, xml] of entries) {
    if (name.startsWith("ppt/notesSlides/")) notes.set(slideNumber(name), paragraphsOf(xml).filter((line) => !/^\d+$/.test(line)));
  }
  const slides = [...entries.keys()].filter((name) => name.startsWith("ppt/slides/")).sort((a, b) => slideNumber(a) - slideNumber(b));
  return slides.map((name, index) => {
    const lines = paragraphsOf(entries.get(name));
    const speaker = notes.get(slideNumber(name)) || [];
    return [`--- Diapositiva ${index + 1} ---`, ...lines, ...(speaker.length ? ["Notas del orador:", ...speaker] : [])].join("\n");
  }).join("\n\n");
}

// Office (pptx/docx) se convierte a texto en el navegador: el archivo original puede
// pesar más (imágenes incrustadas), pero lo que viaja al modelo es solo el texto.
const MAX_OFFICE_BYTES = 60 * 1024 * 1024;

async function prepareAttachment(file, kind) {
  const copy = translations[state.language];
  const capabilities = selectedCapabilities();
  const extension = file.name.split(".").pop().toLowerCase();
  if (kind === "file" && (extension === "pptx" || extension === "docx")) {
    if (file.size > MAX_OFFICE_BYTES) throw new Error(copy.attachmentTooLarge);
    if (state.attachments.length >= 5) throw new Error(copy.attachmentTooLarge);
    const text = extension === "pptx" ? await extractPptxText(file) : await extractDocxText(file);
    if (!text.trim()) throw new Error(copy.attachmentReadError);
    if (text.length > MAX_ATTACHMENT_TEXT_CHARS) throw new Error(copy.attachmentTextTooLong);
    const size = new TextEncoder().encode(text).length;
    const id = crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    return { id, name: file.name, kind: "text", mimeType: "text/plain", size, text };
  }
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error(copy.attachmentTooLarge);
  const totalAttachmentBytes = state.attachments.reduce((sum, item) => sum + item.size, 0) + file.size;
  if (state.attachments.length >= 5 || totalAttachmentBytes > MAX_ATTACHMENT_TOTAL_BYTES) throw new Error(copy.attachmentTooLarge);
  const id = crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  if (kind === "image" && capabilities.images && /^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
    return { id, name: file.name, kind, mimeType: file.type, size: file.size, data: bytesToBase64(await file.arrayBuffer()) };
  }
  if (kind === "video" && capabilities.videos && ["video/mp4", "video/webm"].includes(file.type)) {
    return { id, name: file.name, kind, mimeType: file.type, size: file.size, data: bytesToBase64(await file.arrayBuffer()) };
  }
  if (kind !== "file") throw new Error(copy.unsupportedAttachment);
  if (TEXT_FILE_EXTENSIONS.has(extension) || file.type.startsWith("text/")) {
    const text = await file.text();
    if (text.length > MAX_ATTACHMENT_TEXT_CHARS) throw new Error(copy.attachmentTextTooLong);
    return { id, name: file.name, kind: "text", mimeType: "text/plain", size: file.size, text };
  }
  if (extension === "docx") {
    const text = await extractDocxText(file);
    if (!text.trim()) throw new Error(copy.attachmentReadError);
    if (text.length > MAX_ATTACHMENT_TEXT_CHARS) throw new Error(copy.attachmentTextTooLong);
    return { id, name: file.name, kind: "text", mimeType: "text/plain", size: file.size, text };
  }
  if (file.type === "application/pdf" && capabilities.pdf) {
    return { id, name: file.name, kind: "pdf", mimeType: file.type, size: file.size, data: bytesToBase64(await file.arrayBuffer()) };
  }
  throw new Error(copy.unsupportedAttachment);
}

function openAttachmentPicker(kind) {
  const capabilities = selectedCapabilities();
  state.pendingAttachmentKind = kind;
  const accepts = {
    file: [".txt", ".md", ".csv", ".json", ".html", ".xml", ".log", ".yaml", ".yml", ".docx", ".pptx", ...(capabilities.pdf ? [".pdf"] : [])].join(","),
    image: "image/png,image/jpeg,image/webp,image/gif",
    video: "video/mp4,video/webm"
  };
  elements.attachmentInput.accept = accepts[kind];
  elements.attachmentInput.value = "";
  elements.attachmentMenu.hidden = true;
  elements.attachButton.setAttribute("aria-expanded", "false");
  elements.attachmentInput.click();
}

function appendInlineMarkdown(parent, text) {
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_)/g;
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    parent.append(document.createTextNode(text.slice(lastIndex, match.index)));
    const token = match[0];
    const content = token.slice(1, -1).replace(/^[*_]|[*_]$/g, "");
    const node = document.createElement(token.startsWith("`") ? "code" : (token.startsWith("**") || token.startsWith("__")) ? "strong" : "em");
    node.textContent = content;
    parent.append(node);
    lastIndex = match.index + token.length;
  }
  parent.append(document.createTextNode(text.slice(lastIndex)));
}

function xmlEscape(value) {
  return String(value).replace(/[<>&"']/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[char]);
}

function docxRuns(text, options = {}, hyperlinks = []) {
  const pattern = /(\[[^\]]+\]\(https?:\/\/[^)\s]+\)|\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|`[^`]+`)/g;
  const run = (value, props = "") => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${xmlEscape(value)}</w:t></w:r>`;
  let xml = ""; let offset = 0;
  for (const match of String(text).matchAll(pattern)) {
    if (match.index > offset) xml += run(text.slice(offset, match.index), options.bold ? "<w:b/>" : "");
    const token = match[0];
    const link = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
    if (link) {
      let relation = hyperlinks.find((item) => item.url === link[2]);
      if (!relation) { relation = { id: `rIdHyper${hyperlinks.length + 1}`, url: link[2] }; hyperlinks.push(relation); }
      xml += `<w:hyperlink r:id="${relation.id}" w:history="1"><w:r><w:rPr><w:color w:val="176B87"/><w:u w:val="single"/></w:rPr><w:t xml:space="preserve">${xmlEscape(link[1])}</w:t></w:r></w:hyperlink>`;
    } else {
      const strong = token.startsWith("**") || token.startsWith("__");
      const italic = !strong && (token.startsWith("*") || token.startsWith("_"));
      const code = token.startsWith("`");
      const trim = strong ? 2 : 1;
      const value = token.slice(trim, -trim);
      const props = [options.bold || strong ? "<w:b/>" : "", italic ? "<w:i/>" : "", code ? "<w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\"/><w:color w:val=\"52606D\"/>" : ""].join("");
      xml += run(value, props);
    }
    offset = match.index + token.length;
  }
  if (offset < text.length) xml += run(text.slice(offset), options.bold ? "<w:b/>" : "");
  return xml || "<w:r><w:t></w:t></w:r>";
}

function docxParagraph(text, style, hyperlinks, options = {}) {
  const pPr = [`<w:pStyle w:val="${style}"/>`, options.pageBreak ? "<w:pageBreakBefore/>" : "", options.shading ? `<w:shd w:val="clear" w:color="auto" w:fill="${options.shading}"/>` : "", options.quote ? `<w:ind w:left="360"/><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="2C8298"/></w:pBdr>` : ""].filter(Boolean).join("");
  return `<w:p><w:pPr>${pPr}</w:pPr>${docxRuns(text, { bold: options.bold }, hyperlinks)}</w:p>`;
}

function splitMarkdownTableRow(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
}

function makeDocxBlob(markdown, sources = []) {
  const hyperlinks = [];
  const blocks = [];
  const lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n");
  let hasTitle = false;
  const isTableDivider = (line) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
  const tableXml = (rows) => {
    const columns = Math.max(...rows.map((row) => row.length));
    const width = Math.floor(9360 / columns);
    const grid = `<w:tblGrid>${Array.from({ length: columns }, () => `<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid>`;
    const trs = rows.map((row, rowIndex) => `<w:tr>${Array.from({ length: columns }, (_, index) => {
      const cell = row[index] || "";
      const fill = rowIndex === 0 ? "17324D" : rowIndex % 2 ? "F2F6F8" : "FFFFFF";
      const content = docxRuns(cell.replace(/\*\*/g, ""), { bold: rowIndex === 0 }, hyperlinks);
      return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:tcMar><w:top w:w="100" w:type="dxa"/><w:start w:w="110" w:type="dxa"/><w:bottom w:w="100" w:type="dxa"/><w:end w:w="110" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:pPr><w:pStyle w:val="${rowIndex === 0 ? "TableHeader" : "TableText"}"/></w:pPr>${content}</w:p></w:tc>`;
    }).join("")}</w:tr>`).join("");
    return `<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="D7E0E5"/><w:left w:val="single" w:sz="4" w:color="D7E0E5"/><w:bottom w:val="single" w:sz="4" w:color="D7E0E5"/><w:right w:val="single" w:sz="4" w:color="D7E0E5"/><w:insideH w:val="single" w:sz="4" w:color="D7E0E5"/><w:insideV w:val="single" w:sz="4" w:color="D7E0E5"/></w:tblBorders></w:tblPr>${grid}${trs}</w:tbl>`;
  };

  if (!/^\s*#\s+\S/m.test(String(markdown || ""))) blocks.push(docxParagraph("Documento revisado", "Title", hyperlinks));
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    if (!raw.trim() || /^\s*---+\s*$/.test(raw)) continue;
    if (raw.includes("|") && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const rows = [splitMarkdownTableRow(raw)]; i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(splitMarkdownTableRow(lines[i++]));
      i -= 1; blocks.push(tableXml(rows)); continue;
    }
    const heading = raw.match(/^\s{0,3}(#{1,4})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      if (level === 1) hasTitle = true;
      const pageBreak = level >= 2 && /^(art[ií]culo|article)\s+\d+/i.test(heading[2]);
      blocks.push(docxParagraph(heading[2], level === 1 ? "Title" : `Heading${Math.min(level - 1, 3)}`, hyperlinks, { pageBreak }));
      continue;
    }
    const quote = raw.match(/^\s*>\s?(.*)$/);
    if (quote) { blocks.push(docxParagraph(quote[1], "Quote", hyperlinks, { shading: "EEF5F8", quote: true })); continue; }
    const item = raw.match(/^\s*(?:([-*+])\s+|(\d+)[.)]\s+)(.+)$/);
    if (item) {
      const text = item[2] ? `${item[2]}. ${item[3]}` : `•  ${item[3]}`;
      blocks.push(docxParagraph(text, "ListParagraph", hyperlinks)); continue;
    }
    blocks.push(docxParagraph(raw, "Normal", hyperlinks));
  }
  if (!hasTitle && blocks.length) blocks.unshift(docxParagraph("Documento revisado", "Title", hyperlinks));
  if (sources.length) {
    blocks.push(docxParagraph(translations[state.language].sources, "Heading1", hyperlinks));
    sources.forEach((source, index) => blocks.push(docxParagraph(`${index + 1}. ${source.title || source.url} — ${source.url}`, "Normal", hyperlinks)));
  }

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Aptos" w:hAnsi="Aptos"/><w:sz w:val="22"/><w:color w:val="263746"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="150" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="120" w:after="300"/><w:jc w:val="left"/><w:pBdr><w:bottom w:val="single" w:sz="16" w:space="10" w:color="2C8298"/></w:pBdr></w:pPr><w:rPr><w:rFonts w:ascii="Aptos Display" w:hAnsi="Aptos Display"/><w:b/><w:sz w:val="36"/><w:color w:val="17324D"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="360" w:after="160"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Aptos Display" w:hAnsi="Aptos Display"/><w:b/><w:sz w:val="30"/><w:color w:val="17324D"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="260" w:after="120"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/><w:color w:val="176B87"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="180" w:after="80"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="23"/><w:color w:val="36566F"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="420"/><w:spacing w:after="90"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="360"/><w:spacing w:before="100" w:after="180"/></w:pPr><w:rPr><w:color w:val="36566F"/><w:i/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="TableHeader"><w:name w:val="Table Header"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="20"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Table Text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="260" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style></w:styles>`;
  const footerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="8" w:color="D7E0E5"/></w:pBdr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:color w:val="718096"/><w:sz w:val="18"/></w:rPr><w:t>AllAIs by NNI · Documento editado  |  Página </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`;
  const rels = [`<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`, `<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>`, ...hyperlinks.map((item) => `<Relationship Id="${item.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlEscape(item.url)}" TargetMode="External"/>`)].join("");
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${blocks.join("")}<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:footer="540"/></w:sectPr></w:body></w:document>`;
  return zipStored({
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`,
    "word/document.xml": documentXml,
    "word/styles.xml": stylesXml,
    "word/footer1.xml": footerXml,
    "docProps/core.xml": `<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Documento profesional editado con AllAIs</dc:title><dc:creator>AllAIs</dc:creator></cp:coreProperties>`
  }, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
}

function zipStored(files, mimeType) {
  const encoder = new TextEncoder();
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (bytes) => { let crc = 0xffffffff; for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; };
  const u16 = (view, offset, value) => view.setUint16(offset, value, true);
  const u32 = (view, offset, value) => view.setUint32(offset, value >>> 0, true);
  const localParts = []; const centralParts = []; let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const filename = encoder.encode(name); const data = encoder.encode(content); const crc = crc32(data);
    const local = new Uint8Array(30 + filename.length); const lv = new DataView(local.buffer);
    u32(lv, 0, 0x04034b50); u16(lv, 4, 20); u16(lv, 6, 0x0800); u16(lv, 8, 0); u16(lv, 10, 0); u16(lv, 12, 0x21); u32(lv, 14, crc); u32(lv, 18, data.length); u32(lv, 22, data.length); u16(lv, 26, filename.length); u16(lv, 28, 0); local.set(filename, 30);
    localParts.push(local, data);
    const central = new Uint8Array(46 + filename.length); const cv = new DataView(central.buffer);
    u32(cv, 0, 0x02014b50); u16(cv, 4, 20); u16(cv, 6, 20); u16(cv, 8, 0x0800); u16(cv, 10, 0); u16(cv, 12, 0); u16(cv, 14, 0x21); u32(cv, 16, crc); u32(cv, 20, data.length); u32(cv, 24, data.length); u16(cv, 28, filename.length); u16(cv, 30, 0); u16(cv, 32, 0); u16(cv, 34, 0); u16(cv, 36, 0); u32(cv, 38, 0); u32(cv, 42, offset); central.set(filename, 46); centralParts.push(central); offset += local.length + data.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0); const end = new Uint8Array(22); const ev = new DataView(end.buffer);
  u32(ev, 0, 0x06054b50); u16(ev, 4, 0); u16(ev, 6, 0); u16(ev, 8, centralParts.length); u16(ev, 10, centralParts.length); u32(ev, 12, centralSize); u32(ev, 16, offset); u16(ev, 20, 0);
  return new Blob([...localParts, ...centralParts, end], { type: mimeType });
}

function downloadBlob(blob, filename) {
  const link = document.createElement("a"); const url = URL.createObjectURL(blob);
  link.href = url; link.download = filename; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function printAsPdf(contentNode, sources = [], targetWindow = null) {
  const printWindow = targetWindow || window.open("", "_blank");
  if (!printWindow) { window.alert("Permite las ventanas emergentes para guardar la respuesta como PDF."); return; }
  const printableContent = contentNode.cloneNode(true);
  printableContent.classList.remove("prompt-collapsed", "prompt-expanded");
  printableContent.querySelectorAll(".prompt-expand").forEach((button) => button.remove());
  const sourcesHtml = sources.length ? `<h2>${xmlEscape(translations[state.language].sources)}</h2><ul>${sources.map((source) => `<li>${xmlEscape(source.title || source.url)} — ${xmlEscape(source.url)}</li>`).join("")}</ul>` : "";
  printWindow.document.write(`<!doctype html><html lang="${state.language}"><head><meta charset="utf-8"><title>AllAIs</title><style>body{font:12pt/1.6 Arial,sans-serif;color:#20242a;max-width:800px;margin:40px auto;padding:0 24px}h1{font-size:20pt}h2,h3,h4{margin:1.2em 0 .4em}li{margin:.25em 0}code{background:#eee;padding:2px 4px}</style></head><body><h1>Respuesta de AllAIs</h1>${printableContent.innerHTML}${sourcesHtml}</body></html>`);
  printWindow.document.close(); printWindow.focus(); window.setTimeout(() => printWindow.print(), 400);
}

function renderMarkdown(content, container) {
  const lines = String(content || "").replace(/\r\n?/g, "\n").split("\n");
  let list = null;
  let listType = "";
  let paragraphLines = [];

  const flushParagraph = () => {
    if (!paragraphLines.length) return;
    const p = document.createElement("p");
    paragraphLines.forEach((line, index) => {
      if (index) p.append(document.createElement("br"));
      appendInlineMarkdown(p, line);
    });
    container.append(p);
    paragraphLines = [];
  };
  const closeList = () => { list = null; listType = ""; };

  for (const line of lines) {
    const heading = line.match(/^\s{0,3}(#{1,3})\s+(.+)$/);
    const item = line.match(/^\s*(?:[-*+]\s+|(\d+)[.)]\s+)(.+)$/);
    if (!line.trim()) { flushParagraph(); closeList(); continue; }
    if (heading) {
      flushParagraph(); closeList();
      const h = document.createElement(`h${Math.min(heading[1].length + 2, 6)}`);
      appendInlineMarkdown(h, heading[2]); container.append(h); continue;
    }
    if (item) {
      flushParagraph();
      const nextType = item[1] ? "ol" : "ul";
      if (!list || listType !== nextType) {
        closeList(); list = document.createElement(nextType); listType = nextType; container.append(list);
      }
      const li = document.createElement("li"); appendInlineMarkdown(li, item[2]); list.append(li); continue;
    }
    closeList();
    paragraphLines.push(line);
  }
  flushParagraph();
}

function addPromptNavigationControls(role, content, responseContent, bubble) {
  if (role === "user" && (String(content).length > 280 || String(content).split(/\n/).length > 4)) {
    responseContent.classList.add("prompt-collapsed");
    const showMore = document.createElement("button");
    showMore.type = "button";
    showMore.className = "prompt-expand";
    showMore.innerHTML = `<span>${translations[state.language].showMore}</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 6 4.5 4 4.5-4" /></svg>`;
    showMore.setAttribute("aria-expanded", "false");
    showMore.addEventListener("click", () => {
      const expanded = responseContent.classList.toggle("prompt-expanded");
      showMore.querySelector("span").textContent = translations[state.language][expanded ? "showLess" : "showMore"];
      showMore.classList.toggle("expanded", expanded);
      showMore.setAttribute("aria-expanded", String(expanded));
    });
    responseContent.append(showMore);
  }

  const returnButton = document.createElement("button");
  returnButton.type = "button";
  returnButton.className = "return-to-composer";
  returnButton.setAttribute("aria-label", translations[state.language].returnToComposer);
  returnButton.setAttribute("title", translations[state.language].returnToComposer);
  returnButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12l7 7 7-7" /></svg>';
  returnButton.addEventListener("click", () => {
    elements.promptForm.scrollIntoView({ block: "center", behavior: "smooth" });
    elements.promptInput.focus({ preventScroll: true });
  });
  returnButton.dataset.messageRole = role;
  bubble.append(returnButton);
}

// Botones para guardar un video o imagen generados. La descarga pasa por
// /media/download (mismo dominio), así funciona en iPhone, Android y escritorio.
// En celulares con hoja de compartir, "Guardar en el teléfono" permite mandarlo
// a Fotos/Galería, WhatsApp, etc.
function mediaActions(url, kind) {
  const t = {
    es: { download: "Descargar", share: "Guardar en el teléfono", working: "Preparando…", failed: "No se pudo preparar el archivo. Usa «Descargar»." },
    en: { download: "Download", share: "Save to phone", working: "Preparing…", failed: "Couldn't prepare the file. Use “Download”." },
    fr: { download: "Télécharger", share: "Enregistrer sur le téléphone", working: "Préparation…", failed: "Impossible de préparer le fichier. Utilisez « Télécharger »." }
  }[state.language] || null;
  const copy = t || { download: "Descargar", share: "Guardar en el teléfono", working: "Preparando…", failed: "No se pudo preparar el archivo." };
  const href = `${API_BASE}/media/download?url=${encodeURIComponent(url)}`;
  const extension = kind === "video" ? "mp4" : "png";
  const filename = `AllAIs-${kind === "video" ? "video" : "imagen"}.${extension}`;
  const bar = document.createElement("div");
  bar.className = "media-actions";

  const download = document.createElement("a");
  download.className = "media-action is-primary";
  download.href = href;
  download.download = filename;
  download.rel = "noopener";
  download.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" /><path d="M5 19h14" /></svg>';
  download.append(document.createTextNode(copy.download));
  download.addEventListener("click", () => trackEvent("media_download", { kind }));
  bar.append(download);

  const canShareFiles = typeof navigator.share === "function" && typeof navigator.canShare === "function"
    && (() => { try { return navigator.canShare({ files: [new File([""], filename, { type: kind === "video" ? "video/mp4" : "image/png" })] }); } catch { return false; } })();
  if (canShareFiles) {
    const share = document.createElement("button");
    share.type = "button";
    share.className = "media-action";
    share.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4" /><path d="M5 11v9h14v-9" /></svg>';
    const label = document.createTextNode(copy.share);
    share.append(label);
    share.addEventListener("click", async () => {
      share.disabled = true;
      label.textContent = copy.working;
      try {
        const response = await fetch(href);
        if (!response.ok) throw new Error(String(response.status));
        const blob = await response.blob();
        const file = new File([blob], filename, { type: blob.type || (kind === "video" ? "video/mp4" : "image/png") });
        await navigator.share({ files: [file] });
        trackEvent("media_share", { kind });
      } catch (error) {
        if (error?.name !== "AbortError") window.alert(copy.failed);
      } finally {
        share.disabled = false;
        label.textContent = copy.share;
      }
    });
    bar.append(share);
  }
  return bar;
}

function addMessage(role, content, meta = "", sources = [], persist = true, imageUrl = "") {
  // Acumula el mensaje para guardar la conversación. Los mensajes de error o de
  // cuota pasan persist=false y no se guardan.
  if (persist && (role === "user" || role === "assistant")) {
    const entry = { role, content: String(content || ""), meta: String(meta || "") };
    if (imageUrl) entry.image = imageUrl;
    if (arguments[6]) entry.video = arguments[6];
    state.conversationMessages.push(entry);
  }
  const article = document.createElement("article");
  article.className = `message ${role}`;

  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.setAttribute("aria-hidden", "true");
  avatar.textContent = role === "user" ? "T" : "N";

  const bubble = document.createElement("div");
  bubble.className = "bubble";

  const responseContent = document.createElement("div");
  responseContent.className = "message-content";
  if (role === "assistant") {
    renderMarkdown(content, responseContent);
    if (sources.length) {
      const sourceBox = document.createElement("section");
      sourceBox.className = "source-list";
      const title = document.createElement("strong");
      title.textContent = translations[state.language].sources;
      const list = document.createElement("ol");
      for (const source of sources) {
        try {
          const url = new URL(source.url);
          if (url.protocol !== "https:") continue;
          const item = document.createElement("li");
          const link = document.createElement("a");
          link.href = url.href; link.target = "_blank"; link.rel = "noopener noreferrer";
          link.textContent = source.title || url.hostname;
          item.append(link); list.append(item);
        } catch { /* Ignore malformed source URLs. */ }
      }
      if (list.children.length) { sourceBox.append(title, list); responseContent.append(sourceBox); }
    }
  }
  else {
    const paragraph = document.createElement("p");
    paragraph.textContent = content;
    responseContent.append(paragraph);
  }

  if (imageUrl) {
    const img = document.createElement("img");
    img.src = imageUrl;
    img.alt = meta || "imagen";
    img.loading = "lazy";
    img.className = "generated-image";
    responseContent.append(img);
    responseContent.append(mediaActions(imageUrl, "image"));
  }

  if (arguments[6]) {
    const videoUrl = arguments[6];
    const videoEl = document.createElement("video");
    videoEl.src = videoUrl;
    videoEl.controls = true;
    videoEl.className = "generated-video";
    videoEl.setAttribute("playsinline", "");
    videoEl.style.maxWidth = "100%";
    videoEl.style.borderRadius = "8px";
    videoEl.style.marginTop = "8px";
    responseContent.append(videoEl);
    responseContent.append(mediaActions(videoUrl, "video"));
  }

  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.className = "copy-message";
  const copyLabel = role === "user" ? translations[state.language].copyPrompt : translations[state.language].copyResponse;
  copyButton.setAttribute("aria-label", copyLabel);
  copyButton.setAttribute("title", copyLabel);
  copyButton.innerHTML = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="9" y="9" width="10" height="10" rx="2" />
      <rect x="5" y="5" width="10" height="10" rx="2" />
    </svg>
  `;
  copyButton.addEventListener("click", async () => {
    try {
      await copyTextToClipboard(content);
      trackEvent(role === "assistant" ? "response_copied" : "prompt_copied", {
        message_role: role
      });
      copyButton.classList.add("copied");
      copyButton.setAttribute("aria-label", translations[state.language].copied);
      copyButton.setAttribute("title", translations[state.language].copied);
      window.setTimeout(() => {
        copyButton.classList.remove("copied");
        copyButton.setAttribute("aria-label", copyLabel);
        copyButton.setAttribute("title", copyLabel);
      }, 1200);
    } catch {
      copyButton.classList.add("copy-error");
      window.setTimeout(() => copyButton.classList.remove("copy-error"), 1200);
    }
  });

  if (role === "assistant") {
    const metaLine = document.createElement("strong");
    metaLine.className = "message-meta";
    metaLine.textContent = meta || "NNI Assistant";
    bubble.append(metaLine);
  }

  if (role === "user") bubble.append(copyButton);
  bubble.append(responseContent);
  addPromptNavigationControls(role, content, responseContent, bubble);
  if (role === "assistant") {
    const actions = document.createElement("div");
    actions.className = "export-actions";
    const docIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8Z" /><path d="M14 3.5V8h4.5M9 13h6M9 16.5h4" /></svg>';
    const wordButton = document.createElement("button");
    wordButton.type = "button";
    wordButton.innerHTML = docIcon;
    wordButton.append(translations[state.language].exportWord);
    wordButton.addEventListener("click", () => downloadBlob(makeDocxBlob(content, sources), "respuesta-allais.docx"));
    const pdfButton = document.createElement("button");
    pdfButton.type = "button";
    pdfButton.innerHTML = docIcon;
    pdfButton.append(translations[state.language].exportPdf);
    pdfButton.addEventListener("click", () => printAsPdf(responseContent, sources));
    actions.append(copyButton, wordButton, pdfButton);
    bubble.append(actions);
  }
  article.append(avatar, bubble);
  elements.conversation.append(article);
  setConversationState();
  scrollConversationToEnd();
  return { article, responseContent };
}

function setConversationState() {
  document.body.classList.toggle("is-empty", !elements.conversation.querySelector(".message"));
}

function scrollConversationToEnd() {
  const scroller = elements.conversation.closest(".chat-card");
  if (scroller) scroller.scrollTop = scroller.scrollHeight;
}

// Envía la consulta pidiendo respuesta en tiempo real; si no es posible, usa la ruta normal.
async function requestChat(body, onDelta) {
  const headers = await authHeaders();
  if (STREAM_HOSTS.has(window.location.hostname)) {
    let response = null;
    try {
      response = await fetch(STREAM_ENDPOINT, { method: "POST", headers, body: JSON.stringify({ ...body, stream: true }) });
    } catch (error) {
      console.warn("AllAIs streaming unavailable, using standard route", error);
    }
    if (response) {
      const type = response.headers.get("content-type") || "";
      if (!type.includes("ndjson") || !response.body) return { response, data: await readApiJson(response) };
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let text = "";
      let final = null;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let index;
        while ((index = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, index).trim();
          buffer = buffer.slice(index + 1);
          if (!line) continue;
          let event;
          try { event = JSON.parse(line); } catch { continue; }
          if (event.t === "delta") {
            text += event.text;
            onDelta(text);
          } else if (event.t === "done") {
            final = event;
          } else if (event.t === "error") {
            final = { failed: true, error: event.error, quota: event.quota };
          }
        }
      }
      if (!final) final = { failed: true, error: translations[state.language].streamCut };
      if (final.failed) return { response: { ok: false, status: 502 }, data: { error: final.error, quota: final.quota } };
      return { response: { ok: true, status: 200 }, data: { ...final, answer: final.answer || text } };
    }
  }
  const response = await fetch(`${API_BASE}/chat`, { method: "POST", headers: await authHeaders(), body: JSON.stringify(body) });
  return { response, data: await readApiJson(response) };
}

function showStreamingText(pendingMessage, text) {
  const content = pendingMessage.querySelector(".message-content");
  if (!content) return;
  pendingMessage.classList.add("streaming");
  // Efecto de decodificación (fx.js); sin el módulo, el texto se muestra tal cual.
  if (window.AllAIsFX?.decode) {
    window.AllAIsFX.decode(content, text, {
      alive: () => pendingMessage.isConnected && pendingMessage.classList.contains("streaming"),
      onTick: scrollConversationToEnd
    });
    return;
  }
  content.textContent = text;
  scrollConversationToEnd();
}

function addRetryOptions(failedProvider, promptText) {
  const copy = translations[state.language];
  const others = state.providers.filter((item) => item.id !== failedProvider);
  if (!others.length) return;
  const box = document.createElement("div");
  box.className = "retry-options";
  const label = document.createElement("span");
  label.textContent = copy.retryWith;
  box.append(label);
  for (const item of others) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "retry-button";
    button.textContent = providerDisplay(item).name;
    button.addEventListener("click", () => {
      box.remove();
      state.selectedProvider = item.id;
      syncProviderCards();
      elements.promptInput.value = promptText;
      resizePromptInput();
      trackEvent("retry_other_model", { from: failedProvider, to: item.id });
      elements.promptForm.requestSubmit();
    });
    box.append(button);
  }
  const target = elements.conversation.lastElementChild?.querySelector(".bubble") || elements.conversation;
  target.append(box);
  scrollConversationToEnd();
}

function addPendingMessage(label) {
  const article = document.createElement("article");
  article.className = "message assistant pending";
  article.setAttribute("aria-label", translations[state.language].thinking);
  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.setAttribute("aria-hidden", "true");
  avatar.textContent = "N";
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  const metaLine = document.createElement("strong");
  metaLine.className = "message-meta";
  metaLine.textContent = label;
  const content = document.createElement("div");
  content.className = "message-content";
  content.innerHTML = '<span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span>';
  bubble.append(metaLine, content);
  article.append(avatar, bubble);
  elements.conversation.append(article);
  setConversationState();
  scrollConversationToEnd();
  return article;
}

function appendHistory(role, content) {
  state.history.push({ role, content: String(content || "") });
  // Bound request size while retaining complete recent turns.
  if (state.history.length > 30) state.history = state.history.slice(-30);
}

function providerDisplay(provider) {
  return providerTranslations[state.language]?.[provider.id] || {
    name: provider.name,
    description: provider.description
  };
}

function renderProviders() {
  elements.providerList.innerHTML = "";

  const monograms = { openai: "OA", claude: "Cl", gemini: "Ge", deepseek: "DS", qwen: "Qw" };
  for (const provider of state.providers) {
    const display = providerDisplay(provider);
    const card = document.createElement("button");
    card.type = "button";
    card.className = "provider-card";
    card.dataset.provider = provider.id;
    card.setAttribute("role", "radio");
    const monogram = document.createElement("span");
    monogram.className = "provider-monogram";
    monogram.setAttribute("aria-hidden", "true");
    monogram.textContent = monograms[provider.id] || String(display.name || "?").slice(0, 2);
    const copyBox = document.createElement("span");
    copyBox.className = "provider-copy";
    const name = document.createElement("strong");
    name.textContent = display.name;
    copyBox.append(name);
    if (display.description) card.title = display.description;
    card.append(monogram, copyBox);
    card.insertAdjacentHTML("beforeend", '<svg class="provider-check" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>');
    elements.providerList.append(card);
  }

  syncProviderCards();
}

function syncProviderCards() {
  document.querySelectorAll(".provider-card").forEach((card) => {
    const active = card.dataset.provider === state.selectedProvider;
    card.classList.toggle("active", active);
    card.setAttribute("aria-checked", String(active));
  });
  const provider = state.providers.find((item) => item.id === state.selectedProvider);
  const display = provider ? providerDisplay(provider) : null;
  if (elements.selectedProviderNote) {
    elements.selectedProviderNote.textContent = display?.name || "";
  }
  if (elements.topbarModel) elements.topbarModel.textContent = display?.name || "";
  updateOpenRouterRow();
  applyVideoModelDisplay();
  syncAttachmentMenu();
}

// Con Video encendido, el selector de texto se sustituye por el de modelos de
// video (MiniMax y los de OpenRouter). El servidor decide qué modelos permite
// cada plan; los bloqueados aparecen con candado y el plan que los incluye.
function selectedVideoModel() {
  return state.videoModels.find((m) => m.id === state.videoModel) || null;
}

function videoModelLabel(m) {
  const imageTag = { es: "acepta imagen", en: "image input", fr: "accepte une image" };
  const name = m.acceptsImage ? `${m.name} · 🖼 ${imageTag[state.language] || imageTag.es}` : m.name;
  if (m.allowed) return m.included ? `${name} · incluido` : name;
  if (m.requiredPlanName) return `🔒 ${name} — Plan ${m.requiredPlanName}`;
  return `🔒 ${name}`;
}

function renderVideoModelOptions() {
  const select = elements.videoModelSelect;
  if (!select) return;
  select.innerHTML = "";
  // Los modelos fuera de todos los planes solo se listan si se pueden usar (administrador).
  const visible = state.videoModels.filter((m) => m.allowed || !m.adminOnly);
  for (const m of visible) {
    const option = document.createElement("option");
    option.value = m.id;
    option.textContent = videoModelLabel(m);
    option.disabled = !m.allowed;
    select.append(option);
  }
  const current = visible.find((m) => m.id === state.videoModel && m.allowed);
  state.videoModel = current ? current.id : (visible.find((m) => m.allowed)?.id || visible[0]?.id || "");
  select.value = state.videoModel;
  syncAttachmentMenu();
}

async function loadVideoModels() {
  try {
    const response = await fetch(`${API_BASE}/models/video`, { headers: await authHeaders() });
    const data = await readApiJson(response);
    state.videoModels = Array.isArray(data.models) ? data.models : [];
  } catch {
    state.videoModels = [];
  }
  renderVideoModelOptions();
  applyVideoModelDisplay();
  // La lista de OpenRouter también muestra los modelos de video.
  if (state.openrouterLoaded) renderOpenRouterOptions();
}

function applyVideoModelDisplay() {
  const on = Boolean(state.videoMode);
  if (elements.videoModelSelect) elements.videoModelSelect.hidden = !on;
  if (!on) return;
  const label = selectedVideoModel()?.name || "Video";
  if (elements.selectedProviderNote) elements.selectedProviderNote.textContent = label;
  if (elements.topbarModel) elements.topbarModel.textContent = label;
}

// Muestra el selector de modelo solo cuando el proveedor activo es OpenRouter.
function updateOpenRouterRow() {
  const row = elements.openrouterModelRow;
  if (!row) return;
  const isOpenRouter = state.selectedProvider === "openrouter";
  // Con Video encendido el selector de texto no aplica: el video siempre usa MiniMax.
  row.hidden = !isOpenRouter || state.videoMode;
  const showAllLabel = { es: "Ver todos", en: "Show all", fr: "Voir tout" };
  const label = document.getElementById("openrouterShowAllLabel");
  if (label) label.textContent = showAllLabel[state.language] || showAllLabel.es;
  // "Ver todos" es exclusivo del administrador: los clientes solo tienen la lista curada.
  const showAllControl = elements.openrouterShowAll?.closest("label");
  if (showAllControl) showAllControl.hidden = !state.openrouterAdmin;
  if (isOpenRouter) ensureOpenRouterModels();
}

// Descarta el catálogo cargado para pedirlo de nuevo con la sesión actual.
function resetOpenRouterCatalog() {
  state.openrouterLoaded = false;
  state.openrouterModels = [];
  state.openrouterAdmin = false;
  state.openrouterShowAll = false;
  if (elements.openrouterShowAll) elements.openrouterShowAll.checked = false;
  if (state.selectedProvider === "openrouter") updateOpenRouterRow();
}

// Carga el catálogo una sola vez y llena el selector.
async function ensureOpenRouterModels() {
  if (state.openrouterLoaded) {
    renderOpenRouterOptions();
    return;
  }
  state.openrouterLoaded = true;
  // Cada carga lleva un número: si una petición vieja (sin sesión) responde después
  // de otra más nueva (con sesión), se descarta y no pisa el catálogo del administrador.
  const requestId = (state.openrouterRequestId = (state.openrouterRequestId || 0) + 1);
  try {
    // Con sesión, el servidor decide el catálogo: completo para el administrador,
    // lista curada para los clientes.
    const response = await fetch(`${API_BASE}/models/openrouter`, { headers: await authHeaders() });
    const data = await readApiJson(response);
    if (requestId !== state.openrouterRequestId) return;
    state.openrouterModels = Array.isArray(data.models) ? data.models : [];
    state.openrouterTierMeta = data.plans || null;
    state.openrouterAdmin = data.admin === true;
    // El administrador ve el catálogo completo de entrada; puede desmarcar
    // "Ver todos" para volver a la lista curada.
    if (state.openrouterAdmin) {
      state.openrouterShowAll = true;
      if (elements.openrouterShowAll) elements.openrouterShowAll.checked = true;
    }
  } catch (error) {
    if (requestId !== state.openrouterRequestId) return;
    console.warn("AllAIs no pudo cargar el catálogo de OpenRouter", error);
    state.openrouterModels = [];
    state.openrouterAdmin = false;
  }
  const showAllControl = elements.openrouterShowAll?.closest("label");
  if (showAllControl) showAllControl.hidden = !state.openrouterAdmin;
  renderOpenRouterOptions();
  // Los modelos de video (Kling, Veo, Wan…) no vienen en el catálogo de texto:
  // se cargan aparte para listarlos en el mismo selector.
  if (!state.videoModels.length) loadVideoModels();
}

// Devuelve true si el plan del usuario permite el modelo (según su nivel/tier).
function openrouterModelLocked(model) {
  if (state.openrouterAdmin) return false; // el administrador no tiene niveles
  const meta = state.openrouterTierMeta;
  if (!meta || !model?.tier) return false; // sin metadatos no se bloquea nada
  const planId = state.plan && meta.planMaxTier[state.plan] ? state.plan : "free";
  return (meta.tierRank[model.tier] ?? 0) > (meta.tierRank[meta.planMaxTier[planId]] ?? 0);
}

// Nombre del plan mínimo que desbloquea el tier del modelo.
function requiredPlanName(model) {
  const meta = state.openrouterTierMeta;
  if (!meta) return "";
  for (const planId of meta.planOrder) {
    if ((meta.tierRank[meta.planMaxTier[planId]] ?? 0) >= (meta.tierRank[model.tier] ?? 0)) {
      return meta.planNames[planId] || planId;
    }
  }
  return "";
}

// Llena el <select> con la lista curada (o todos) agrupada por proveedor.
// Los modelos por encima del plan del usuario se muestran bloqueados.
function renderOpenRouterOptions() {
  const select = elements.openrouterModel;
  if (!select) return;
  const all = state.openrouterModels;
  const showAll = state.openrouterAdmin && state.openrouterShowAll;
  const list = showAll ? all : all.filter((m) => m.curated);
  const source = list.length ? list : all; // si no hay curados, muestra todos
  const label = document.getElementById("openrouterShowAllLabel");
  if (label && state.openrouterAdmin) {
    const base = { es: "Ver todos", en: "Show all", fr: "Voir tout" };
    label.textContent = `${base[state.language] || base.es} (${all.length})`;
  }
  select.innerHTML = "";
  const groups = {};
  for (const model of source) {
    const vendor = String(model.id).split("/")[0] || "otros";
    (groups[vendor] ||= []).push(model);
  }
  for (const vendor of Object.keys(groups).sort()) {
    const optgroup = document.createElement("optgroup");
    optgroup.label = vendor;
    for (const model of groups[vendor]) {
      const option = document.createElement("option");
      option.value = model.id;
      const locked = openrouterModelLocked(model);
      option.textContent = locked
        ? `🔒 ${model.name || model.id} — Plan ${requiredPlanName(model)}`
        : (model.name || model.id);
      option.disabled = locked;
      optgroup.append(option);
    }
    select.append(optgroup);
  }
  // Modelos de video al inicio de la lista: al elegir uno se enciende el modo Video.
  const videoList = state.videoModels.filter((m) => m.allowed || !m.adminOnly);
  if (videoList.length) {
    const videoGroup = document.createElement("optgroup");
    const videoTitle = { es: "🎬 Video — genera un video", en: "🎬 Video — generates a video", fr: "🎬 Vidéo — génère une vidéo" };
    videoGroup.label = videoTitle[state.language] || videoTitle.es;
    for (const m of videoList) {
      const option = document.createElement("option");
      option.value = `video:${m.id}`;
      option.textContent = videoModelLabel(m);
      option.disabled = !m.allowed;
      videoGroup.append(option);
    }
    select.prepend(videoGroup);
  }
  // Conserva la selección previa si sigue disponible y permitida; si no, toma el
  // primer modelo no bloqueado.
  const allowed = source.filter((m) => !openrouterModelLocked(m));
  const allowedIds = new Set(allowed.map((m) => m.id));
  if (!state.openrouterModel || !allowedIds.has(state.openrouterModel)) {
    state.openrouterModel = allowed[0]?.id || source[0]?.id || "";
  }
  select.value = state.openrouterModel;
  syncAttachmentMenu();
}

function resizePromptInput() {
  // En teléfono el cuadro crece poco: la respuesta conserva la pantalla.
  const compact = window.matchMedia?.("(max-width: 640px)").matches;
  const maxHeight = compact ? 132 : Math.min(300, Math.round(window.innerHeight * 0.42));
  elements.promptInput.style.height = "auto";
  elements.promptInput.style.height = `${Math.min(elements.promptInput.scrollHeight, maxHeight)}px`;
  elements.promptInput.style.overflowY = elements.promptInput.scrollHeight > maxHeight ? "auto" : "hidden";
}

async function readApiJson(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    const preview = text.trim().slice(0, 80);
    const looksLikeHtml = /<!doctype\s+html|<html[\s>]/i.test(preview);
    if (looksLikeHtml) {
      throw new Error("AllAIs no pudo completar la consulta en este momento. Intenta de nuevo en unos segundos; si el problema continúa, cambia de modelo o desactiva Buscar en la web.");
    }
    throw new Error(`La API devolvió una respuesta inválida (${response.status}): ${preview || response.statusText}`);
  }
}

async function loadProviders() {
  const response = await fetch(`${API_BASE}/providers`);
  const data = await readApiJson(response);
  state.providers = (data.providers || []).filter((provider) => !["qwen", "happyhorse"].includes(provider.id));

  if (!state.providers.some((provider) => provider.id === state.selectedProvider)) {
    state.selectedProvider = state.providers[0]?.id || "openai";
  }
  renderProviders();
}

async function login() {
  const copy = translations[state.language];

  if (isAuthenticated()) {
    logout();
    return;
  }

  const rawValue = elements.accessCodeInput.value.trim();
  clearAccessError();

  if (isEmailValue(rawValue)) {
    if (!elements.consentCheckbox.checked) {
      syncConsentVisibility();
      showAccessError(copy.consentNeeded);
      return;
    }
    if (!window.AllAIsAuth) {
      showAccessError(copy.linkError);
      return;
    }
    elements.loginButton.disabled = true;
    // Correos temporales o inexistentes no reciben enlace de acceso.
    try {
      const check = await fetch("/api/email-check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: rawValue.toLowerCase() })
      }).then((r) => (r.ok ? r.json() : { ok: true }));
      if (!check.ok) {
        trackEvent("email_rejected", { reason: check.reason || "" });
        showAccessError(copy.emailRejected || check.error);
        elements.loginButton.disabled = false;
        return;
      }
    } catch {
      // Si la revisión falla, el servidor vuelve a filtrar al entrar.
    }
    setSessionState(true, copy.sendingLink);
    try {
      localStorage.setItem(CONSENT_KEY, "1");
      await window.AllAIsAuth.sendLink(rawValue.toLowerCase(), state.language);
      setSessionState(true, copy.linkSent(rawValue.toLowerCase()));
      trackEvent("email_link_sent");
    } catch (error) {
      console.warn("AllAIs email link", error);
      trackEvent("email_link_failed");
      showAccessError(copy.linkError);
    } finally {
      elements.loginButton.disabled = false;
    }
    return;
  }

  const accessCode = cleanAccessCode(rawValue);
  const response = await fetch(`${API_BASE}/session`, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ accessCode, client: clientContext() })
  });
  const data = await readApiJson(response);

  if (!response.ok || !data.ok) {
    trackEvent("access_code_failed", {
      reason: "invalid_code"
    });
    showAccessError(data.message && data.message !== "Invalid access code" ? data.message : copy.invalidCode);
    return;
  }

  trackEvent("access_code_success");
  state.accessCode = accessCode;
  state.authMode = "code";
  state.quota = data.quota || null;
  renderQuota();
  renderAccount();
  window.setTimeout(closeAuthDialog, 700);
  clearAccessError();
  elements.accessCodeInput.value = "";
  elements.loginBox.classList.add("authenticated");
  elements.loginButton.textContent = copy.exit;
  setSessionState(true, copy.welcome);
}

// Genera una imagen a partir del prompt, la muestra y la guarda en el historial.
async function generateImageFlow(prompt) {
  const copy = translations[state.language];
  if (!prompt) { window.alert(copy.imageNeedPrompt); return; }
  addMessage("user", prompt, copy.imageTaskLabel);
  appendHistory("user", prompt);
  elements.promptInput.value = "";
  resizePromptInput();
  elements.sendButton.disabled = true;
  elements.attachButton.disabled = true;
  const prevLabel = elements.sendLabel.textContent;
  elements.sendLabel.textContent = copy.processing;
  const pending = addPendingMessage(copy.imageGenerating);
  trackEvent("image_requested", { language: state.language });
  try {
    const response = await fetch(`${API_BASE}/image`, {
      method: "POST",
      headers: await authHeaders(),
      body: JSON.stringify({ accessCode: cleanAccessCode(state.accessCode), prompt })
    });
    const data = await readApiJson(response);
    pending.remove();
    if (data.quota) { state.quota = data.quota; renderQuota(); }
    if (response.status === 429) {
      const monthly = data.code === "MONTHLY_LIMIT";
      state.plan = typeof data.plan !== "undefined" ? data.plan : state.plan;
      const rendered = addMessage("assistant", quotaLimitText(copy, data.quota, data.code), "AllAIs", [], false);
      appendUpgradeOffer(rendered?.responseContent, data.plan, monthly);
      state.history.pop();
      return;
    }
    if (!response.ok || !data.url) throw new Error(data.error || "No se pudo generar la imagen.");
    addMessage("assistant", "", `${copy.imageTaskLabel} · ${data.model || "gpt-image"}`, [], true, data.url);
    appendHistory("assistant", `[imagen] ${prompt}`);
    saveCurrentConversation();
  } catch (error) {
    pending.remove();
    addMessage("assistant", error.message, copy.error, [], false);
    state.history.pop();
  } finally {
    elements.sendButton.disabled = false;
    elements.attachButton.disabled = false;
    elements.sendLabel.textContent = prevLabel;
  }
}

// ---------- Detección de "crea un video / una imagen" con el modo apagado ----------
const MEDIA_VERBS = "(?:gener\\w*|cre[ae]\\w*|haz|hazme|h[aá]game|produc\\w*|realiz\\w*|anim[ae]\\w*|make|create|generate|render|fais|faire|cr[ée]e\\w*|g[ée]n[èe]re\\w*)";
const MEDIA_TEXT_ONLY = /\b(gui[oó]n|script|escaleta|storyboard|prompt|descripci[oó]n|description|ideas?)\b/i;

function detectMediaIntent(prompt, attachments = []) {
  const text = String(prompt || "");
  if (!text || MEDIA_TEXT_ONLY.test(text)) return null;
  const video = new RegExp(`\\b${MEDIA_VERBS}\\b[^.?!\\n]{0,40}\\b(?:v[ií]deos?|clips?|animaci[oó]n|animation)\\b`, "i");
  if (video.test(text) || /^\s*v[ií]deo\b/i.test(text)) return "video";
  const hasImageAttached = attachments.some((item) => item.kind === "image");
  const image = new RegExp(`\\b${MEDIA_VERBS}\\b[^.?!\\n]{0,25}\\b(?:im[aá]gen(?:es)?|fotos?|ilustraci[oó]n|image|picture|photo|illustration)\\b`, "i");
  if (!hasImageAttached && image.test(text)) return "image";
  return null;
}

function offerMediaMode(kind) {
  const copy = {
    es: { video: "Para crear el video activa el modo Video.", image: "Para crear la imagen activa el modo Imagen.", onVideo: "Activar Video y generar", onImage: "Activar Imagen y generar", asText: "Enviar como texto" },
    en: { video: "To create the video, turn on Video mode.", image: "To create the image, turn on Image mode.", onVideo: "Turn on Video and generate", onImage: "Turn on Image and generate", asText: "Send as text" },
    fr: { video: "Pour créer la vidéo, activez le mode Vidéo.", image: "Pour créer l'image, activez le mode Image.", onVideo: "Activer Vidéo et générer", onImage: "Activer Image et générer", asText: "Envoyer en texte" }
  }[state.language] || null;
  const t = copy || { video: "Para crear el video activa el modo Video.", image: "Para crear la imagen activa el modo Imagen.", onVideo: "Activar Video y generar", onImage: "Activar Imagen y generar", asText: "Enviar como texto" };
  const rendered = addMessage("assistant", kind === "video" ? t.video : t.image, "AllAIs", [], false);
  const host = rendered?.responseContent;
  if (!host) return;
  const wrap = document.createElement("div");
  wrap.className = "media-intent-offer";
  const primary = document.createElement("button");
  primary.type = "button";
  primary.className = "media-intent-btn is-primary";
  primary.textContent = kind === "video" ? t.onVideo : t.onImage;
  const secondary = document.createElement("button");
  secondary.type = "button";
  secondary.className = "media-intent-btn";
  secondary.textContent = t.asText;
  const done = () => { primary.disabled = true; secondary.disabled = true; };
  primary.addEventListener("click", async () => {
    done();
    const toggle = kind === "video" ? elements.videoModeToggle : elements.imageModeToggle;
    if (toggle && !toggle.checked) {
      toggle.checked = true;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (kind === "video") await loadVideoModels();
    trackEvent("media_intent_accepted", { kind });
    elements.promptForm.requestSubmit();
  });
  secondary.addEventListener("click", () => {
    done();
    state.skipMediaIntentOnce = true;
    trackEvent("media_intent_declined", { kind });
    elements.promptForm.requestSubmit();
  });
  wrap.append(primary, secondary);
  host.append(wrap);
  trackEvent("media_intent_offered", { kind });
}

async function generateVideoFlow(prompt) {
  const copy = translations[state.language];
  // Imagen de partida (primer cuadro), si el usuario adjuntó una.
  const startImage = state.attachments.find((item) => item.kind === "image") || null;
  if (startImage && !selectedVideoModel()?.acceptsImage) { window.alert(copy.unsupportedAttachment); return; }
  if (!prompt && !startImage) { window.alert(copy.videoNeedPrompt); return; }
  const imageNote = { es: "Video a partir de la imagen", en: "Video from image", fr: "Vidéo à partir de l'image" };
  const shown = startImage ? `${prompt || imageNote[state.language] || imageNote.es} · 🖼 ${startImage.name}` : prompt;
  addMessage("user", shown, copy.videoTaskLabel);
  appendHistory("user", shown);
  if (startImage) {
    state.attachments = [];
    renderAttachmentList();
  }
  elements.promptInput.value = "";
  resizePromptInput();
  elements.sendButton.disabled = true;
  elements.attachButton.disabled = true;
  const prevLabel = elements.sendLabel.textContent;
  elements.sendLabel.textContent = copy.processing;
  const pending = addPendingMessage(copy.videoGenerating);
  trackEvent("video_requested", { language: state.language, from_image: Boolean(startImage) });
  try {
    const response = await fetch(`${API_BASE}/video`, {
      method: "POST",
      headers: await authHeaders(),
      body: JSON.stringify({
        accessCode: cleanAccessCode(state.accessCode),
        prompt,
        videoModel: state.videoModel || undefined,
        image: startImage ? { name: startImage.name, mimeType: startImage.mimeType, data: startImage.data } : undefined
      })
    });
    const data = await readApiJson(response);
    if (response.status === 403 && data.code === "VIDEO_MODEL_PLAN") {
      pending.remove();
      addMessage("assistant", data.error, "AllAIs", [], false);
      state.history.pop();
      return;
    }
    if (response.status === 403 || response.status === 429) {
      pending.remove();
      const upgrade = response.status === 403;
      state.plan = typeof data.plan !== "undefined" ? data.plan : state.plan;
      const rendered = addMessage("assistant", data.error || (upgrade ? "Se requiere plan Esencial o superior para generar videos." : "Agotaste tus segundos de video este mes."), "AllAIs", [], false);
      appendUpgradeOffer(rendered?.responseContent, data.plan, upgrade);
      state.history.pop();
      return;
    }
    if (!response.ok || !data.taskId) throw new Error(data.error || "No se pudo generar el video.");
    const videoSeconds = data.media?.video?.remaining;
    // El video tarda minutos: se consulta el estado hasta que esté listo.
    const result = await waitForVideo(data.taskId);
    pending.remove();
    data.url = result.url;
    data.model = result.model || data.model;
    const metaLabel = `${copy.videoTaskLabel} · ${data.model || "MiniMax"}${typeof videoSeconds === "number" ? ` · ${videoSeconds}s restantes` : ""}`;
    addMessage("assistant", "", metaLabel, [], true, "", data.url);
    appendHistory("assistant", `[video] ${prompt}`);
    saveCurrentConversation();
  } catch (error) {
    pending.remove();
    addMessage("assistant", error.message, copy.error, [], false);
    state.history.pop();
  } finally {
    elements.sendButton.disabled = false;
    elements.attachButton.disabled = false;
    elements.sendLabel.textContent = prevLabel;
  }
}

// Consulta el estado de una tarea de video hasta que termine (máx. 15 min).
async function waitForVideo(taskId) {
  const deadline = Date.now() + 15 * 60 * 1000;
  let failures = 0;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    let data;
    try {
      const response = await fetch(`${API_BASE}/video/status?taskId=${encodeURIComponent(taskId)}`, { headers: await authHeaders() });
      data = await readApiJson(response);
      if (!response.ok) throw new Error(data.error || "No se pudo consultar el video.");
      failures = 0;
    } catch (error) {
      failures += 1;
      if (failures >= 6) throw error;
      continue;
    }
    if (data.status === "done" && data.url) return data;
    if (data.status === "failed") throw new Error(data.error || "No se pudo generar el video.");
  }
  throw new Error("El video tardó demasiado. Intenta de nuevo.");
}

async function sendPrompt(event) {
  event.preventDefault();

  const prompt = elements.promptInput.value.trim();
  const attachmentsAtSend = state.attachments.slice();
  if (!prompt && !attachmentsAtSend.length) return;
  if (!isAuthenticated()) {
    trackEvent("access_code_required", {
      action: "prompt_submit"
    });
    state.pendingPrompt = true;
    setSessionState(false, translations[state.language].needAccess);
    drawAttentionToAccess();
    return;
  }

  const copy = translations[state.language];
  if (state.authMode === "email" && state.quota && state.quota.remaining <= 0) {
    // El cupo agotado puede ser el del periodo o el del día: el backend indica cuál manda.
    const isMonthly = state.quota.scope === "monthly";
    const rendered = addMessage("assistant", quotaLimitText(copy, state.quota), "AllAIs", [], false);
    appendUpgradeOffer(rendered?.responseContent, state.plan, isMonthly);
    return;
  }

  // Modo imagen: genera una imagen con el prompt en vez de enviar al modelo de texto.
  if (state.imageMode) {
    await generateImageFlow(prompt);
    return;
  }

  // Modo video: genera un video con MiniMax.
  if (state.videoMode) {
    await generateVideoFlow(prompt);
    return;
  }

  // Si el texto pide crear un video o una imagen con ese modo apagado, se ofrece
  // activarlo en vez de mandarlo a un modelo de texto (que solo devolvería un guion).
  if (!state.skipMediaIntentOnce) {
    const intent = detectMediaIntent(prompt, attachmentsAtSend);
    if (intent) {
      offerMediaMode(intent);
      return;
    }
  }
  state.skipMediaIntentOnce = false;

  const capabilities = selectedCapabilities();
  if (attachmentsAtSend.some((item) => (item.kind === "image" && !capabilities.images) || (item.kind === "pdf" && !capabilities.pdf) || (item.kind === "video" && !capabilities.videos))) {
    trackEvent("app_error", {
      provider: state.selectedProvider,
      error_area: "unsupported_attachment"
    });
    window.alert(copy.unsupportedAttachment);
    return;
  }
  const requestText = prompt || copy.analyzeAttachments;
  const requestsOutputFile = /\b(gener\w*|cre\w*|elabor\w*|conviert\w*|export\w*|descarg\w*|guard\w*|haz\w*|dame|entr[eé]g\w*|r[eé]dact\w*|make|create|generate|deliver|provide|export|convert|save|download|cr[eé]e|g[eé]n[eé]re|convertis|fournis)\b/i.test(prompt)
    || /\b(en|como|in|as|au\s+format|en\s+format)\s+(?:un\s+)?(?:archivo\s+)?(word|docx|pdf)\b/i.test(prompt);
  const requestedWord = requestsOutputFile && /\b(word|\.docx?|documento\s+de\s+word|archivo\s+word)\b/i.test(prompt);
  const requestedPdf = requestsOutputFile && /\b(pdf|\.pdf|formato\s+pdf)\b/i.test(prompt);
  const documentRequest = requestedWord || requestedPdf;
  const documentTransform = documentRequest && /\b(convierte|transforma|mejora|mejorar|edita|editar|revisa|revisar|corrige|corregir|formatea|formato|diseña|profesional|elegante|sin\s+(?:borrar|eliminar|perder|omitir))\b/i.test(prompt);
  const documentFormats = [requestedWord && "docx", requestedPdf && "pdf"].filter(Boolean);
  const pendingPdfWindow = requestedPdf ? window.open("about:blank", "_blank") : null;
  const provider = state.selectedProvider;
  const providerItem = state.providers.find((item) => item.id === provider);
  const providerName = providerItem ? providerDisplay(providerItem).name : copy.providerFallback;
  const temperature = 0.4;
  const taskLabel = copy.tasks[state.selectedTask]?.label || copy.tasks.other.label;
  const taskMode = taskConfig[state.selectedTask]?.mode || "general";
  const systemBase = systemPrompts[taskMode] || systemPrompts.general;
  const fileInstruction = documentRequest
    ? " El usuario solicita un archivo. Redacta el contenido completo y final, no un esquema ni una lista de ideas. No digas que no puedes generar Word o PDF: la aplicación creará el archivo. Si pide tres páginas, escribe aproximadamente entre 1,200 y 1,500 palabras en prosa desarrollada, con introducción, secciones sustantivas y conclusión; no entregues solo un esquema. Respeta las fechas y matices pertinentes."
    : "";
  const transformInstruction = documentTransform
    ? " El usuario entregó un documento para edición sustantiva y diseño. Reescribe y mejora gramática, claridad, cohesión, jerarquía y presentación; conserva todos los datos, nombres, fechas, cifras, argumentos, ejemplos, referencias, DOI y enlaces. No resumas, no borres ni inventes información. Mantén las citas y URLs completas. Resalta conceptos y hallazgos con negritas, usa títulos y subtítulos semánticos, y convierte comparaciones en tablas solo si conservas íntegro su contenido. Analiza inconsistencias o afirmaciones que requieran verificación en una sección final claramente separada, sin corregir hechos por conjetura. Devuelve el documento ya editado en Markdown estructurado, no una explicación sobre cómo editarlo ni un prompt para otra IA."
    : "";
  const system = `${systemBase} La tarea del usuario es: ${taskLabel}.${fileInstruction}${transformInstruction}`;
  const enrichedPrompt = `${copy.taskPrefix}: ${taskLabel}\n\n${copy.objectivePrefix}:\n${requestText}`;
  const academicSearch = /\b(art[ií]culos? cient[ií]ficos?|literatura cient[ií]fica|papers?|publicaciones acad[eé]micas?|referencias bibliogr[aá]ficas?|revisi[oó]n bibliogr[aá]fica|estudios emp[ií]ricos?|metaan[aá]lisis|ensayos cl[ií]nicos?|pubmed|doi|apa\s*7)\b/i.test(prompt);
  const explicitSearch = /\b(busca|buscar|búscame|buscame|investiga|encuentra|localiza|find|search|recherche|cherche)\b.{0,70}\b(web|internet|fuentes|referencias|artículos|articulos|papers|articles|sources|estudios|literatura)\b/i.test(prompt);
  const autoWebSearch = explicitSearch || (academicSearch && !documentTransform);
  const webSearch = Boolean(elements.webSearchToggle.checked || autoWebSearch);
  if (autoWebSearch) elements.webSearchToggle.checked = true;

  const displayPrompt = attachmentsAtSend.length
    ? `${requestText}\n\n📎 ${attachmentsAtSend.map((item) => item.name).join(", ")}`
    : requestText;
  addMessage("user", displayPrompt, taskLabel);
  appendHistory("user", enrichedPrompt);
  elements.promptInput.value = "";
  resizePromptInput();
  elements.sendButton.disabled = true;
  elements.attachButton.disabled = true;
  elements.sendLabel.textContent = copy.processing;
  const pendingMessage = addPendingMessage(providerName);
  trackEvent("prompt_sent", {
    provider,
    language: state.language,
    task: state.selectedTask,
    web_search: webSearch,
    has_files: attachmentsAtSend.length > 0,
    file_count: attachmentsAtSend.length,
    requested_word: requestedWord,
    requested_pdf: requestedPdf
  });

  try {
    const { response, data } = await requestChat({
        accessCode: cleanAccessCode(state.accessCode),
        provider,
        model: provider === "openrouter" ? state.openrouterModel : undefined,
        prompt: enrichedPrompt,
        history: state.history.slice(0, -1),
        webSearch,
        documentRequest,
        documentTransform,
        documentFormats,
        attachments: attachmentsAtSend,
        system,
        temperature
      }, (text) => showStreamingText(pendingMessage, text));

    pendingMessage.remove();
    if (data.quota) {
      state.quota = data.quota;
      renderQuota();
    }
    if (response.status === 429 && (data.code === "DAILY_LIMIT" || data.code === "MONTHLY_LIMIT" || data.code === "QUOTA_EXHAUSTED")) {
      if (pendingPdfWindow && !pendingPdfWindow.closed) pendingPdfWindow.close();
      const monthly = data.code === "MONTHLY_LIMIT";
      trackEvent(data.code === "QUOTA_EXHAUSTED" ? "free_quota_exhausted" : monthly ? "monthly_limit_reached" : "daily_limit_reached", { plan: data.plan || "free" });
      // Mantener state.plan sincronizado con la respuesta autoritativa del backend.
      state.plan = typeof data.plan !== "undefined" ? data.plan : state.plan;
      const rendered = addMessage("assistant", quotaLimitText(copy, data.quota, data.code), "AllAIs", [], false);
      appendUpgradeOffer(rendered?.responseContent, data.plan, monthly);
      state.history.pop();
      return;
    }
    if (!response.ok) throw new Error(data.error || "No se pudo completar la consulta.");

    const answer = data.answer || copy.emptyAnswer;
    const rendered = addMessage("assistant", answer, `${providerName} · ${data.model || copy.providerFallback}`, data.sources || []);
    const documentTitle = answer.match(/^\s{0,3}#\s+(.+)$/m)?.[1] || requestText;
    const fileBaseName = (documentTitle.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z0-9]+/g) || []).slice(0, 8).join("-").slice(0, 65) || "respuesta-allais";
    if (requestedWord) downloadBlob(makeDocxBlob(answer, data.sources || []), `${fileBaseName}-allais.docx`);
    if (requestedPdf && pendingPdfWindow) printAsPdf(rendered.responseContent, data.sources || [], pendingPdfWindow);
    appendHistory("assistant", answer);
    saveCurrentConversation();
    state.attachments = state.attachments.filter((item) => !attachmentsAtSend.some((sent) => sent.id === item.id));
    renderAttachmentList();
    maybeShowFreeOffer(rendered?.responseContent, data.quota);
  } catch (error) {
    pendingMessage.remove();
    if (pendingPdfWindow && !pendingPdfWindow.closed) pendingPdfWindow.close();
    trackEvent("app_error", {
      provider,
      error_area: "chat_request",
      status: "failed",
      error_message: String(error?.message || "").slice(0, 100)
    });
    addMessage("assistant", error.message, copy.error, [], false);
    state.history.pop();
    addRetryOptions(provider, prompt);
  } finally {
    elements.sendButton.disabled = false;
    elements.attachButton.disabled = false;
    elements.sendLabel.textContent = translations[state.language].send;
    elements.promptInput.focus({ preventScroll: true });
  }
}

function resetChat() {
  state.history = [];
  state.attachments = [];
  state.currentConversationId = null;
  state.conversationMessages = [];
  renderAttachmentList();
  elements.webSearchToggle.checked = false;
  elements.conversation.innerHTML = "";
  setConversationState();
  updateTaskUI("write");
  renderHistoryList();
  closeSidebar();
  elements.promptInput.focus({ preventScroll: true });
}

// ---------- Historial de conversaciones ----------
// Solo para usuarios con cuenta (email): el uid identifica el historial antes y
// después de pagar. En demo por código no se persiste en el servidor.
function historyEnabled() {
  return state.authMode === "email" && Boolean(state.email);
}

async function loadConversations() {
  if (elements.historyPanel) elements.historyPanel.hidden = !historyEnabled();
  if (!historyEnabled()) { state.conversations = []; renderHistoryList(); return; }
  try {
    const response = await fetch(`${API_BASE}/conversations`, { headers: await authHeaders() });
    const data = await readApiJson(response);
    state.conversations = Array.isArray(data.conversations) ? data.conversations : [];
  } catch (error) {
    console.warn("AllAIs no pudo cargar el historial", error);
    state.conversations = [];
  }
  renderHistoryList();
}

function renderHistoryList() {
  const list = elements.historyList;
  if (!list) return;
  list.innerHTML = "";
  if (!state.conversations.length) {
    const empty = document.createElement("p");
    empty.className = "history-empty";
    empty.textContent = translations[state.language].historyEmpty;
    list.append(empty);
    return;
  }
  for (const conv of state.conversations) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "history-item" + (conv.id === state.currentConversationId ? " active" : "");
    const title = document.createElement("span");
    title.className = "history-title";
    title.textContent = conv.title || translations[state.language].untitledChat;
    item.append(title);
    const del = document.createElement("button");
    del.type = "button";
    del.className = "history-delete";
    del.setAttribute("aria-label", translations[state.language].deleteChat);
    del.textContent = "×";
    del.addEventListener("click", (event) => { event.stopPropagation(); deleteConversation(conv.id); });
    item.append(del);
    item.addEventListener("click", () => openConversation(conv.id));
    list.append(item);
  }
}

async function openConversation(id) {
  try {
    const response = await fetch(`${API_BASE}/conversations/${encodeURIComponent(id)}`, { headers: await authHeaders() });
    const data = await readApiJson(response);
    if (!response.ok) throw new Error(data.error || "No se pudo abrir la conversación.");
    state.history = [];
    state.conversationMessages = [];
    state.currentConversationId = id;
    elements.conversation.innerHTML = "";
    for (const message of data.messages || []) {
      addMessage(message.role, message.content, message.meta || "", [], true, message.image || "", message.video || "");
      appendHistory(message.role, message.content);
    }
    setConversationState();
    scrollConversationToEnd();
    renderHistoryList();
    closeSidebar();
  } catch (error) {
    console.warn("AllAIs abrir conversación", error);
  }
}

async function deleteConversation(id) {
  try {
    await fetch(`${API_BASE}/conversations/${encodeURIComponent(id)}`, { method: "DELETE", headers: await authHeaders() });
  } catch (error) {
    console.warn("AllAIs borrar conversación", error);
  }
  if (state.currentConversationId === id) { state.currentConversationId = null; }
  state.conversations = state.conversations.filter((conv) => conv.id !== id);
  renderHistoryList();
}

async function saveCurrentConversation() {
  if (!historyEnabled()) return;
  const messages = state.conversationMessages.slice(-100);
  if (!messages.length) return;
  const firstUser = messages.find((m) => m.role === "user");
  const title = (firstUser?.content || messages[0].content || "Consulta").slice(0, 80);
  try {
    const response = await fetch(`${API_BASE}/conversations`, {
      method: "POST",
      headers: await authHeaders(),
      body: JSON.stringify({ id: state.currentConversationId || undefined, title, messages })
    });
    const data = await readApiJson(response);
    if (response.ok && data.id) {
      const isNew = !state.currentConversationId;
      state.currentConversationId = data.id;
      if (isNew) loadConversations(); else {
        const entry = state.conversations.find((conv) => conv.id === data.id);
        if (entry) entry.title = title;
        renderHistoryList();
      }
    }
  } catch (error) {
    console.warn("AllAIs guardar conversación", error);
  }
}

function openSidebar() {
  document.body.classList.add("sidebar-open");
  elements.sidebarScrim.hidden = false;
  elements.menuButton.setAttribute("aria-expanded", "true");
  elements.sidebarClose.focus({ preventScroll: true });
}

function closeSidebar() {
  if (!document.body.classList.contains("sidebar-open")) return;
  document.body.classList.remove("sidebar-open");
  elements.sidebarScrim.hidden = true;
  elements.menuButton.setAttribute("aria-expanded", "false");
}

function currentTheme() {
  const explicit = document.documentElement.dataset.theme;
  if (explicit === "light" || explicit === "dark") return explicit;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function toggleTheme() {
  const next = currentTheme() === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("nni_theme", next); } catch { /* Storage unavailable. */ }
  trackEvent("theme_changed", { theme: next });
}

function bindEvents() {
  elements.menuButton.addEventListener("click", openSidebar);
  elements.sidebarClose.addEventListener("click", closeSidebar);
  elements.sidebarScrim.addEventListener("click", closeSidebar);
  elements.themeToggle.addEventListener("click", toggleTheme);
  elements.loginButton.addEventListener("click", login);
  elements.accessCodeInput.addEventListener("input", syncConsentVisibility);
  elements.accessCodeInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      login();
    }
  });
  elements.consentCheckbox.addEventListener("change", clearAccessError);
  elements.googleButton.addEventListener("click", signInWithGoogle);
  elements.accountButton.addEventListener("click", () => { closeSidebar(); openAuthDialog(); });
  elements.topbarAccount.addEventListener("click", openAuthDialog);
  elements.authClose.addEventListener("click", closeAuthDialog);
  elements.authDialog.addEventListener("click", (event) => {
    if (event.target === elements.authDialog) closeAuthDialog();
  });
  elements.promptForm.addEventListener("submit", sendPrompt);
  elements.promptInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    elements.promptForm.requestSubmit();
  });
  elements.promptInput.addEventListener("input", resizePromptInput);
  elements.accessCodeInput.addEventListener("input", clearAccessError);
  elements.attachButton.addEventListener("click", () => {
    const open = elements.attachmentMenu.hidden;
    elements.attachmentMenu.hidden = !open;
    elements.attachButton.setAttribute("aria-expanded", String(open));
  });
  elements.attachmentMenu.addEventListener("click", (event) => {
    const option = event.target.closest("[data-attachment-kind]");
    if (!option || option.disabled) return;
    openAttachmentPicker(option.dataset.attachmentKind);
  });
  elements.attachmentInput.addEventListener("change", async () => {
    const copy = translations[state.language];
    for (const file of Array.from(elements.attachmentInput.files || [])) {
      try {
        const attachment = await prepareAttachment(file, state.pendingAttachmentKind);
        state.attachments.push(attachment);
        trackEvent("file_uploaded", {
          provider: state.selectedProvider,
          file_kind: attachment.kind,
          file_type: file.type || "unknown",
          file_size_mb: Number((file.size / 1024 / 1024).toFixed(2)),
          attachment_count: state.attachments.length
        });
      } catch (error) {
        trackEvent("app_error", {
          provider: state.selectedProvider,
          error_area: "file_upload",
          file_type: file.type || "unknown",
          error_message: String(error?.message || "").slice(0, 100)
        });
        window.alert(error.message || copy.attachmentReadError);
      }
    }
    renderAttachmentList();
  });
  elements.attachmentList.addEventListener("click", (event) => {
    const remove = event.target.closest("[data-remove-attachment]");
    if (!remove) return;
    state.attachments = state.attachments.filter((item) => item.id !== remove.dataset.removeAttachment);
    renderAttachmentList();
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".attachment-control")) {
      elements.attachmentMenu.hidden = true;
      elements.attachButton.setAttribute("aria-expanded", "false");
    }

    if (!event.target.closest(".task-more")) {
      closeTaskMoreMenu();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (!elements.attachmentMenu.hidden) {
        elements.attachmentMenu.hidden = true;
        elements.attachButton.setAttribute("aria-expanded", "false");
        elements.attachButton.focus();
      }
      closeTaskMoreMenu();
      closeSidebar();
    }
  });
  if (elements.newChatButton) elements.newChatButton.addEventListener("click", resetChat);
  if (elements.topbarNewChat) elements.topbarNewChat.addEventListener("click", resetChat);

  // Hero split (Tarea #5): dos formas de trabajar. El modo "un modelo" es el
  // actual; el modo "varios modelos" es el diferenciador que construye la
  // Tarea #9, así que por ahora guardamos la preferencia y llevamos al
  // composer. El toggle del topbar de la Tarea #9 respetará esta preferencia.
  const heroModeHandler = (mode) => {
    try { localStorage.setItem("allais_preferred_mode", mode); } catch (_e) { /* */ }
    trackEvent("hero_mode_selected", { mode, language: state.language });
    // Tarea #9 (fase 4): el modo "varios modelos" ya es real — activamos el
    // modo comparación en el composer en vez del antiguo aviso "muy pronto".
    if (window.AllAIsCompare?.setActive) {
      window.AllAIsCompare.setActive(mode === "multi");
    }
    // Llevar al usuario al punto donde empieza a trabajar.
    try {
      elements.promptInput?.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(() => elements.promptInput?.focus({ preventScroll: true }), 420);
    } catch (_e) { /* */ }
  };
  document.getElementById("heroModeSingle")?.addEventListener("click", () => heroModeHandler("single"));
  document.getElementById("heroModeMulti")?.addEventListener("click", () => heroModeHandler("multi"));
  elements.providerList.addEventListener("click", (event) => {
    const card = event.target.closest(".provider-card");
    if (!card) return;
    state.selectedProvider = card.dataset.provider;
    trackEvent("provider_selected", {
      provider: state.selectedProvider,
      language: state.language
    });
    syncProviderCards();
    closeSidebar();
  });
  elements.videoModelSelect?.addEventListener("change", (event) => {
    state.videoModel = event.target.value;
    applyVideoModelDisplay();
    syncAttachmentMenu();
    trackEvent("video_model_selected", { model: state.videoModel });
  });
  elements.openrouterModel?.addEventListener("change", (event) => {
    const value = event.target.value;
    if (value.startsWith("video:")) {
      // Modelo de video elegido desde la lista de OpenRouter: se pasa al modo Video.
      state.videoModel = value.slice("video:".length);
      event.target.value = state.openrouterModel;
      if (elements.videoModelSelect) elements.videoModelSelect.value = state.videoModel;
      if (elements.videoModeToggle && !elements.videoModeToggle.checked) {
        elements.videoModeToggle.checked = true;
        elements.videoModeToggle.dispatchEvent(new Event("change", { bubbles: true }));
      } else {
        renderVideoModelOptions();
        applyVideoModelDisplay();
      }
      trackEvent("video_model_selected", { model: state.videoModel, from: "openrouter_list" });
      return;
    }
    state.openrouterModel = value;
    syncAttachmentMenu();
    trackEvent("openrouter_model_selected", { model: state.openrouterModel });
  });
  elements.openrouterShowAll?.addEventListener("change", (event) => {
    state.openrouterShowAll = event.target.checked;
    renderOpenRouterOptions();
  });
  elements.imageModeToggle?.addEventListener("change", (event) => {
    state.imageMode = event.target.checked;
    if (state.imageMode && state.videoMode) {
      state.videoMode = false;
      if (elements.videoModeToggle) elements.videoModeToggle.checked = false;
    }
    syncProviderCards();
    trackEvent("image_mode_toggled", { on: state.imageMode });
  });
  elements.videoModeToggle?.addEventListener("change", (event) => {
    state.videoMode = event.target.checked;
    if (state.videoMode && state.imageMode) {
      state.imageMode = false;
      if (elements.imageModeToggle) elements.imageModeToggle.checked = false;
    }
    syncProviderCards();
    syncAttachmentMenu();
    if (state.videoMode) loadVideoModels();
    trackEvent("video_mode_toggled", { on: state.videoMode });
  });
  elements.languageButtons.forEach((button) => {
    button.addEventListener("click", () => setLanguage(button.dataset.lang));
  });

  // El menú de tipo de tarea (Escribir/Investigar/…) se retiró del composer.
  // El código tolera su ausencia: el tipo por defecto (state.selectedTask)
  // sigue alimentando el system prompt. El listener solo se engancha si el
  // grid existe, por si se reactiva en el futuro.
  if (elements.taskGrid) {
    elements.taskGrid.addEventListener("click", (event) => {
      const moreButton = event.target.closest("#taskMoreButton");
      if (moreButton) {
        toggleTaskMoreMenu();
        return;
      }

      const button = event.target.closest("[data-task]");
      if (!button || !elements.taskGrid.contains(button)) return;
      updateTaskUI(button.dataset.task);
    });
  }

  // ---------------------------------------------------------------------------
  // GA4 — tracking declarativo (Tarea #2 del backlog)
  // ---------------------------------------------------------------------------
  // Estos listeners globales disparan eventos de analítica basándose en
  // atributos `data-*` del DOM. La ventaja de este enfoque: cuando se añadan
  // nuevos CTAs (Tarea #5 — hero split), demos (Tarea #7 — video) o formularios
  // de registro (Tarea #6 — "Reservar mi lugar"), bastará con añadir los
  // atributos al HTML; no habrá que tocar este JS.
  //
  // Atributos reconocidos:
  //   data-track-cta="primary"              → dispara `cta_primary_click`
  //   data-cta-source="google|email|..."    → parámetro `source` del evento
  //   data-cta-location="hero|dialog|..."   → parámetro `location` del evento
  //   data-track-event="demo_play"          → sobre un <video>: dispara en play
  //   data-track-event="signup_intent"      → sobre un <form>: dispara en submit
  //   data-track-event="<nombre>"           → sobre cualquier otro: dispara al click
  //   data-track-params='{"foo":"bar"}'     → parámetros adicionales (JSON)
  // ---------------------------------------------------------------------------
  const parseTrackParams = (el) => {
    const raw = el?.dataset?.trackParams;
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return (parsed && typeof parsed === "object") ? parsed : {};
    } catch (_err) {
      return {};
    }
  };

  // Click delegate — `cta_primary_click` y `data-track-event` sobre elementos
  // clickeables que no son <form> ni <video> (esos tienen handlers propios).
  document.addEventListener("click", (event) => {
    const cta = event.target.closest("[data-track-cta=\"primary\"]");
    if (cta) {
      trackEvent("cta_primary_click", {
        source: cta.dataset.ctaSource || cta.id || "unknown",
        location: cta.dataset.ctaLocation || "unknown",
        language: state.language,
        ...parseTrackParams(cta)
      });
    }
    const trackable = event.target.closest("[data-track-event]");
    if (trackable && !trackable.matches("form, video")) {
      trackEvent(trackable.dataset.trackEvent, {
        language: state.language,
        ...parseTrackParams(trackable)
      });
    }
  });

  // Submit delegate — `signup_intent` y cualquier otro form marcado.
  document.addEventListener("submit", (event) => {
    const form = event.target.closest("form[data-track-event]");
    if (!form) return;
    trackEvent(form.dataset.trackEvent, {
      form_id: form.id || "unknown",
      language: state.language,
      ...parseTrackParams(form)
    });
  }, true);

  // Play delegate — `demo_play` y cualquier otro <video> marcado. Captura en
  // fase bubbling es suficiente aquí (los <video> emiten `play` normalmente).
  document.addEventListener("play", (event) => {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement)) return;
    const eventName = video.dataset.trackEvent;
    if (!eventName) return;
    // Dispara una sola vez por video para no inflar con pause/resume.
    if (video.dataset.trackFired === "1") return;
    video.dataset.trackFired = "1";
    trackEvent(eventName, {
      video_src: video.currentSrc || video.src || "unknown",
      language: state.language,
      ...parseTrackParams(video)
    });
  }, true);
}

async function init() {
  if (EMAIL_ACCESS_ENABLED) elements.loginBox.classList.remove("email-off");
  localStorage.removeItem("nni_access_code");
  state.accessCode = "";
  elements.accessCodeInput.value = "";
  bindEvents();
  await loadProviders();
  setLanguage(state.language);
  updateTaskUI(state.selectedTask);
  resizePromptInput();
  setSessionState(null, translations[state.language].signedOut);
  renderAccount();
  await restoreEmailSession();

  // Deep link desde /precios.html: `?plan=lanzamiento|profesional_1|
  // profesional_2|profesional_3` abre automáticamente el diálogo de planes
  // para que el visitante no tenga que buscar el botón "Suscríbete aquí".
  // Si el usuario no está autenticado, el diálogo pedirá sesión primero, y
  // la flag preserva la intención entre pasos. Validamos contra una lista
  // blanca para evitar valores arbitrarios desde el query string.
  const planParam = new URLSearchParams(window.location.search).get("plan");
  const VALID_PLANS = new Set(["lanzamiento", "profesional_1", "profesional_2", "profesional_3", "familiar"]);
  if (planParam && VALID_PLANS.has(planParam)) {
    sessionStorage.setItem("allais_plan_intent", planParam);
    // Limpia el query string para no ensuciar refreshes posteriores.
    try {
      const clean = window.location.pathname + window.location.hash;
      window.history.replaceState(null, "", clean);
    } catch (_e) { /* silencio */ }
    trackEvent("plan_deeplink", { plan: planParam });
    // Da un ciclo al event loop para que billing.js termine de registrar
    // su API pública (publishPublicApi) antes de intentar abrir el diálogo.
    window.setTimeout(() => {
      if (window.AllAIsBilling?.openDialog) {
        window.AllAIsBilling.openDialog();
      }
    }, 60);
  } else if (!isAuthenticated() && !sessionStorage.getItem("allais_auth_prompted")) {
    sessionStorage.setItem("allais_auth_prompted", "1");
    openAuthDialog();
  }
}

// API mínima para el módulo de comparación multi-modelo (compare.js, Tarea #9).
// Le damos solo lo que necesita: ajustar el alto del textarea y reflejar la
// cuota que el backend devuelve tras una comparación.
window.AllAIsApp = {
  resizePrompt: () => resizePromptInput(),
  showFreeOffer: (container, quota) => maybeShowFreeOffer(container, quota),
  setQuota: (quota) => {
    if (!quota) return;
    state.quota = quota;
    renderQuota();
  },
  getLanguage: () => state.language
};

init();
