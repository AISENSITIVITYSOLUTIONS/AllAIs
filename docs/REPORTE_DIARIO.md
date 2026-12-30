# Reporte diario por correo

La función `dailyReport` (Cloud Scheduler, 8:00 hora de Ciudad de México) envía cada mañana un correo con:

- **Ayer:** visitas, personas distintas con sesión, cuentas nuevas (con ciudad), consultas a los modelos, suscripciones nuevas (pagadas o en prueba), intentos de pago sin terminar, países y método de acceso.
- **Conteo general:** visitas acumuladas, cuentas registradas, suscripciones activas por plan y por estado, lugares de Precio fundador, visitas de los últimos 7 días.
- **Pauta:** Meta Ads, Google Ads y LinkedIn Ads (gasto, impresiones y clics de ayer y del mes en curso, por campaña).
- **Redes:** posts de Facebook e Instagram de los últimos 7 días con me gusta, comentarios y los comentarios más recientes.

Usa las mismas reglas que `/admin.html`: no cuentan las visitas ni el consumo de `REPORT_EXCLUDED_EMAILS` (functions/admins.js).

## Variables (functions/.env)

| Variable | Para qué | Obligatoria |
|---|---|---|
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` | Correo saliente (las mismas de las campañas) | Sí |
| `DAILY_REPORT_TO` | Destinatarios separados por comas. Por defecto: fdealbam@gmail.com y aeelenmirandagtz@gmail.com | No |
| `META_ACCESS_TOKEN` | Token de usuario del sistema de Meta Business con `ads_read`, `pages_read_engagement`, `pages_read_user_content`, `instagram_basic`, `instagram_manage_comments` | Para Meta |
| `META_AD_ACCOUNT_ID` | Cuenta publicitaria (número de `act_…`) | Para Meta Ads |
| `META_PAGE_ID` | ID de la página de Facebook de AllAIs | Para posts de Facebook |
| `META_PAGE_TOKEN` | Token de la página, si el de sistema no basta | No |
| `META_IG_USER_ID` | Opcional: sin él se usa el Instagram ligado a `META_PAGE_ID` | No |
| `ADS_INGEST_TOKEN` | Token largo (32+ caracteres) que comparte el script de Google Ads (`scripts/google-ads-reporte.js`) | Para Google Ads (sin costo) |
| `WINDSOR_API_KEY` | Opcional, alternativa de pago: API de Windsor.ai con Google Ads y LinkedIn Ads conectados | No |

Cada fuente es independiente: si falta una credencial o un token vence, esa sección dice qué falta y el correo se envía igual.

## Google Ads sin costo

En Google Ads (cuenta 186-380-2613) → Herramientas → Acciones masivas → Scripts → (+), pega `scripts/google-ads-reporte.js`, pon el mismo token que `ADS_INGEST_TOKEN`, autoriza y prográmalo diario a las 6:00. Cada mañana manda las cifras de ayer a `/api/ads-ingest` (colección `adsDaily`).

LinkedIn Ads solo aparece en el correo cuando hay `WINDSOR_API_KEY`.

## Deploy

```
firebase deploy --only "functions:api,functions:dailyReport,hosting"
```

La primera vez, Firebase activa Cloud Scheduler en el proyecto (pide confirmación).

## Probar

Un administrador con sesión puede recibir el reporte al momento, solo en su propio correo:

```
POST /api/admin/daily-report   (con el token de sesión, como /api/admin/stats)
```

O en Google Cloud Console → Cloud Scheduler → `firebase-schedule-dailyReport-us-central1` → **Forzar ejecución** (este sí envía a todos los destinatarios).
