// Script de Google Ads para el reporte diario de AllAIs.
//
// Se pega en Google Ads → Herramientas → Acciones masivas → Scripts → (+) Nuevo script,
// se autoriza y se programa "Diariamente" a las 6:00. Cada mañana manda a AllAIs el
// gasto, impresiones, clics y conversiones de ayer por campaña. No cambia nada en la
// cuenta: solo lee.
//
// TOKEN debe ser igual a ADS_INGEST_TOKEN en functions/.env.

var URL = "https://allais.nni.ai/api/ads-ingest";
var TOKEN = "PEGA_AQUI_EL_TOKEN";

function main() {
  var account = AdsApp.currentAccount();
  var date = Utilities.formatDate(new Date(Date.now() - 24 * 60 * 60 * 1000), account.getTimeZone(), "yyyy-MM-dd");
  var rows = [];
  var result = AdsApp.search(
    "SELECT campaign.name, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions " +
    "FROM campaign WHERE segments.date DURING YESTERDAY AND metrics.impressions > 0"
  );
  while (result.hasNext()) {
    var r = result.next();
    rows.push({
      campaign: r.campaign.name,
      spend: Number(r.metrics.costMicros || 0) / 1000000,
      impressions: Number(r.metrics.impressions || 0),
      clicks: Number(r.metrics.clicks || 0),
      conversions: Number(r.metrics.conversions || 0)
    });
  }
  var response = UrlFetchApp.fetch(URL, {
    method: "post",
    contentType: "application/json",
    headers: { "x-ingest-token": TOKEN },
    payload: JSON.stringify({ source: "google_ads", date: date, account: account.getCustomerId(), rows: rows }),
    muteHttpExceptions: true
  });
  Logger.log("AllAIs " + date + ": " + rows.length + " campañas → " + response.getResponseCode() + " " + response.getContentText());
}
