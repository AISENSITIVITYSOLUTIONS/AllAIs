// Acceso de AllAIs por enlace al correo (Firebase Authentication, inicio de sesión sin contraseña).
// La configuración web se obtiene de Firebase Hosting (/__/firebase/init.json), así que no hay claves en el código.
const SDK = "https://www.gstatic.com/firebasejs/10.14.1";
const EMAIL_KEY = "allais_email_for_signin";
// Dominios de Firebase Hosting de AllAIs que pueden atender el inicio de sesión.
const OWN_AUTH_DOMAINS = new Set(["allais.nni.ai", "allais-nni.web.app"]);

let authApi = null;
let auth = null;
let readyPromise = null;
let appCheckApi = null;
let appCheck = null;

function ready() {
  if (!readyPromise) {
    readyPromise = (async () => {
      const response = await fetch("/__/firebase/init.json");
      if (!response.ok) throw new Error("firebase-config-unavailable");
      const config = await response.json();
      // El inicio con Google ocurre en el mismo dominio de la página. Si se usara
      // allais-nni.firebaseapp.com, Safari y los navegadores internos (WhatsApp,
      // Instagram) aíslan su almacenamiento y la redirección falla con
      // "missing initial state". Firebase Hosting sirve /__/auth/handler en
      // todos sus dominios, así que basta con apuntar authDomain a este.
      if (OWN_AUTH_DOMAINS.has(window.location.hostname)) config.authDomain = window.location.hostname;
      const appModule = await import(`${SDK}/firebase-app.js`);
      authApi = await import(`${SDK}/firebase-auth.js`);
      const app = appModule.initializeApp(config);
      auth = authApi.getAuth(app);
      // App Check (reCAPTCHA v3): solo si el servidor publica una clave de sitio.
      try {
        const settings = await fetch("/api/config").then((r) => (r.ok ? r.json() : {}));
        if (settings.appCheckSiteKey) {
          appCheckApi = await import(`${SDK}/firebase-app-check.js`);
          appCheck = appCheckApi.initializeAppCheck(app, {
            provider: new appCheckApi.ReCaptchaV3Provider(settings.appCheckSiteKey),
            isTokenAutoRefreshEnabled: true
          });
        }
      } catch (error) {
        console.warn("AllAIs App Check", error);
      }
      await authApi.setPersistence(auth, authApi.browserLocalPersistence);
      // Si el inicio con Google usó redirección (navegadores que bloquean ventanas), se completa aquí.
      await authApi.getRedirectResult(auth).catch(() => null);
      return auth;
    })();
  }
  return readyPromise;
}

window.AllAIsAuth = {
  // continuePath: página a la que vuelve el enlace (por defecto la app). La lista
  // de espera de precios.html usa "/precios.html?wl=1" para confirmar el correo.
  async sendLink(email, language, continuePath) {
    await ready();
    auth.languageCode = language || "es";
    const back = continuePath || "/?acceso=1";
    const joiner = back.includes("?") ? "&" : "?";
    await authApi.sendSignInLinkToEmail(auth, email, {
      // El correo viaja en el enlace para no pedirlo otra vez si se abre en otro navegador o dentro de la app de Gmail.
      url: `${window.location.origin}${back}${joiner}e=${encodeURIComponent(email)}`,
      handleCodeInApp: true
    });
    localStorage.setItem(EMAIL_KEY, email);
  },

  // Inicio de sesión con Google: ventana emergente y, si el navegador la bloquea, redirección.
  async signInWithGoogle(language) {
    await ready();
    auth.languageCode = language || "es";
    const provider = new authApi.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    try {
      const credential = await authApi.signInWithPopup(auth, provider);
      return credential.user;
    } catch (error) {
      const code = error?.code || "";
      if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") {
        await authApi.signInWithRedirect(auth, provider);
        return null;
      }
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return null;
      throw error;
    }
  },

  async completeLinkIfPresent(askEmail) {
    await ready();
    if (!authApi.isSignInWithEmailLink(auth, window.location.href)) return null;
    const params = new URLSearchParams(window.location.search);
    let email = localStorage.getItem(EMAIL_KEY) || String(params.get("e") || "").trim().toLowerCase();
    if (!email) email = String((await askEmail()) || "").trim().toLowerCase();
    if (!email) return null;
    const credential = await authApi.signInWithEmailLink(auth, email, window.location.href);
    localStorage.removeItem(EMAIL_KEY);
    window.history.replaceState(null, "", window.location.pathname);
    return credential.user;
  },

  async currentUser() {
    await ready();
    await auth.authStateReady();
    return auth.currentUser;
  },

  async idToken() {
    const user = await this.currentUser();
    return user ? user.getIdToken() : "";
  },

  async appCheckToken() {
    try {
      await ready();
      if (!appCheck) return "";
      const result = await appCheckApi.getToken(appCheck, false);
      return result.token || "";
    } catch {
      return "";
    }
  },

  async signOut() {
    await ready();
    await authApi.signOut(auth);
  }
};
