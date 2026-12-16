<div align="center">

[![pull-request](https://img.shields.io/badge/Pull_Request-Deploy_to_Production-green?style=for-the-badge&logo=github)](https://github.com/XtoManuel/Wavyn-Web/compare/main...XtoManuel:Wavyn-Web:dev?quick_pull=1&title=Deploy%20to%20Production&body=Deploy%20current%20version%20to%20production)

</div>

<div align="center">

![version](https://img.shields.io/badge/version-0.2.1-blue?style=for-the-badge&logo=github)

</div>

# Wavyn - Web

Moderación de los directos de Twitch, Kick y YouTube desde el navegador, con el diseño de Wavyn - APP.

- **Inicio de sesión** con Google, Twitch, Kick o YouTube. Con la sesión iniciada se vinculan las demás cuentas al mismo
  perfil, y se puede entrar con cualquiera de ellas.
- **Canales que moderas**: se elige uno en cada plataforma. Twitch los lista solos; Kick y YouTube no permiten saber en
  cuáles eres moderador, así que se añaden una vez y quedan guardados.
- **Multi Chat** (`/panel`): los chats juntos, con baneos, timeouts, advertencias, borrado, AutoMod, mensajes fijados,
  respuestas y envío.

| Acción                  | Twitch | Kick | YouTube |
| ----------------------- | ------ | ---- | ------- |
| Borrar mensajes         | Sí     | Sí   | Sí      |
| Banear y timeout        | Sí     | Sí   | No      |
| Advertir, AutoMod, fijar | Sí     | No   | No      |
| Responder               | Sí     | Sí   | Mención |
| Escribir                | Sí     | Sí   | No      |

## Puesta en marcha

1. `pnpm install`
2. Copia `.env.example` a `.env` y rellénalo (las credenciales de Infisical son las de la ruleta).
3. Registra las direcciones de vuelta en las aplicaciones de OAuth (abajo).
4. `pnpm dev` abre http://localhost:5190.

| Aplicación | Direcciones de vuelta (delante, el valor de `BETTER_AUTH_URL`)              |
| ---------- | --------------------------------------------------------------------------- |
| Twitch     | `/api/auth/callback/twitch`                                                 |
| Kick       | `/api/auth/callback/kick`                                                   |
| Google     | `/api/auth/callback/google` y `/api/auth/callback/youtube`                  |

Cada dirección desde la que se abra la web (la local y la publicada) necesita las suyas.

Para publicarla: `pnpm build` y `pnpm start`, con las mismas variables de entorno y la dirección pública en
`BETTER_AUTH_URL`.

## Cómo funciona

- **Cuentas**: las lleva [Better Auth](https://better-auth.com) dentro de esta web (`src/.server/auth.ts`). Los tokens se
  guardan cifrados con `BETTER_AUTH_SECRET` y no llegan al navegador: de Better Auth solo se publica la ruta de vuelta.
- **Base de datos**: `wavynWeb`, en el mismo servidor que la de la ruleta. `user`, `account`, `session` y `verification`
  son de Better Auth; `identity` guarda el nombre y la imagen de cada cuenta, y `channels`, los canales elegidos y los
  añadidos a la lista.
- **Chat de Twitch**: el navegador lo lee por IRC, sin cuenta; AutoMod, por EventSub.
- **Chat de Kick**: solo llega por webhook. `server-backend` lo recibe y lo publica en Redis mientras haya una página
  abierta que lo pida.
- **Chat de YouTube**: se consulta cada 10 segundos. Cada consulta gasta 5 de las 10.000 unidades diarias que YouTube da
  a toda la aplicación: unas 5 horas y media de chat al día entre todos los usuarios. Con la pestaña oculta o el chat
  desactivado no se consulta. Sin directo, se comprueba cada minuto si el canal ha empezado (2 unidades).

## Versiones

Se trabaja en la rama `dev`; el botón de arriba abre la pull request que la pasa a `main` (producción). Con cada push, GitHub Actions (`auto-version-bump.yml`) sube la versión según los mensajes de
los commits, actualiza `package.json`, `CHANGELOG.json` y este README, y crea la etiqueta y la release:

| Mensaje del commit                             | Versión |
| ---------------------------------------------- | ------- |
| `feat!`, `fix!`, `BREAKING CHANGE`, `major:`   | MAJOR   |
| `feat:`, `feature:`, `add:`, `new:`            | MINOR   |
| Los demás (también `feat(ámbito):`)            | PATCH   |

Al abrir el proyecto en VS Code, el monitor de versiones hace pull de cada versión nueva.
