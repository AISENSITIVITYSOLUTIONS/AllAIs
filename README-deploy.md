# Publicación de AllAIs

El sitio se publica a mano, desde la computadora de Felipe. Fusionar un pull
request **no** publica nada.

Antes de publicar, revisa si `main` trae cambios de `functions/` sin desplegar.
`firebase.json` usa `pinTag`, así que `firebase deploy --only hosting` también
puede volver a desplegar `api` y `billing`. Si el cambio incluye funciones
nuevas, despliégalas en el mismo comando.

## Alta opcional, para publicar desde GitHub (una sola vez)

1. Entra a la [consola de Firebase](https://console.firebase.google.com/project/allais-nni/settings/serviceaccounts/adminsdk)
   con la cuenta `fdealbam@nni.ai` → **Configuración del proyecto** →
   **Cuentas de servicio** → **Generar nueva clave privada**. Se descarga un
   archivo `.json`.
2. En GitHub, ve a **Settings → Secrets and variables → Actions →
   New repository secret**.
3. Nombre: `FIREBASE_SERVICE_ACCOUNT_ALLAIS_NNI`. Valor: el contenido completo
   del `.json`, tal cual. Guarda.
4. Borra el `.json` de tu equipo; ya no hace falta y es una credencial.

Desde ese momento funciona **Actions → Desplegar a Firebase Hosting → Run
workflow**. Sin el secreto, falla por falta de credenciales.

## Publicar a mano

El camino de siempre:

```powershell
cd "H:\Telegram Desktop\0 NNI issues\App interfase AllIAs\nni-ai-platform"
git checkout main
git pull
firebase deploy --only hosting
```

## Qué no cubre

- **Funciones** (`functions/`): se despliegan aparte con
  `firebase deploy --only functions`. Se dejaron fuera a propósito, porque
  tocan cobros y conviene publicarlas a conciencia.
- **Secretos de las funciones**: no cambian con esto.
