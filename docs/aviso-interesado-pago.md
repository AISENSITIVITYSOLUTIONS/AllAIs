# Aviso a Felipe cuando alguien quiere pagar

Cuando alguien pulsa «pagar» un plan (Mercado Pago o PayPal), AllAIs crea la suscripción pendiente y, en ese mismo momento, avisa a Felipe para que lo contacte antes de que abandone el checkout:

> Aviso AllAIs: alguien quiere pagar su suscripción.
> Nombre: Ana López
> Correo: ana@example.com
> Plan: Plan Lanzamiento $99 MXN/mes (fundador)
> Detalle: Mercado Pago, 14-dic 23:18 (hora CDMX)
> Escríbele hoy para ayudarle a completar el pago.

Es el mismo mecanismo que el aviso «familia lista» de Decroly y el aviso de comprador de Z-IA: una plantilla de WhatsApp de utilidad, enviada por la API oficial de Meta desde un número de WhatsApp Business al WhatsApp personal de Felipe. Sin intermediarios. Además sale una copia por correo con el SMTP de las campañas, que ya está configurado.

Código: `functions/lead-alert.js` (pruebas en `functions/test/lead-alert.test.js`), llamado desde `billing.js` al crear la suscripción.

## Reglas
- Un aviso por usuario cada 6 h (`LEAD_ALERT_COOLDOWN_HOURS`), registrado en Firestore `leadAlerts/<uid>`.
- Las cuentas del dueño no avisan. Para probar con la tuya: `LEAD_ALERT_INCLUDE_OWNER=true`.
- Si WhatsApp o el correo fallan, o tardan más de 8 s, el checkout sigue normal; el error queda en el log de `billing`.
- El teléfono del cliente solo aparece si su cuenta lo tiene (con login de Google casi nunca): el contacto es su correo.

## Plantilla (WhatsApp Manager del número que envía)
Nombre `aviso_interesado_allais`, categoría **Utility**, idioma `es_MX`, variables con nombre:

```
Aviso AllAIs: alguien quiere pagar su suscripción.
Nombre: {{nombre}}
Correo: {{correo}}
Plan: {{plan}}
Detalle: {{detalle}}
Escríbele hoy para ayudarle a completar el pago.
```

Ejemplos: `Ana López` · `ana@example.com` · `Plan Lanzamiento $99 MXN/mes (fundador)` · `Mercado Pago, 14-dic 23:18 (hora CDMX)`.

## Encendido
En `functions/.env` (no se sube a GitHub):

```
AVISO_PAGO_WA=521XXXXXXXXXX
WA_PHONE_NUMBER_ID=<Phone number ID del número que envía>
WA_TOKEN=<token permanente de la app de Meta de ese número>
```

Luego `firebase deploy --only functions:billing --project allais-nni`. Sin estas variables solo sale el correo.

## Apagar
`LEAD_ALERT_ENABLED=false` y desplegar `billing`.
