<div align="center">

![version](https://img.shields.io/badge/version-0.2.39-blue?style=for-the-badge&logo=github)

</div>

# Wavyn - Moderation

Aplicación de Windows para los moderadores de los directos de Twitch, Kick y YouTube, con el diseño de Wavyn - APP.

- **Cuentas**: se conecta Twitch, Kick o YouTube y, desde el perfil, las demás. Todas forman un perfil, guardado en el
  equipo como el resto (canales elegidos, canales de Kick guardados, grupos y ajustes): no se sincroniza entre equipos.
  Solo el historial se comparte, en `server-backend`. Lo que había en `server-backend` hasta la 0.2.34 se trae una vez, al abrir la aplicación.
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
  todo también con las flechas del teclado, y se añaden y se quitan menos el vídeo y el chat. El diseño se guarda en la
  aplicación, uno para ventanas anchas y otro para estrechas.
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
| Pausa publicitaria (solo en tu canal) | Sí | Sí (de 7 a 90 s) | No |

La **actividad** empieza al abrir la página, no hay historial:

| Actividad                         | Twitch                        | Kick                |
| --------------------------------- | ----------------------------- | ------------------- |
| Seguidores nuevos                 | Sí (permiso `moderator:read:followers`) | Sí        |
| Suscripciones, regalos, raids, bits, anuncios | Sí                | No                  |

El **historial** de moderación dice quién ha hecho qué: en Twitch, todas las acciones; en Kick, los baneos, los timeouts y
los mensajes borrados desde aquí. Se guarda 90 días en `server-backend` y lo ven todos los moderadores del canal: lo
envía la aplicación de cada moderador que tenga la página abierta y también Wavyn - APP, la de quien emite (se puede
desactivar en sus ajustes), así que no se pierde aunque no haya ningún moderador conectado. Se queda una copia en el
equipo, que se ve si el servidor no responde. Sirve para consultar, no como prueba.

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

## Desarrollo

1. `pnpm install`
2. `pnpm desktop:dev`: la interfaz desde Vite (5194, con recarga en caliente) y la aplicación de Rust (`desktop/`) en
   http://localhost:5190, que sirve la página y la API. Se vuelve a compilar al cambiar `desktop/src`.

Con `WAVYN_BACKEND_URL=http://localhost:5200` usa el `server-backend` local en vez del publicado. Los datos están en
`%APPDATA%\Wavyn-Moderation`.

Para el instalador: `pnpm desktop:package` (en `release/`). `pnpm desktop:dist` publica una versión: integra `dev` en
`main`, sube el instalador por SFTP y avisa a las aplicaciones abiertas (variables en `.env`: `WAVYN_APP_GITHUB_TOKEN`,
`WAVYN_APP_SFTP_*`, `WAVYN_MODERATION_SFTP_DIRECTORY`, `REDIS_WS_URL` y `REDIS_TOKEN`).

## Cómo funciona

- **Aplicación** (`desktop/`, Rust): una ventana con la página (WebView2), el icono de la bandeja y las actualizaciones.
  Sirve en `localhost:5190` la interfaz (`src/`, una SPA de React Router) y la API (`/api`, `desktop/src/server`), con las
  mismas rutas y respuestas que tenía la web.
- **Cuentas**: el inicio de sesión es el OAuth de `server-backend` (`origin=wavyn-moderation`), que vuelve a
  `localhost:5190/api/{plataforma}/oauth/callback` con los tokens. Se guardan en la aplicación (SQLite) y se renuevan con
  el backend; no llegan a la página.
- **Datos** (perfil, canales elegidos, canales de Kick guardados, grupos y ajustes): en la base de datos de la aplicación
  (`desktop/src/server/store.rs`). La primera vez se trae lo que había en `server-backend`. El historial está en
  `server-backend` (`/wavyn-moderation/moderation-log`, `backend.rs`), con una copia en la aplicación.
- **Kick**: la API de su web (buscar canales, saber si eres moderador, la ficha del usuario) se consulta desde el equipo
  del moderador.
- **Chat de Twitch**: la página lo lee por IRC, sin cuenta; AutoMod, los seguidores nuevos y las acciones de moderación,
  por EventSub.
- **Chat de Kick**: solo llega por webhook. `server-backend` lo recibe y lo publica en Redis mientras haya una página
  abierta que lo pida.
- **Chat de YouTube**: se consulta cada 10 segundos. Cada consulta gasta 5 de las 10.000 unidades diarias que YouTube da
  a toda la aplicación: unas 5 horas y media de chat al día entre todos los usuarios. Con la pestaña oculta o el chat
  desactivado no se consulta. Sin directo, se comprueba cada minuto si ha empezado.

## Versiones

Se trabaja en la rama `dev`; `pnpm desktop:dist` la pasa a `main` al publicar una versión. Con cada push, GitHub Actions (`auto-version-bump.yml`) sube la versión según los mensajes de
los commits, actualiza `package.json`, `CHANGELOG.json` y este README, y crea la etiqueta y la release:

| Mensaje del commit                             | Versión |
| ---------------------------------------------- | ------- |
| `feat!`, `fix!`, `BREAKING CHANGE`, `major:`   | MAJOR   |
| `feat:`, `feature:`, `add:`, `new:`            | MINOR   |
| Los demás (también `feat(ámbito):`)            | PATCH   |

Al abrir el proyecto en VS Code, el monitor de versiones hace pull de cada versión nueva.

## Licencia

[GPL-3.0](LICENSE). El nombre y el logo de Wavyn, y las imágenes y marcas de otras plataformas (los bits de Twitch
y las insignias de Kick, por ejemplo), no están incluidos: son de sus dueños.
