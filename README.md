# HH++ Next

Versión independiente y modernizada de [HH++](https://github.com/zoop0kemon/hh-plus-plus) (1.41.7) para los juegos basados en HHCore. Muestra información, simula combates y mejora la interfaz. **No juega por ti**: no lanza combates, no reclama recompensas y no hace nada para evadir el anticheat del juego.

## Instalación (Brave + Tampermonkey, Windows 11)

1. Instala Tampermonkey y activa el *Modo de desarrollador* en `brave://extensions`. Las versiones recientes también piden activar *Permitir scripts de usuario* en los detalles de la extensión.
2. **Desactiva el HH++ original** en Tampermonkey. Los dos a la vez se pisan.
3. Abre **[hh-plus-plus-next.user.js](https://raw.githubusercontent.com/Raishark/hh-plus-plus-next/main/dist/hh-plus-plus-next.user.js)** y pulsa *Instalar* (o *Actualizar*, si ya tenías una versión importada a mano).

Tampermonkey se actualiza solo: consulta `dist/hh-plus-plus-next.meta.js` (por defecto una vez al día) y, si tiene una `@version` mayor, descarga el script. Para comprobarlo al momento: *Panel de control → Utilidades → Buscar actualizaciones de scripts*.

Usa las mismas claves de `localStorage` que el original, así que conserva tu configuración y tus datos, y puedes volver atrás cuando quieras.

### Publicar una versión

1. Sube la versión en `package.json` (si no sube, Tampermonkey no la instala) y añádela a `CHANGELOG`.
2. `npm run check`: genera `dist/` (script y `.meta.js`) y comprueba que las versiones y direcciones coinciden.
3. Commit y push a `main`. GitHub puede tardar unos 5 minutos en servir los archivos nuevos.

## Panel

El botón ⏱ (en el borde derecho; arrástralo a donde no moleste y recuerda el sitio a cualquier tamaño de ventana) abre la ventana de HH++ en cualquier página, con las pestañas Inicio, Hoy, Combate, Economía, Equipos, Estadísticas y Ajustes. Muestra qué hacer ahora, tus energías, los mejores rivales, los villanos con premios que te faltan, lo que está listo o en curso, lo que termina pronto y tus estadísticas de liga y temporada. En *Personalizar* ordenas y ocultas las tarjetas. Se desactiva, entero o solo los avisos, en la configuración de HH++.

- Solo conoce los datos de las páginas que ya has visitado (igual que el resto de HH++). No hace peticiones al juego. La tarjeta *Datos que faltan* enlaza las páginas que aún tienes que abrir y desaparece cuando no falta nada.
- **Rivales de liga:** ordenados por los puntos esperados del simulador. Se calculan al abrir la liga, con el equipo que llevas en ese momento. Los rivales cuyos potenciadores caducan antes de que acabe la liga van al final, porque conviene esperar.
- **Rivales de temporada:** en la Arena de temporada, los tres rivales ordenados por el mojo esperado. El mejor lleva una ★ en la página.
- **Villanos:** primero los que tienen premios por tiempo limitado, después la mejor rareza que te falta y la más cercana a completarse. Necesita que hayas abierto el harén.
- **Comparador de equipos:** abre tu página de equipos para guardarlos y pulsa *Comparar* en la liga. Simula cada equipo contra los rivales con combates pendientes y suma los puntos esperados. Si mejoras o cambias un equipo, vuelve a abrir esa página.
- **Copia de seguridad:** en *Ajustes*. Guarda en un archivo tus ajustes, filtros, favoritos, equipos, estadísticas de temporada y puntos por día, y los recupera sin pisar datos más nuevos.
- **Precisión del simulador:** en *Estadísticas*. Guarda lo que el simulador esperaba de cada rival al abrir la liga o la arena de temporada y lo compara con el combate real: victorias y puntos (o mojo) esperados frente a reales, y derrotas con un 90 % o más. Los combates x10 de temporada no cuentan, porque el juego da el mojo de todos juntos.
- **Diagnóstico:** texto para informar de problemas, sin nombres, IDs ni la sesión. En la página de equipos incluye el formato de sus datos (nombres de los campos, sin valores).
- **Lo más importante ahora:** la primera tarjeta de *Inicio*. Ordena por urgencia lo que vas a perder si no actúas: energías llenas o que se llenan en menos de 1 h, la liga o la temporada a punto de acabar con combates por hacer (cuántas fichas o besos tienes y cuántos regenerarás antes del final), eventos que terminan en menos de 1 día, temporizadores listos y lo que el propio juego marca como pendiente en su menú (Arena de Lujuria, Camino del Sex God). Los eventos y sus nombres salen de la pantalla de inicio del juego.
- **Hoy:** con una visita a *Actividades* (cualquier pestaña), los objetivos diarios que te quedan ordenados por pociones, cuántas llevas y cuántas faltan para el siguiente cofre; las misiones hechas, en curso o sin empezar; las competiciones terminadas con recompensa por recoger, y los Lugares de Poder que no están en curso. Seis horas antes del reinicio diario, *Lo más importante ahora* avisa si aún te falta un cofre.
- **Objetivos diarios en la página del juego:** bajo la barra de pociones, cuántos objetivos quedan, sus pociones y el mejor cofre al que llegan.
- **Incursiones de amor:** en *Hoy*, tras abrir la página de incursiones: las que están en curso y las próximas de chicas que no tienes (o todas, con el filtro), con tus fragmentos y los que quedan en el tramo actual. Avisa 15 minutos antes de que empiece una de una chica que no tienes.
- **Economía:** cada moneda con lo que ha cambiado desde ayer, los salarios por hora y al día (y con cuántas de tus chicas se calculan: el harén solo carga las que ves al desplazarte), los salarios por cobrar de la pantalla de inicio y la evolución diaria de cada recurso, con gráfico. El historial va en la copia de seguridad.
- **Avisos:** cuando algo pasa a estar listo, antes de que acabe un evento (1 h) o un potenciador (10 min), y una vez cuando la liga o la temporada acaban en menos de 3 h y aún tienes energía para ellas. Necesitan una pestaña del juego abierta.

## Desarrollo

Necesita Node 24.15 o superior.

| Comando | Qué hace |
|---|---|
| `npm install` | Instala las dependencias |
| `npm run check` | Lint, tipos, build y tests. Pásalo antes de cada commit |
| `npm run build-all` | Genera las versiones normal y de desarrollo en `dist/` |
| `npm run watch` | Recompila la versión de desarrollo al guardar |
| `npm run generate-module core Example example` | Crea un módulo nuevo (`st` para un ajuste de estilo) |
| `npm run game -- open` | Abre el juego en Brave con un perfil aparte y le carga la versión de desarrollo en cada página, sin Tampermonkey. `eval` y `shot` leen la página desde la consola (`eval @archivo.js` para expresiones largas) y `size 1024x768` cambia el tamaño de la ventana |

Para no importar el script en cada cambio, crea en Tampermonkey un script con los mismos `@match` que `dist/hh-plus-plus-next.user.js`, `@grant none`, `@run-at document-body` y `@require file:///C:/ruta/al/proyecto/dist/hh-plus-plus-next.dev.user.js`, y activa *Permitir acceso a URL de archivo* en la extensión.

### Estructura

| Carpeta | Contenido |
|---|---|
| `src/collectors` | Leen los datos de la página o de las respuestas del juego y los guardan |
| `src/modules` | Una carpeta por función, con `index` y `styles.lazy.scss`. Se registran en `src/modules/index.js` |
| `src/common` | Utilidades compartidas: almacenamiento, respuestas AJAX, estilos, tooltips |
| `src/data`, `src/i18n` | Datos del juego y traducciones |
| `src/config` | Ajustes (pestaña de la ventana) y arranque de los módulos |
| `src/modules/DashboardModule` | La ventana: `data` lee y guarda, `entries`, `focus`, `accuracy` y `recommendations` calculan, `cards`, `editor` y `ui` dibujan, `index` lo une |
| `test` | Tests de la lógica y del script compilado sobre una página simulada (jsdom) |

Reglas:

- El código nuevo se escribe en TypeScript estricto. Los módulos originales siguen en JavaScript y se migran cuando haya que cambiarlos, para poder seguir incorporando las correcciones de HH++ y sus forks.
- La lógica se separa del DOM para poder probarla (ver `src/modules/DashboardModule/entries.ts`).
- Un módulo o colector que falla se registra en la consola y no detiene a los demás.

### Tareas

Lo hecho, lo pendiente y lo que se está investigando está en [ROADMAP.md](ROADMAP.md).

## Créditos y licencia

HH++ es obra de 45026831 (Numbers), zoopokemon y sus colaboradores (lista completa en los créditos dentro del juego). Incluye correcciones de los forks de xnh0x y NullEqualsZero. Licencia ISC, la declarada por el proyecto original; ver [LICENSE](LICENSE).
