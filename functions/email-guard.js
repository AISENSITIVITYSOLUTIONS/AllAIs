// Filtro de correos falsos o desechables.
//
// AllAIs solo deja entrar con correos verificados (Google o enlace al correo,
// ver verifyEmailUser en index.js) y la lista de espera pide confirmar con un
// enlace. Este módulo agrega la otra mitad: rechaza los dominios de correo
// temporal (Mailinator, 10minutemail, etc.), que sí reciben el enlace pero no
// pertenecen a una persona real, y los dominios reservados que nunca existen.

const DISPOSABLE_DOMAINS = new Set([
  "0-mail.com", "10minutemail.com", "10minutemail.net", "10minutemail.co.uk", "10minmail.com",
  "20minutemail.com", "33mail.com", "anonbox.net", "anonymbox.com", "armyspy.com",
  "binkmail.com", "bobmail.info", "burnermail.io", "byom.de", "chammy.info",
  "cool.fr.nf", "courriel.fr.nf", "cuvox.de", "dayrep.com", "deadaddress.com",
  "despam.it", "devnullmail.com", "discard.email", "discardmail.com", "discardmail.de",
  "dispostable.com", "dodgit.com", "dropmail.me", "dudmail.com", "e4ward.com",
  "einrot.com", "emailondeck.com", "emailfake.com", "emailtemporanea.com", "emailtemporanea.net",
  "emltmp.com", "fakeinbox.com", "fakemail.net", "fakemailgenerator.com", "filzmail.com",
  "fleckens.hu", "getairmail.com", "getnada.com", "gishpuppy.com", "guerrillamail.biz",
  "guerrillamail.com", "guerrillamail.de", "guerrillamail.info", "guerrillamail.net", "guerrillamail.org",
  "guerrillamailblock.com", "gustr.com", "harakirimail.com", "hmamail.com", "incognitomail.org",
  "inboxbear.com", "inboxkitten.com", "jetable.fr.nf", "jetable.org", "jourrapide.com",
  "kasmail.com", "kurzepost.de", "linshiyouxiang.net", "mail-temp.com", "mail.tm",
  "mailcatch.com", "maildrop.cc", "mailexpire.com", "mailforspam.com", "mailinator.com",
  "mailinator.net", "mailinator2.com", "mailnesia.com", "mailnull.com", "mailpoof.com",
  "mailsac.com", "mailslurp.com", "mailtemp.net", "mailtothis.com", "meltmail.com",
  "minutemail.com", "mintemail.com", "moakt.com", "mohmal.com", "monumentmail.com",
  "mt2015.com", "mvrht.com", "my10minutemail.com", "mytemp.email", "mytrashmail.com",
  "nada.email", "nomail.xl.cx", "nospam.ze.tc", "nowmymail.com", "objectmail.com",
  "one-time.email", "onewaymail.com", "owlymail.com", "proxymail.eu", "rcpt.at",
  "rhyta.com", "sharklasers.com", "shieldemail.com", "smashmail.de", "snkmail.com",
  "sogetthis.com", "spam4.me", "spambog.com", "spambox.us", "spamex.com",
  "spamgourmet.com", "spamhole.com", "spaml.com", "spammotel.com", "spamobox.com",
  "superrito.com", "suremail.info", "teleworm.us", "temp-mail.io", "temp-mail.org",
  "tempail.com", "tempemail.net", "tempinbox.com", "tempmail.com", "tempmail.dev",
  "tempmail.net", "tempmail.plus", "tempmailaddress.com", "tempmailo.com", "tempr.email",
  "temporary-mail.net", "temporarymail.com", "throwam.com", "throwawaymail.com", "tmail.ws",
  "tmailinator.com", "tmpmail.net", "tmpmail.org", "trash-mail.com", "trashmail.at",
  "trashmail.com", "trashmail.de", "trashmail.io", "trashmail.me", "trashmail.net",
  "trashmail.ws", "trashmailer.com", "trbvm.com", "veryrealemail.com", "vomoto.com",
  "wegwerfmail.de", "wegwerfmail.net", "wegwerfmail.org", "yopmail.com", "yopmail.fr",
  "yopmail.net", "zetmail.com", "zoemail.org", "1secmail.com", "1secmail.net",
  "1secmail.org", "emailnax.com", "fexpost.com", "fexbox.org", "inboxes.com",
  "luxusmail.org", "mailbox.in.ua", "mailpoof.net", "rambler.ua", "spamfree24.org",
  "tempmailer.com", "tmails.net", "tmpbox.net", "tmpeml.com", "vjuum.com",
  "wuuvo.com", "xojxe.com", "zeroe.ml", "cock.li", "dropjar.com", "grr.la",
  "pokemail.net", "spam.la", "spamavert.com", "mailinater.com", "guerrillamail.ws"
]);

// Dominios que por norma nunca reciben correo (RFC 2606 / 6761) y típicos de prueba.
const RESERVED_DOMAINS = new Set(["example.com", "example.net", "example.org", "test.com", "test.test", "invalid", "localhost", "email.com", "correo.com", "dominio.com", "asdf.com"]);
const RESERVED_TLDS = new Set(["test", "example", "invalid", "localhost", "local"]);

function domainOf(email) {
  const at = String(email || "").lastIndexOf("@");
  return at < 0 ? "" : String(email).slice(at + 1).trim().toLowerCase().replace(/\.$/, "");
}

// true si el dominio (o uno de sus dominios padre) está en la lista.
function inSet(domain, set) {
  const parts = domain.split(".");
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (set.has(parts.slice(i).join("."))) return true;
  }
  return false;
}

/**
 * Revisa un correo. Devuelve { ok: true } o { ok: false, reason } con
 * reason = "invalid" | "disposable" | "reserved".
 */
function checkEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) return { ok: false, reason: "invalid" };
  const domain = domainOf(email);
  const tld = domain.split(".").pop();
  if (RESERVED_TLDS.has(tld) || inSet(domain, RESERVED_DOMAINS) || RESERVED_DOMAINS.has(domain)) return { ok: false, reason: "reserved" };
  if (inSet(domain, DISPOSABLE_DOMAINS)) return { ok: false, reason: "disposable" };
  return { ok: true };
}

const MESSAGES = {
  invalid: "Escribe un correo válido.",
  disposable: "No aceptamos correos temporales o desechables. Usa tu correo personal o de trabajo.",
  reserved: "Ese correo no existe. Usa tu correo personal o de trabajo."
};

module.exports = { checkEmail, domainOf, MESSAGES, DISPOSABLE_DOMAINS };
