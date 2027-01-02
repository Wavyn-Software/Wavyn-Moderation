<div align="center">

<a href="../../README.md"><img src="flags/en.svg" height="28" alt="English"></a> <a href="README.es.md"><img src="flags/es-active.svg" height="28" alt="Español"></a>

<img src="../../public/icon.png" alt="Logo de Wavyn - Moderation" width="112">

# Wavyn - Moderation

Modera los canales de otros streamers de Twitch, Kick y YouTube desde una sola ventana.

[![version](https://img.shields.io/badge/version-0.12.0-blue?style=for-the-badge&logo=github)](https://bcknd.xtomanuel.dev/wavyn-moderation/download)
[![Licencia: GPL-3.0](https://img.shields.io/badge/licencia-GPL--3.0-green?style=for-the-badge)](../../LICENSE)

[![Descargar para Windows](https://img.shields.io/badge/Descargar_para_Windows-3978f6?style=for-the-badge&logo=data:image/svg%2bxml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAyNCAyNCcgZmlsbD0nI2ZmZic%2BPHBhdGggZD0nTTAgMGgxMXYxMUgwek0xMyAwaDExdjExSDEzek0wIDEzaDExdjExSDB6TTEzIDEzaDExdjExSDEzeicvPjwvc3ZnPg%3D%3D&logoColor=white)](https://bcknd.xtomanuel.dev/wavyn-moderation/download)
[![Cambios de cada versión](https://img.shields.io/badge/Cambios_de_cada_versi%C3%B3n-30363d?style=for-the-badge&logo=keepachangelog&logoColor=white)](https://github.com/Wavyn-Software/Wavyn-Moderation/releases)
[![Informar de un problema](https://img.shields.io/badge/Informar_de_un_problema-c93c37?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Wavyn-Software/Wavyn-Moderation/issues)

</div>

## Qué hace

-   **Tus canales, a la vista**: el inicio enseña los que moderas y cuáles están en directo.
-   **Todo el directo en una ventana**: el vídeo, el chat, la actividad, el historial, AutoMod, los modos del chat y las
  recompensas, en módulos que puedes mover, cambiar de tamaño y quitar.
-   **El directo te acompaña**: al pasar a otra página de la aplicación, el vídeo sigue en una ventana pequeña que puedes mover,
  hasta que la cierras o abres otro.
-   **Varias plataformas a la vez**: el Multi Chat junta los chats, y un grupo une los canales de una misma persona.
-   **Historial compartido**: todos los moderadores del canal ven quién ha hecho qué, durante 90 días.
-   **Ficha del usuario**: al pulsar un nombre del chat ves sus sanciones, lo que ha escrito y desde cuándo sigue el canal.

¿Eres quien emite? Tu aplicación es [Wavyn - APP](https://github.com/Wavyn-Software/Wavyn-APP).

## Empezar

1. [Descarga el instalador](https://bcknd.xtomanuel.dev/wavyn-moderation/download) y ábrelo.
2. Inicia sesión con Twitch, Kick o YouTube. Las demás cuentas se añaden desde el perfil.
3. Elige un canal. Los de Twitch salen solos; los de Kick se añaden una vez, con el buscador del perfil.

Para recolocar los módulos de un canal, abre el candado de la barra superior y arrástralos por su título.

## Qué permite cada plataforma

| Acción | Twitch | Kick | YouTube |
| --- | --- | --- | --- |
| Leer el chat | Sí | Sí | Solo el de tu canal |
| Escribir | Sí | Sí | No |
| Responder | Sí | Sí | Mención |
| Borrar mensajes | Sí | Sí | Sí |
| Banear y timeout | Sí | Sí | No |
| Advertir, AutoMod y fijar | Sí | No | No |
| Modos del chat | Sí | No | No |
| Seguidores nuevos | Sí | Sí | No |
| Suscripciones, regalos, raids, bits y anuncios | Sí | No | No |
| Pausa publicitaria (solo en tu canal) | Sí | Sí, de 7 a 90 s | No |

Son límites de las API de cada plataforma. Algunos detalles más:

-   **Actividad**: empieza al abrir la página; no muestra lo anterior.
-   **Historial**: en Twitch recoge todas las acciones. En Kick, los baneos, los timeouts y los mensajes borrados desde aquí.
  Sirve para consultar, no como prueba.
-   **Recompensas**: no se pueden aceptar ni rechazar desde aquí, porque solo puede hacerlo el dueño del canal. Se abre la cola
  de Twitch o de Kick en una ventana. En los canales de Twitch de otros solo se ven las que llevan un mensaje, sin su nombre.
-   **Kick**: buscar canales, comprobar si eres moderador y la ficha del usuario usan la API de su web, que no está
  documentada. Si no responde, puede que no se pueda añadir un canal.
-   **YouTube**: el chat se consulta cada 10 segundos, y la cuota diaria se reparte entre todos los usuarios: unas 5 horas y
  media de chat al día. No se consulta con la pestaña oculta o el chat desactivado.

## Tus datos

El perfil, los canales, los grupos, los ajustes y los tokens de tus cuentas se guardan en tu equipo, en
`%APPDATA%\Wavyn-Moderation`. No se sincronizan entre equipos.

La aplicación usa además el servidor de Wavyn, cuyo código no es público, para iniciar sesión, renovar
los tokens, recibir el chat de Kick, compartir el historial y buscar actualizaciones. El historial también lo envía la
Wavyn - APP de quien emite, salvo que lo desactive, así que no se pierde aunque no haya moderadores conectados.

Si la aplicación falla, envía el error a [Sentry](https://sentry.io/), con su versión y la de Windows, para poder corregirlo.
Se puede desactivar al instalarla o en los ajustes.

## Política de firma de código

Los instaladores todavía no van firmados, así que Windows puede mostrar un aviso al abrirlos. Lo estamos preparando: firma de
código gratuita de [SignPath.io](https://about.signpath.io), con certificado de [SignPath Foundation](https://signpath.org).

- Solo se firma lo que [GitHub Actions](../../.github/workflows/installer.yml) compila con el código de este repositorio.
- Autores y revisores: [los miembros de Wavyn Software](https://github.com/orgs/Wavyn-Software/people).
- Quién aprueba las firmas: [los propietarios de Wavyn Software](https://github.com/orgs/Wavyn-Software/people?query=role%3Aowner).
  Aprueban cada versión a mano.
- Privacidad: lo que la aplicación guarda y envía está en [Tus datos](#tus-datos).

## Desarrollo

Necesitas Windows, [Node.js](https://nodejs.org/), [pnpm](https://pnpm.io/), [Rust](https://rustup.rs/) y las Visual Studio
Build Tools.

```bash
git clone -b dev https://github.com/Wavyn-Software/Wavyn-Moderation.git
cd Wavyn-Moderation
pnpm install
pnpm desktop:dev
```

`pnpm desktop:dev` abre la aplicación en `http://localhost:5190` sin instalarla. La interfaz se recarga al cambiarla y la
parte de Rust se vuelve a compilar sola.

| Comando | Qué hace |
| --- | --- |
| `pnpm typecheck` | Comprueba los tipos de la interfaz. |
| `pnpm build` | Compila la interfaz en `build/client`. |
| `cargo test` (en `desktop/`) | Ejecuta los tests de la aplicación de escritorio. |
| `pnpm desktop:package` | Crea el instalador en `release/`. Necesita NSIS: `winget install NSIS.NSIS`. |

Con la variable `WAVYN_BACKEND_URL` se usa otro servidor en vez del publicado.

### Cómo está hecha

| Carpeta | Contenido |
| --- | --- |
| `src/` | La interfaz: una SPA de React Router. |
| `desktop/` | La aplicación, en Rust: la ventana, la bandeja y las actualizaciones. |
| `desktop/src/server/` | El servidor, dentro del mismo exe: la API (`/api`, puerto 5190), las cuentas, la base de datos SQLite y un módulo por plataforma. |
| `installer/` | El instalador de NSIS. |

El chat de Twitch se lee por IRC, y el resto de sus eventos, por EventSub. Los mensajes de Kick llegan por webhook al servidor
de Wavyn, que los reenvía a la aplicación.

Los componentes comunes con las demás aplicaciones están en [Wavyn - Core](https://github.com/Wavyn-Software/Wavyn-Core).

## Colaborar

Los errores y las ideas, en [issues](https://github.com/Wavyn-Software/Wavyn-Moderation/issues). Para un cambio de código, abre
un pull request hacia `dev` después de pasar `pnpm typecheck` y `pnpm build`; si tocas `desktop/`, también `cargo fmt`,
`cargo clippy` y `cargo test`.

<details>
<summary>Publicar una versión (mantenedores)</summary>

Cada push a `dev` sube la versión con GitHub Actions según los mensajes de los commits, y crea la etiqueta y la release. Con
`[skip ci]` en el mensaje no lo hace.

| Mensaje del commit | Versión |
| --- | --- |
| `feat!`, `fix!`, `BREAKING CHANGE`, `major:` | MAJOR |
| `feat:`, `feature:`, `add:`, `new:` (también con ámbito: `feat(chat):`) | MINOR |
| Los demás | PATCH |

El changelog sale en todos los idiomas: en español, el asunto del commit; en inglés, una línea al final del mensaje:

```text
feat(chat): emotes de 7TV en el Multi Chat

Changelog-en: feat(chat): 7TV emotes in the Multi Chat
```

`pnpm desktop:dist` integra `dev` en `main`, crea el instalador, lo sube y avisa a las aplicaciones abiertas. Usa estas
variables de `.env`: `WAVYN_APP_GITHUB_TOKEN`, `WAVYN_APP_SFTP_*`, `WAVYN_MODERATION_SFTP_DIRECTORY`, `REDIS_WS_URL` y
`REDIS_TOKEN`.

</details>

## Uso de IA

El código inicial de Wavyn se escribió a mano. Después se ha refactorizado, mejorado y optimizado usando IA.

## Licencia

[GPL-3.0](../../LICENSE). El nombre y el logo de Wavyn, y las imágenes y marcas de otras plataformas (los bits de Twitch y las
insignias de Kick, por ejemplo), no están incluidos: son de sus dueños.
