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

## Pendiente

Por orden de prioridad.

1. **Nombres de mundos en español.** Confirmar en el juego en español cómo se llaman los mundos y villanos de los otros juegos antes de traducirlos.
2. **Estadísticas de temporada con x10.** El contador cuenta un «¡Actúa! x10» como un solo combate. Falta ver la respuesta real de un x10 para separarlo.
3. **Rediseño de las páginas del juego** que cambia HH++ (liga, harén, mercado, actividades) con el tema nuevo.
4. **Historiales.** Mojo y victorias de temporada por día, como los puntos de liga; evolución de la posición en la liga.
5. **Análisis de rivales.** Ritmo de puntos de los rivales cercanos en la liga y previsión de la posición final.
6. **Equipos.** Recomendación de equipo por modo (liga, temporada, Penta Drill) con el comparador.
7. **Rendimiento.** Medir el coste de cada módulo al cargar las páginas más pesadas (liga, harén).
8. **Botón ⏱.** Mejor posición por defecto en la arena de temporada, donde tapa el borde del panel de rivales.
9. **Incursiones de amor próximas.** El mapa de campeones trae `love_raids` (chica, inicio, fin, estado `upcoming`) y la pantalla de inicio cuántas hay (`upcoming_love_raids_count`): calendario de las próximas y aviso al empezar.
10. **Campeón del club.** `club_champion_data` trae las entradas, la barra de vida y los participantes con sus combates: aportación propia frente al resto.
11. **Salarios.** La pantalla de inicio trae `salary_collect` (lo que hay por cobrar) y el salario de cada chica: cuánto se acumula por hora.
12. **Misiones.** Cada misión trae su duración y su premio (`win`): orden recomendado y tiempo total del día.
13. **Historial de competiciones.** Las terminadas traen el puesto (`rank`): guardarlo para ver la evolución.
14. **Mercado.** `heroStatsPrices` trae el máximo de cada estadística y lo que cuesta subirla: cuánto falta y cuánto cuesta.

## En investigación

- **Evento de temporada (`mega_event_time_remaining`):** la arena trae el tiempo que queda; falta ver si conviene un aviso.
- **Salarios (`upcoming_girl_salaries`):** la pantalla de inicio trae cuándo llega el siguiente; ver si recogerlos a tiempo cambia algo.
- **Misiones diarias:** `missions_datas` de inicio viene vacío sin misión en curso; Actividades trae la lista completa (`player_missions`). Falta ver los estados de una misión en curso y terminada (solo se ha visto `not_started`) y qué es `mission_gift`.
- **Recompensas reclamadas en la misma página:** las competiciones se recuentan al salir de Actividades por sus botones «Reclamar»; las pociones de los objetivos solo se actualizan al volver a abrir la página.
- **Marcas del menú (`notificationData`):** `action`, `new` y `expired`. Solo se usan `action` de la Arena de Lujuria y el Camino del Sex God; ver qué significan las demás en cada página.
