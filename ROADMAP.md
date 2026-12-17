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

## Pendiente

Por orden de prioridad.

1. **Datos que faltan.** Una tarjeta que diga qué datos no tiene el panel y en qué página se consiguen (fin de temporada en `season.html`, Lugares de Poder, pachinko, campeones, mercado, harén, equipos). El fin de temporada solo está en `season.html`: la arena no lo trae.
2. **Traducciones.** Unas 125 etiquetas sin español (sobre todo nombres de villanos) y revisar las que hay.
3. **Estadísticas de temporada con x10.** El contador cuenta un «¡Actúa! x10» como un solo combate. Falta ver la respuesta real de un x10 para separarlo.
4. **Rediseño de las páginas del juego** que cambia HH++ (liga, harén, mercado, actividades) con el tema nuevo.
5. **Historiales.** Mojo y victorias de temporada por día, como los puntos de liga; evolución de la posición en la liga.
6. **Análisis de rivales.** Ritmo de puntos de los rivales cercanos en la liga y previsión de la posición final.
7. **Equipos.** Recomendación de equipo por modo (liga, temporada, Penta Drill) con el comparador.
8. **Rendimiento.** Medir el coste de cada módulo al cargar las páginas más pesadas (liga, harén).
9. **Botón ⏱.** Mejor posición por defecto en la arena de temporada, donde tapa el borde del panel de rivales.

## En investigación

- **Evento de temporada (`mega_event_time_remaining`):** la arena trae el tiempo que queda; falta ver si conviene un aviso.
- **Salarios (`upcoming_girl_salaries`):** la pantalla de inicio trae cuándo llega el siguiente; ver si recogerlos a tiempo cambia algo.
- **Misiones diarias (`missions_datas`):** vienen vacías cuando no hay ninguna en curso; falta ver su forma con una misión activa.
- **Marcas del menú (`notificationData`):** `action`, `new` y `expired`. Solo se usan `action` de la Arena de Lujuria y el Camino del Sex God; ver qué significan las demás en cada página.
