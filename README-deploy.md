# Publicación de AllAIs

El sitio se publica solo: cada vez que algo entra a `main` y toca `public/` o
`firebase.json`, GitHub Actions despliega Firebase Hosting del proyecto
`allais-nni`. El avance se ve en la pestaña **Actions** del repositorio.

## Alta (una sola vez)

1. Entra a la [consola de Firebase](https://console.firebase.google.com/project/allais-nni/settings/serviceaccounts/adminsdk)
   con la cuenta `fdealbam@nni.ai` → **Configuración del proyecto** →
   **Cuentas de servicio** → **Generar nueva clave privada**. Se descarga un
   archivo `.json`.
2. En GitHub, ve a **Settings → Secrets and variables → Actions →
   New repository secret**.
3. Nombre: `FIREBASE_SERVICE_ACCOUNT_ALLAIS_NNI`. Valor: el contenido completo
   del `.json`, tal cual. Guarda.
4. Borra el `.json` de tu equipo; ya no hace falta y es una credencial.

Desde ese momento, fusionar un pull request publica el sitio.

## Publicar a mano

Sigue funcionando el camino de siempre, por si quieres publicar sin pasar por
GitHub:

```powershell
cd "H:\Telegram Desktop\0 NNI issues\App interfase AllIAs\nni-ai-platform"
git checkout main
git pull
firebase deploy --only hosting
```

También puedes lanzar el despliegue desde **Actions → Desplegar a Firebase
Hosting → Run workflow**, sin tocar la terminal.

## Qué no cubre

- **Funciones** (`functions/`): se despliegan aparte con
  `firebase deploy --only functions`. Se dejaron fuera a propósito, porque
  tocan cobros y conviene publicarlas a conciencia.
- **Secretos de las funciones**: no cambian con esto.
