# Registro de tareas

Qué está hecho, qué falta y qué se está investigando. Se actualiza en cada versión.

Normas que se mantienen siempre: no juega por el jugador, no evita el anticheat, no hace peticiones extra al juego, no publica datos personales y no pierde datos guardados (lo que no se puede volver a leer del juego va en la copia de seguridad).

## Hecho

| Versión | Qué |
|---|---|
| 2.0–3.0 | Base nueva (esbuild, TypeScript, tests), errores corregidos, ventana con pestañas, temporizadores, recomendaciones de liga, temporada y villanos, comparador de equipos |
| 3.1.0 | Copia de seguridad, actualización automática desde GitHub, botón ⏱ movible |
| 3.2.0 | Precisión del simulador: cada combate de liga y temporada frente a lo que se esperaba |
| 3.3.0 | «Lo más importante ahora»: prioridades por urgencia, plan de fin de liga y temporada con la energía que regenerarás, eventos con su nombre desde la pantalla de inicio, marcas del menú del juego, aviso único por plan |
| 3.4.0 | Tarjeta «Datos que faltan» con enlace a cada página que completa el panel; textos de interfaz traducidos al español (solo quedan nombres propios de villanos y mundos, que el juego usa tal cual) |
| 3.5.0 | Pestaña «Hoy»: objetivos diarios (pociones, siguiente cofre, objetivos que quedan), misiones, competiciones con recompensa por recoger y Lugares de Poder, con una sola visita a Actividades; aviso 6 h antes del reinicio si falta un cofre. Probado en la cuenta real el día del reinicio (0/100 pociones, 11 objetivos, 13 misiones, 2 competiciones por reclamar) |
| 3.5.1 | Sin textos fijos en inglés: créditos, botón de estadísticas de temporada, botones de postura de la waifu e insignias de mecenas. Español revisado (erratas, verbos en infinitivo, «undefined» en un ajuste) y un test que impide usar palabras del juego que no existen en un idioma. Probado en el juego: créditos y «Estadísticas» en la arena de temporada |
| 3.9.1 | Tarjeta Eventos (pestaña Hoy). Dato del juego: `event_girls` de la página del evento (chicas, `own`, `shards`) y `event_data.can_participate`/`participation_info`; los eventos en curso salen del inicio. Comprobado con «Días de orgías»: 1 de 62 chicas, igual que el contador del juego. 35 tests |
| 3.9.0 | Stats de combate de un equipo. Investigación del código del juego: el editor de equipos recibe ego/daño/defensa/armonía del servidor (`n.caracs`, `n.total_power`), la fórmula no está en el cliente. Ajuste con 3 equipos reales: daño = (stat principal del héroe + poder/4 + ~1 000) × (1 + oscuridad), error 0,02 %; ego = (resistencia del héroe + 2 × poder + c) × (1 + naturaleza), 0,22 %; defensa = (secundarias del héroe/4 + poder/8 + c) × (1 + luz), 0,32 %; armonía = armonía del héroe × (1 + psíquico), exacta en el equipo de liga y +2,8 % sin explicar en los otros dos. Se muestra como estimación calibrada (≈) con el error medido. Arreglos: el panel «Mis chicas» desbordaba en ventanas pequeñas; la tarjeta Estadísticas salía vacía. 34 tests |
| 3.8.6 | Traducciones. Auditoría de claves: el español solo carecía de nombres de villanos/mundos; francés, alemán, italiano y ruso carecen de ~500 textos cada uno (todo lo nuevo de HH++ Next) y muestran el inglés. Nombres en español leídos del juego en las páginas de mundo 1-11 (los mundos 12+ no están desbloqueados en la cuenta). Recorrido del panel ⏱ en español: ningún texto en inglés. 33 tests |
| 3.8.5 | Columna y filtro de rol en «Mis chicas», con los nombres del juego (los roles 11-13 salen sin traducir en el juego y se omiten). Probado: 48 Masoquistas. 33 tests |
| 3.8.4 | Gemas de despertar: coste del juego por rareza y nivel de despertar, aprendido de la página Equipos (9 combinaciones vistas: común/inicial 100-150-200, épica 450, legendaria 500-600-800); conocido para 119 de las 221 chicas por despertar, 102 como «sin coste conocido». Ingresos: Waifu da salary_per_hour; coincide con el cálculo de HH++ en las 295 (1 002 460/h), ahora se usa la cifra del juego. El editor de equipos trae las 295 chicas pero sin costes. 33 tests |
| 3.8.3 | Centro de control: «Estrellas listas» cuando el afecto de una chica ya paga su siguiente estrella (solo falta el oro), con enlace a ella; filtro igual en «Mis chicas». Ahora 0 chicas (las 11 con estrellas pendientes aún necesitan afecto). Se recalcula cada vez que HH++ actualiza el diccionario de chicas. 33 tests |
| 3.8.2 | Economía del harén: 117M de oro para las estrellas pendientes (coste del juego), frente a tu oro (1,1B: ya alcanza) y el tiempo de salarios si no alcanza (estimación). Precisión del simulador: el registro existe pero aún no hay combates de liga tras empezar a registrarlo (101 rivales, 0 hechos); se verá en el panel cuando combatas. 33 tests |
| 3.8.1 | Mejoras del club: faltan 730 kobans para subir todas un rango; la más cercana, Carisma (50). Coste del siguiente rango = (rango − 9) × 50 kobans, igual en las 8 mejoras (se usa la cifra del juego). «Miembros» 120 / 50 sin subir con 30 plazas (20 + 10 de la mejora): interpretado como máximo, marcado como interpretación. Comprobado a 993 y 1249. 33 tests |
| 3.8.0 | Planificador de equipos. Comprobado: el poder de un equipo es la suma de stats bendecidas de sus chicas (108 008 calculado = 108 007,22 del juego); cada sinergia = parte del harén + chicas del elemento × bonus por chica (datos del juego). Las stats de combate (ego, daño…) dependen también del héroe y otros bonus: no se presentan como oficiales. Tu equipo de liga ya es el de más poder. Las copias de seguridad incluyen panel del harén, historial del club y equipos. 33 tests |
| 3.7.3 | Poder real. Comprobado en las 295 chicas: stats mostradas = (nivel × (1 + 0,3 × estrellas) + equipo + habilidades) × bendiciones clásicas (pvp_v3); las de rol (pvp_v4) solo cuentan en modos con roles; las resonancias no tocan las stats (son bonus de combate). El harén: 1,9M de poder, 1,8M sin bendiciones, 22,5K de equipo, 104,5K de bendición. Sección «Qué chicas mejorar» (estimación ≈) por XP, afecto y oro. Arreglado: las bendiciones salían vacías en español. 32 tests |
| 3.7.2 | Harén completo: la página Waifu trae las 295 chicas con todos sus datos; HH++ las registra al abrirla y la tabla enlaza a ella y dice cuándo se registraron. Columna Poder (stats reales: Bunny 11 904 = 5 640 + 2 857 + 3 407, igual que el juego) e ingresos con el tiempo de pago real de cada chica (1M/h en total). 31 tests |
| 3.7.1 | Club: total aportado, media y mediana, reparto del top 3, miembros sin aportar, nivel medio y tu puesto; porcentaje de cada miembro y lo aportado desde tu última visita (historial local de 30 días). Probado en el club real a 993, 1234 y 1669 px (2,9M, top 3 = 80 %, 2 sin aportar). Sin probar todavía: la diferencia diaria, que necesita un día anterior guardado |
| 3.7.0 | Harén «Mis chicas»: tabla con buscador, filtros (rareza, elemento, clase, mejoras pendientes), orden por cualquier columna con aria-sort, comparación de hasta 3 chicas con el mejor valor marcado, lo que le falta a cada una y totales. Solo datos que HH++ ya recoge, sin peticiones nuevas. Probado en el harén real a 993, 1234 y 1669 px: búsqueda «jul» → 2, 7 legendarias, orden por ingresos, comparar y quitar. 30 tests |
| 3.6.8 | ⏱ sin tapar nada clicable en 15 páginas (inicio, clubes, panteón, laberinto, pachinko, mercado, harén, liga, temporada, actividades con sus 4 pestañas, mapa de campeones, campeón, incursiones, mundo, equipos) a 993, 1234 y 1669 px, comprobado punto por punto con el botón oculto. Sin probar: páginas de combate y eventos |
| 3.6.7 | Campeón: impresión en números junto a su barra y chicas con la pose correcta (y cuántas en su sitio). ⏱ en la franja inferior vacía: comprobado a 993, 1234 y 1669 px sin tapar nada clicable. Sin probar: la vista de campeón en descanso |
| 3.6.6 | Actividades: bajo la barra de pociones, objetivos que quedan, sus pociones y el mejor cofre al que llegan, sin mover la lista. ⏱ a la única altura que no tapa botones en las cuatro pestañas (comprobado pestaña a pestaña). Probado en la cuenta real: 11 objetivos, 150 pociones, cofre de 100 |
| 3.6.5 | Mercado: en «Mejora de estadísticas», cada estadística muestra lo comprado del máximo, barra de progreso y el dinero que falta; arriba, el total para todas. Probado en el mercado real a 1234 y 993 px (4 141 de 12 540, 389,8 M cada una, 1,2 B en total). Sin probar tras una compra: se actualiza con el mismo aviso que ya usaba la información emergente |
| 3.6.4 | Harén: panel de estadísticas con el tema de HH++ (marco, títulos, tarjetas), botón de cerrar, Escape y teclado. Probado en el harén real a 1234 y 993 px |
| 3.6.3 | Temporada: mojo esperado con signo y probabilidad en píldora con explicación, mejor rival con marco dorado y etiqueta «Mejor» sin mover la tarjeta, ⏱ junto al título. Avisos de HH++ arriba en el centro con cierre a los 12 s. Probado en la arena real a 1234 y 993 px |
| 3.6.2 | Liga: búsqueda de jugador, encabezados sin cortar (Rango, Puntos, Equipo) y botón ⏱ más arriba en todas las páginas para no tapar tablas. Probado en la liga real con el juego a 993, 1234 y 1669 px de ancho (Nutaku no baja de 993: con la ventana más estrecha añade barra de desplazamiento) |
| 3.6.1 | Rediseño, primer paso: columna «Previsión» de la liga más estrecha, puntos esperados grandes y probabilidad de victoria en una píldora de color con los colores del tema. Probado en la liga real con 101 rivales |
| 3.6.0 | Pestaña «Economía»: monedas con su cambio desde ayer, salarios por hora (con cuántas chicas se cuentan) y por cobrar, historial diario de recursos con gráfico y selector (en la copia). Tarjeta de incursiones de amor con filtro y aviso antes de que empiece una de una chica que no tienes. Probado en la cuenta real: 20 incursiones (19 de chicas que no tienes), 6,45 M de salarios por cobrar, 473 009/h con 24 de 295 chicas |

## Pendiente

Por orden de prioridad.

1. **Combate y resultados.** El registro de precisión del simulador (previsión frente a resultado) ya existe y se ve en el panel ⏱, pero aún no hay combates de liga hechos desde que registra: queda esperar a tus combates y revisar entonces el sesgo por modo. Falta revisar las páginas de combate (`pre-battle`, `league-battle`, `season-battle`, Penta Drill).
2. **Stats de combate de un equipo (estimación calibrada en 3.9.0).** Falta explicar el +2,8 % de armonía y las constantes (¿habilidades de nivel 3, club?). El poder y las sinergias de cualquier equipo ya son exactos (3.8.0); el ego, daño y defensa del equipo dependen además del héroe (`Hero.infos.caracs`) y de porcentajes: con los 3 equipos guardados el ajuste aproximado (ego ≈ (resistencia del héroe + 2,05 × poder) × (1 + naturaleza)) no es exacto. Hacen falta más equipos de muestra para dar la fórmula; hasta entonces el simulador solo usa equipos guardados.
3. **Campeón descansando.** Ver la página de un campeón en descanso (`championRest`, `teamRest`): el ⏱ en la franja inferior y la impresión no se han comprobado ahí.
4. **Eventos.** Panel de eventos activos (`event.html`): tiempo restante, chicas que faltan y su coste, objetivos y recompensas; qué merece la pena hacer primero.
5. **Club: evolución.** Con el historial local de 30 días (3.7.1): gráfico de aportación del club por día y de cada miembro, ritmo semanal y previsión (necesita varios días registrados).
6. **Harén: más columnas y filtros.** Ya: rol (3.8.5). Falta: habilidades (`skill_tiers`), zodiaco, fecha de llegada (`date_added`), poses buscadas por el campeón o la temporada; selector de columnas visibles.
7. **Recomendaciones de mejora: coste del despertar en la comparación.** Ya hay poder por XP, afecto y oro (3.7.3) y las gemas de despertar (3.8.4); falta el poder que da despertar (sube el tope de nivel) frente a sus gemas, y conocer las gemas que tienes (no están en `Hero.currencies`).
8. **Equipos por modo especial.** Campeones (poses buscadas), Penta Drill / laberinto (roles) y club: el planificador ya separa el modo con roles; falta tener en cuenta las poses del campeón.
9. **Historiales y gráficos.** Mojo y victorias de temporada por día, evolución de la posición en la liga, nivel del harén, chicas conseguidas por semana.
10. **Análisis de rivales.** Ritmo de puntos de los rivales cercanos en la liga y previsión de la posición final; elemento dominante del rival frente a tu equipo (`domination_*` en las sinergias).
11. **Economía.** Ya: oro de las estrellas frente a tu oro y salarios (3.8.2). Falta: coste del mercado (stats del héroe) por punto y en cuántos días se paga cada mejora.
12. **Centro de control.** Ya: «Estrellas listas» (3.8.3). Falta: resumen del club y del harén en el panel ⏱.
13. **Estadísticas de temporada con x10.** El contador cuenta un «¡Actúa! x10» como un solo combate. Falta ver la respuesta real de un x10.
14. **Traducciones.** Mundos 1-11 y sus villanos comprobados en español (3.8.6); faltan los mundos 12+ (bloqueados en la cuenta) y ~500 textos nuevos en francés, alemán, italiano y ruso (hoy salen en inglés).
15. **Rendimiento.** Medir el coste de cada módulo al cargar las páginas más pesadas (liga, harén).
16. **Misiones e historial de competiciones.** Orden recomendado de misiones (`win`, duración) y evolución del puesto en competiciones (`rank`).

Hecho de la lista anterior: cobertura completa del harén (3.7.2), poder real (3.7.3), planificador de equipos (3.8.0), mejoras del club (3.8.1).

### Qué es dato del juego, cálculo o estimación

- **Dato del juego:** stats mostradas, poder de un equipo, sinergias, ingresos por hora, costes de estrellas, de despertar y de las mejoras del club.
- **Cálculo exacto a partir de datos del juego:** reparto del poder (chica / equipo / bendición), poder de un equipo cualquiera y sus sinergias, oro total pendiente.
- **Estimación (se marca con ≈ o «estimación»):** poder ganado al subir nivel o estrellas, tiempo de salarios para pagar algo, el límite de miembros del club «al máximo».
## En investigación

- **Evento de temporada (`mega_event_time_remaining`):** la arena trae el tiempo que queda; falta ver si conviene un aviso.
- **Salarios (`upcoming_girl_salaries`):** la pantalla de inicio trae cuándo llega el siguiente; ver si recogerlos a tiempo cambia algo.
- **Misiones diarias:** `missions_datas` de inicio viene vacío sin misión en curso; Actividades trae la lista completa (`player_missions`). Falta ver los estados de una misión en curso y terminada (solo se ha visto `not_started`) y qué es `mission_gift`.
- **Recompensa de liga sin reclamar:** al acabar la liga, su página muestra «Reclamar» encima de la tabla y `league_end_message` sigue vacío. Buscar en qué dato aparece para avisar desde cualquier página.
- **Campeón del club:** en la página del campeón no había ronda activa (barra a 0, `timers.championFight` de unos 15 días). Falta ver los datos con una ronda en curso para las estadísticas de aportación.
- **Salarios exactos:** el diccionario de chicas solo tiene las que el harén ha cargado al desplazarse; la pantalla de inicio sabe cuántas tienes (`girlsDataList`) pero no cada cuánto cobra cada una. Ver si alguna página trae `pay_time` de todas.
- **Recompensas reclamadas en la misma página:** las competiciones se recuentan al salir de Actividades por sus botones «Reclamar»; las pociones de los objetivos solo se actualizan al volver a abrir la página.
- **Marcas del menú (`notificationData`):** `action`, `new` y `expired`. Solo se usan `action` de la Arena de Lujuria y el Camino del Sex God; ver qué significan las demás en cada página.
- **Herramienta de pruebas:** tras cambiar el tamaño de la ventana, `game eval` a veces mide un marco antiguo (sigue diciendo 993×559 con la ventana a 1700). Las capturas sí son fiables. Revisar cómo elige el marco `findGame`.
- **Harén redibujado:** el juego vuelve a dibujar `#harem_left` desde su HTML al cargar chicas; los botones añadidos pierden sus eventos. Se usan clics delegados (3.7.0).
- **Ingresos de las legendarias:** el juego da a una legendaria de 3 estrellas unas 1 391/h frente a unas 54 750/h de una principiante de 5 estrellas. Es un dato real del juego, no un error del cálculo.
