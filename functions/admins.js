// Administradores de AllAIs.
//
// Los correos de OWNER_EMAILS siempre son administradores, sin depender de la
// configuración del entorno: así un .env mal guardado o una variable sobrescrita
// en Cloud Run no deja al dueño sin acceso. ADMIN_EMAILS solo agrega correos.

const OWNER_EMAILS = ["fdealbam@nni.ai", "fdealbam@gmail.com", "aeelenmirandagtz@gmail.com", "murrieta.filipo@gmail.com"];

function adminEmails(env = process.env) {
  const extra = String(env.ADMIN_EMAILS || "")
    .split(/[\s,;]+/)
    .map((item) => item.replace(/[^a-z0-9@._+-]/gi, "").trim().toLowerCase())
    .filter(Boolean);
  return [...new Set([...OWNER_EMAILS, ...extra])];
}

function isAdminEmail(email, env = process.env) {
  if (!email) return false;
  return adminEmails(env).includes(String(email).trim().toLowerCase());
}

// Correos que no cuentan en el reporte de visitas del panel /admin.html: son las
// cuentas del dueño, que entra a probar la app y distorsiona las cifras. Siguen
// siendo administradores; solo se omiten sus visitas y su consumo del reporte.
// REPORT_EXCLUDED_EMAILS en el entorno agrega más correos a esta lista.
const REPORT_EXCLUDED_EMAILS = ["fdealbam@gmail.com", "fdealbam@nni.ai"];

function cleanEmailList(value) {
  return String(value || "")
    .split(/[\s,;]+/)
    .map((item) => item.replace(/[^a-z0-9@._+-]/gi, "").trim().toLowerCase())
    .filter(Boolean);
}

function reportExcludedEmails(env = process.env) {
  return [...new Set([...REPORT_EXCLUDED_EMAILS, ...cleanEmailList(env.REPORT_EXCLUDED_EMAILS)])];
}

function isExcludedFromReport(email, env = process.env) {
  if (!email) return false;
  return reportExcludedEmails(env).includes(String(email).trim().toLowerCase());
}

module.exports = { OWNER_EMAILS, adminEmails, isAdminEmail, REPORT_EXCLUDED_EMAILS, reportExcludedEmails, isExcludedFromReport };
