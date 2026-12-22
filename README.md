<div align="center">

[![pull-request](https://img.shields.io/badge/Pull_Request-Deploy_to_Production-green?style=for-the-badge&logo=github)](https://github.com/XtoManuel/Wavyn-Moderation/compare/main...XtoManuel:Wavyn-Moderation:dev?quick_pull=1&title=Deploy%20to%20Production&body=Deploy%20current%20version%20to%20production)

</div>

<div align="center">

![version](https://img.shields.io/badge/version-0.2.28-blue?style=for-the-badge&logo=github)

</div>

# Wavyn - Moderation

Moderación de los directos de Twitch, Kick y YouTube desde el navegador, con el diseño de Wavyn - APP.

- **Inicio de sesión** con Google, Twitch, Kick o YouTube. Con la sesión iniciada se vinculan las demás cuentas al mismo
  perfil, y se puede entrar con cualquiera de ellas.
- **Canales que moderas**: se listan en el perfil (`/profile`) y se elige uno de cada plataforma en el Multi Chat.
  Twitch los da solos; Kick no da la lista, así que se añaden una vez, con un buscador, y quedan guardados. Antes se
  comprueba que eres moderador, con la API de la web de Kick, que no está documentada: si no responde, solo se encuentra
  el nombre exacto y el canal no se añade. YouTube no permite saber si eres moderador de un canal: su chat es siempre el
  de tu cuenta.
- **En directo**: el inicio muestra los canales que moderas, y el tuyo, cuando están en directo; un grupo es una sola tarjeta.
  Debajo están todos, en directo o no, en tres secciones: grupos, Twitch y Kick. Cada uno abre su página de moderación.
- **Página de moderación** (`/moderate/…`): el vídeo (siempre 16:9), el chat, la actividad, el historial, AutoMod, los modos del chat y las recompensas, en módulos que
  llenan la ventana sin desplazarla. Con el candado de la barra superior abierto se arrastran por su título: entre dos, a un
  borde de la página o a un lado de otro hacen una fila o una columna nueva. Cambian de tamaño por el hueco que los separa,
  todo también con las flechas del teclado, y se añaden y se quitan menos el vídeo y el chat. El diseño se guarda en el
  navegador, uno para ventanas anchas y otro para estrechas.
- **Grupos**: en el perfil, unen los canales de una misma persona en varias plataformas, uno de cada una.
- **Multi Chat** (`/panel`): los chats juntos, con baneos, timeouts, advertencias, borrado, AutoMod, mensajes fijados,
  respuestas y envío.

| Acción                  | Twitch | Kick | YouTube |
| ----------------------- | ------ | ---- | ------- |
| Borrar mensajes         | Sí     | Sí   | Sí      |
| Banear y timeout        | Sí     | Sí   | No      |
| Advertir, AutoMod, fijar | Sí     | No   | No      |
| Responder               | Sí     | Sí   | Mención |
| Escribir                | Sí     | Sí   | No      |

La **actividad** empieza al abrir la página, no hay historial:

| Actividad                         | Twitch                        | Kick                |
| --------------------------------- | ----------------------------- | ------------------- |
| Seguidores nuevos                 | Sí (permiso `moderator:read:followers`) | Sí        |
| Suscripciones, regalos, raids, bits, anuncios | Sí                | No                  |

El **historial** de moderación dice quién ha hecho qué: en Twitch, todas las acciones; en Kick, los baneos, los timeouts y
los mensajes borrados desde aquí. Lo que pasa mientras algún moderador tiene la página abierta se guarda 90 días en
`moderationLog` y lo ven todos los moderadores del canal. Lo envía el navegador de cada uno, así que sirve para consultar,
no como prueba.

Los **modos del chat** (lento, seguidores, suscriptores, emotes, mensajes únicos y escudo) se cambian en Twitch. La API de
Kick no deja verlos ni cambiarlos: en un grupo con los dos, se abre su chat.

Al pulsar un nombre del chat se abre la **ficha del usuario**: cuándo creó la cuenta (Twitch), desde cuándo sigue el canal,
sus sanciones guardadas y lo que ha escrito desde que se abrió la página. En Kick los datos salen de la API de su web, que
no está documentada.

Las **recompensas** no se pueden aceptar ni rechazar desde aquí: las API de Twitch y Kick solo lo permiten con la cuenta del
dueño del canal y con las creadas por la propia aplicación. Se abre en una ventana la cola de Twitch o la de Kick,
y debajo está el historial de las reclamadas, guardado como el de moderación: en Kick, todas, con su nombre y si se han
aceptado o rechazado; en Twitch también, pero solo en tu propio canal (permiso `channel:read:redemptions`): en los demás,
Twitch solo deja ver las que llevan un mensaje, sin su nombre.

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
  son de Better Auth; `identity` guarda el nombre y la imagen de cada cuenta, y `channels`, los canales elegidos, los
  añadidos a la lista y los grupos.
- **Chat de Twitch**: el navegador lo lee por IRC, sin cuenta; AutoMod, los
  seguidores nuevos y las acciones de moderación, por EventSub.
- **Chat de Kick**: solo llega por webhook. `server-backend` lo recibe y lo publica en Redis mientras haya una página
  abierta que lo pida.
- **Chat de YouTube**: se consulta cada 10 segundos. Cada consulta gasta 5 de las 10.000 unidades diarias que YouTube da
  a toda la aplicación: unas 5 horas y media de chat al día entre todos los usuarios. Con la pestaña oculta o el chat
  desactivado no se consulta. Sin directo, se comprueba cada minuto si ha empezado.

## Versiones

Se trabaja en la rama `dev`; el botón de arriba abre la pull request que la pasa a `main` (producción). Con cada push, GitHub Actions (`auto-version-bump.yml`) sube la versión según los mensajes de
los commits, actualiza `package.json`, `CHANGELOG.json` y este README, y crea la etiqueta y la release:

| Mensaje del commit                             | Versión |
| ---------------------------------------------- | ------- |
| `feat!`, `fix!`, `BREAKING CHANGE`, `major:`   | MAJOR   |
| `feat:`, `feature:`, `add:`, `new:`            | MINOR   |
| Los demás (también `feat(ámbito):`)            | PATCH   |

Al abrir el proyecto en VS Code, el monitor de versiones hace pull de cada versión nueva.
