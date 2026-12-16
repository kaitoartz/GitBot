# Personal DX mode: GitBot como herramienta diaria
Session 2 | 2026-11-07 | foco: comodidad, flujo continuo, cero dolores de cabeza
(complemento de session-1.md, que es el análisis comercial)

## Current Value (visto desde tu silla)
Administrás un equipo de 8 bots (Orquestador, Planeador, Frontend, Backend, UX/UI, Diseño,
QA, Docs) que construye GamaFlow días enteros. El flujo depende de: servidores vivos,
turnos que avanzan solos, y vos vigilando. Cada headache de hoy fue un hueco de este flujo:
3 servidores zombis, QA "thinking" 5 horas sin que nadie te avise, deploy de 4 pasos a mano,
salida degenerada al mediodía sin señal.

## The Question
¿Qué haría que GitBot se sienta como una cocina lista, no como un taller que armar cada vez?

---

## Massive (transforma tu día a día)

### 1. Mission Control: una sola pantalla de verdad
**What**: vista única con cada bot: estado real (working/thinking/idle/stuck), modelo activo
(intent del routing), tokens gastados hoy, último evento, alerta si un turno trae olas de
silencio. `/runs` YA devuelve todo esto — solo falta la vista. Un tile por bot que clickeando
abre el hilo; fila de "anormal" (stuck/rotated/degenerate) arriba.
**Why 10x**: hoy sos el watchdog humano. Esta pantalla te saca del loop de curl/netstat/kill.
**Effort**: Medium (los datos ya existen vía /runs + /threads). **Score**: 🔥

### 2. Notificame cuando importa, silencio cuando no
**What**: push cuando: turno terminado (con resumen 1 línea), bot rotó de modelo, bot quedó
trabado (stall/degenerate/failovers agotados), presupuesto diario alcanzado. Canales: sonido
del panel (notify-sound.ts ya existe, hoy solo suena con la pestaña abierta) + webhook
Telegram/Discord + título del favicon (status-favicon ya lo hace a medias).
**Why 10x**: podés dejar el equipo corriendo e ir a otra cosa; el sistema te llama si algo se tuerce.
Hoy "QA thinking 5h" solo lo viste porque miraste. **Effort**: Low-Medium. **Score**: 🔥

### 3. `gitbot upgrade` — un comando para todo el ciclo
**What**: build → deploy (deploy.mjs existe) → detecta server vivo → restart respetando el
lock → health check → "listo". Y `gitbot restart` / `gitbot logs` de regalo.
**Why 10x**: hoy fue: npm build, npm deploy, cazar PID por netstat, matar, arrancar, spinach
en curl, descubrir zombis. 4 comandos pasan a ser 1 (y el lock de hoy previene el error
eterno: arrancar otro sobre el viejo). **Effort**: Low. **Score**: 🔥

## Medium (palancas del flujo)

### 1. "Reintentar turno" inteligente
Cuando el watchdog aborta o un turno muere: botón sobre el hilo que reenvía el prompt al
modelo SIGUIENTE del grupo (el routing ya persiste el índice para el próximo turno). Con resumen
de qué pasó. **Score**: 👍

### 2.Memoria de contexto sin pensar
Semáforo de contexto por hilo (used/limit ya está en /usage): warn al 80%, y acción "continuar
en sesión nueva llevando resumen" — hoy decidís a machetazos y la calidad decae sin
aviso. **Score**: 👍

### 3. Búsqueda global de threads
"¿qué bot dijo esto?" — grep sobre transcripts desde el panel. Cuando los 8 bots llevan
semanas, encontrar ese hallazgo del QA del martes es imposible hoy. **Score**: 👍

### 4. Backup/restore de config en un comando
bots.json + routing-groups.json + skills: `gitbot backup` (con rotación estilo
.bak-prune, que hoy hacés a mano) y `gitbot restore <file>`. **Score**: 👍

## Small Gems
1. **Toast "Frontend rotó a mimo-v2.6 (Alibaba 403)"**: el log del routing existe — mostrarlo
   en vivo en el panel convierte lo invisible en tranquilidad. **Effort**: Low. **Score**: 🔥
2. **Per-thread model override temporal**: probar otro modelo sin editar el bot. **Low**. 👍
3. **Cron limit**: decirle al Orquestador "a las 22:00 cierra todo y pushea" — GitBot como
   head de tu agenda (modo: caffeinate ya existe, falta la acción inversa).
4. **Plantillas de bots propias**: "duplicar QA como QA-2 con scope distinto" — hoy reescribís
   instrucciones. **Low**. 👍

---

## Prioridad

### Do Now (esta semana, todo con materiales existentes)
1. `gitbot upgrade/restart/logs` (Massive 3): baja el costo de MANTENER el sistema — se paga
   en cada deploy.
2. Notificaciones webhook + favicon/título (Massive 2): el sistema ya sabe cuándo algo pasa.
3. Toast de routing en vivo (Gem 1).

### Do Next
1. Mission Control (Massive 1) — depende solo de endpoints que ya existen.
2. Reintento inteligente (Medium 1) + semáforo de contexto (Medium 2).

### Explore
1. GitBot palanca por Telegram — control total desde el celular (el QR ya demostró que el
   móvil en tu red es un caso real).
2. Cron/programación de turnos.

## La tesis
Todo lo que trabajaste este año para que los bots NO se traben (classifyError, watchdog,
degenerate, lock, 400s) es infraestructura de flujo continuo. Lo que falta es que el sistema
te SEA INVISIBLE cuando va bien y RUIDOSO cuando va mal: Mission Control + notificaciones +
un comando de ciclo de vida. Ese es el 10x personal: **dormirte con 8 bots trabajando.**
