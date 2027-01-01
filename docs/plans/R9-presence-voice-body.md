# R9 — Presencia, voz y cuerpo mediante puentes

Inicio de diseño: 2026-09-12  

## 2027-01-01 · Órdenes de apertura en Windows

[Calibración, tiempos y controles](../architecture/R9_ORDENES.md). La ruta personal comparte el diálogo de [confirmación por voz](../architecture/R9_CONFIRMACION.md) entre Conversación y el visor. Quedan pendientes las pruebas de uso continuo en ambos y comprobar el resultado de abrir las aplicaciones reales.

## 2026-12-31 · Prueba con el propietario

[Activación por nombre, mediciones y límites](../architecture/R9_VOZ_PERSONAL.md). La sesión requiere activación manual. Las grabaciones del propietario prueban la ruta personal en Windows. Faltan turnos espontáneos en varios días y medir activaciones incorrectas con otras personas que acepten participar. La voz por sí sola no otorga permisos.

## 2026-12-29 · R9 abierta y en ajuste

[Resultados de reconocimiento, reproducción progresiva y labios](../architecture/R9_VOZ_PROGRESIVA.md). Se conservan el perfil de voz, el plan y el control de sesión. Medir los aciertos al primer intento por intención y registrar por separado los rechazos correctos, las pérdidas de captura y los inicios de audio.

La conversación escrita funciona en el recorrido comprobado. La aceptación de órdenes habladas sigue pendiente. El visor comparte con Conversación la sesión de voz y dispone de dictado independiente. Ver [pruebas de continuidad, interrupción y movimiento labial](../architecture/P13_CRONOLOGIA_Y_VOZ.md). Conservar los cinco turnos reales, las condiciones acústicas y las verificaciones de acciones que figuran más abajo.

## 2026-12-08 — Primera interrupción durante la voz de CEQIA

Dentro de la sesión iniciada, la detección de habla local puede cortar la
respuesta en reproducción sin revocar la sesión. Se conserva un margen de
400 ms en RAM para el comienzo de la frase; no se envía audio del micrófono a
Fish. Una petición breve como «esperá, resumilo» puede continuar sin repetir
el nombre; las órdenes que coinciden con la reproducción no se ejecutan.
Gemma y Fish no cambian.
Las pruebas sintéticas verifican el corte, el siguiente turno y el descarte
de eventos tardíos. Falta la aceptación acústica con auriculares y parlantes.

## Antecedentes

Actualización: 2026-11-04. Sesión automática de voz implementada: una acción de
inicio, detección de pausas, transcripción Whisper local y respuesta Fish sin confirmar
cada turno. El micrófono vuelve a escuchar al terminar la reproducción. Se
mantiene el modo manual y queda pendiente aceptación acústica y de latencia con
el propietario. Gemma 4 se mantiene; el avatar queda al final. Node 26.13.0 LTS
y npm 11.20.0 verificados. Ver [ADR-P-099](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/decisions/ADR-P-099-sesion-de-voz-y-node-26.md).

Incremento posterior: orden directa **Detén la conversación, CEQIA** durante
escucha, interpretación de referentes y Rust 1.99.1. Ver
[ADR-P-100](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/decisions/ADR-P-100-referentes-parada-de-voz-rust.md).

Incremento vigente — [ADR-P-106](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/decisions/ADR-P-106-estabilizacion-oral-y-rumbo-nerumi.md):
Whisper base CPU reconoce el español y Gemma mantiene el diálogo. Se comprueba
el ciclo nativo de dos respuestas y parada con audio sintético; se rechazan
respuestas tardías después de detener y se conserva el texto si falla Fish.
El detalle **Último mensaje atendido** muestra transcripción y tiempos reales.
Aceptación con Carlos y música real pendiente. La activación dedicada por nombre
y la interrupción durante reproducción requieren trabajo posterior. La prioridad
es conversación y acciones de PC ya delegadas, sin domótica; Nerumi queda como
referencia futura y el avatar sigue al final. Ver
[el informe](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/testing/CONVERSATION_SESSION_REPORT_2026-11-04.md).

> El contrato inicial que sigue se conserva como antecedente. En la sesión de
> voz vigente, iniciar autoriza el ciclo hasta detener, salir o vencer a las dos
> horas. La confirmación de cada texto sólo corresponde al modo manual. El
> diálogo de la sesión mantiene el hilo; el historial anterior y los recuerdos
> dependen de sus casillas. No se habilitan herramientas ni memoria confirmada.

Incremento 2026-11-05: preguntas sobre «tu explicación/voz…» en una cita con
destinatario explícito disponen de una resolución local acotada, con procedencia
visible y sin inferencia adicional. Los casos sin cobertura continúan en Gemma.
Persisten errores con pronombres ambiguos y continuidad; no se da por aceptada
la conversación real. [ADR-P-110](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/decisions/ADR-P-110-referencias-explicitas-en-citas.md).

Fiabilidad 2026-11-05: el estado y la detención de Gemma ya no esperan al HTTP
de chat; se cancelan las peticiones de una generación anterior. Guardar y
restaurar memoria básica recuperan la fuente ante errores comunicados.
[ADR-P-111](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/decisions/ADR-P-111-persistencia-y-control-del-motor.md).
Estas correcciones no cierran la aceptación acústica ni la continuidad de cinco
turnos: esa es la siguiente prueba con el propietario.

## Alcance activo: CEQIA antes de conectar un cuerpo

Prioridad vigente al 11 de noviembre de 2026: consolidar el núcleo cognitivo y
el ciclo autoestudio/Obsidian en paralelo con la aceptación de conversación,
escucha y acciones delegadas de R9. Una orden de Spotify ya se comprobó con la
voz del propietario y salida audible; los criterios de sesión prolongada
continúan pendientes. [Prueba y límites](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/testing/VOICE_PLAYLIST_ACCEPTANCE_REPORT_2026-11-11.md).
[Estructura y comprobaciones](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/testing/COGNITIVE_STRUCTURE_REPORT_2026-11-10.md).

Incremento 2026-11-06 — [ADR-P-112](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/decisions/ADR-P-112-espera-por-nombre-y-apagado.md):
iniciar la escucha queda en espera de frases dirigidas a CEQIA. Detener la
conversación vuelve a espera; apagar el micrófono cierra la sesión. Es un filtro
ASR por frase, con aceptación acústica pendiente; no cierra el requisito de
activación dedicada por nombre ni la interrupción mientras habla.

Aclaración del propietario, 2026-11-04: el avatar es un cuerpo de salida para
manifestar expresiones y movimiento. Su integración se hará después de que la
asistente funcione correctamente. El avance y el cierre del alcance activo de
R9 se evaluarán por conversación, escucha, voz, percepción y acciones delegadas;
la ausencia de cuerpo no reduce ese avance ni bloquea su aceptación.

Criterios pendientes para este alcance:

- [ ] Mantener cinco turnos reales con Carlos, incluida una corrección de referente
  entre CEQIA, Carlos y terceros, sin perder el tema.
- [ ] Aceptar la escucha sin música, con música de la notebook y de otro equipo;
  revisar transcripción y errores reales en cada condición.
- [ ] Medir y mejorar la espera hasta responder y la naturalidad de la salida oral.
- [ ] Incorporar y comprobar activación dedicada por nombre e interrupción de la
  respuesta hablada con control de eco y parada efectiva.
- [ ] Aceptar las acciones ya delegadas, incluida reproducción real de YouTube,
  sin anunciar ejecución o éxito cuando no se haya comprobado.
- [ ] Aceptar cámara y escritorio por turno en uso real, con parada e indicadores
  coherentes y continuidad del diálogo cuando una fuente no esté disponible.

**Medición de referencia en Windows, 20 de noviembre de 2026.** En Tauri con
datos aislados, Gemma local tardó 8,1 s en iniciar y 3,6 s en responder por IPC
a una consulta breve. Un segundo turno, enviado desde Conversación tras
iniciar Gemma desde el Dashboard, devolvió la respuesta esperada y guardó su
recibo en el historial aislado. El backend registró 3,5 s para ese envío.
Whisper small en CPU transcribió una toma sintética de
3,4 s en 5,3 s, con decodificación incluida. Son mediciones de una sola toma y
una consulta. Sigue pendiente medir la sesión completa con el micrófono del
propietario, la síntesis Fish y las acciones musicales.

La base de estos componentes ya existe; una casilla pendiente indica que todavía
falta completar o aceptar su comportamiento cotidiano. La integración del cuerpo
(expresiones, sincronización labial, mirada y movimiento) se conserva como trabajo
posterior. Los porcentajes anteriores que mezclaban ambos alcances no sirven
para medir esta entrega. La compatibilidad con Ubuntu 26.04.1 se verifica aparte.

Avance Ubuntu del 2026-11-06: primer turno de voz confirmado por el propietario,
medición comparativa de capas GPU y reproducción nativa de Spotify Tus me gusta.
El propietario limita YouTube a su playlist privada y solicita repetición completa;
se verificaron los controles nativos y el regreso del último video al primero con
su sesión iniciada. Falta aceptar las órdenes habladas y la escucha con música. Las pruebas
de inferencia aisladas no sustituyen la medición de latencia del turno completo.
Ver [informe de latencia y música](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/testing/UBUNTU_LATENCY_MEDIA_REPORT_2026-11-06.md).

Recuperación del 2026-11-09: cambios Ubuntu conservados en el checkpoint remoto
`7e796ee`, datos y recursos privados copiados a otro volumen y validación Windows
desde `D:\Alice Continuum` completada. La validación Linux se ajusta a Ubuntu
26.04 por el requisito de GStreamer para grabar WebM/Opus. Esto no cambia las
casillas de aceptación humana anteriores.
[Informe de recuperación y pendientes](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/testing/WINDOWS_RECOVERY_READINESS_REPORT_2026-11-09.md).

## Propósito

R9 conecta formas de presencia de CEQIA sin convertir el avatar en una fuente de
decisión, ni una señal de entrada en un recuerdo. La conversación y la memoria
continúan siendo sistemas locales y utilizables aunque ningún puente de R9 esté
disponible.

La fase no afirma conciencia, emoción real ni percepción permanente. La actividad
visual, las expresiones y la voz son representaciones trazables de datos y reglas
autorizadas.

## Fronteras aprobadas

| Puente | Dirección | Estado al iniciar R9 | Qué no autoriza |
|---|---|---|---|
| Turno de voz local | micrófono → texto revisable | piloto aislado comprobado | enviar, recordar o ejecutar automáticamente el texto |
| Salida de conversación | respuesta local → interfaz de CEQIA | existente | enviar la respuesta a otra aplicación o sintetizarla |
| TTS | texto aprobado → proveedor de voz → reproducción local | planificado | abrir micrófono, guardar audio, clonar voz o controlar el avatar |
| Expresión VRM | estado de presentación → pesos del avatar | planificado | inferir emoción, leer cámara o crear recuerdos |
| Mirada/cuerpo | intención aprobada → pose o animación | planificado | decidir objetivos o transformar telemetría en aprendizaje |
| Entrada facial/corporal | sensor autorizado → señal efímera | planificado | identificar personas, almacenar biometría o controlar el avatar sin filtro |

`output.text.external` permanece fuera de R9.1: mostrar una respuesta dentro de
CEQIA no es entregar texto a otra aplicación. Cualquier destino externo necesita
su propia vista previa, capacidad R1, permiso y auditoría.

## R9.1 — Contrato de voz y presencia

### Regla de separación

Cada intervención posee una sola dirección y un único responsable:

```text
captura local -> transcripción revisable -> mensaje de conversación
respuesta de conversación -> texto visible -> previsualización TTS -> audio local
estado de presentación -> expresión/animación VRM
sensor facial autorizado -> derivación efímera -> propuesta de expresión VRM
```

No se permite atajo entre filas. En especial, la transcripción no inicia TTS, el
audio no genera memoria, el modelo no decide reproducir una respuesta y una
expresión no declara el estado emocional actual de CEQIA.

### Contrato propuesto para `output.voice.synthesize`

La futura solicitud de voz será un objeto efímero, creado sólo desde una respuesta
que ya esté visible en la conversación. Debe contener como mínimo:

| Campo | Regla |
|---|---|
| `requestId` | UUID por intento; nunca se reutiliza tras cancelar o fallar. |
| `conversationTurnId` | referencia local a la respuesta ya mostrada; no es memoria. |
| `textDigest` | SHA-256 del texto exacto que el propietario verá antes de enviar. |
| `characterCount` | límite validado antes de contactar al proveedor. |
| `provider` | identificador explícito; inicialmente `fish-audio` sólo si se adopta tras su prueba. |
| `voiceProfileId` | identificador opaco elegido por el propietario; no contiene clave ni voz clonada. |
| `consent` | confirmación visible, específica para ese texto y anulable antes del envío. |
| `retention` | por defecto `ephemeral`; el audio se descarta al terminar o cancelar. |
| `audit` | metadatos R3 sin texto, audio, clave ni identificador biométrico. |

Antes de una llamada externa la interfaz debe mostrar proveedor, texto exacto,
cantidad de caracteres, política de descarte y un control **Cancelar**. El botón
de reproducción local no autoriza volver a enviar texto ni guardarlo. La clave se
obtendrá únicamente de una variable de entorno en el proceso nativo; no se leerá
desde documentos, React, memoria, auditoría ni repositorio.

Fish Audio se usa mediante un puente nativo pequeño y aislado. La clave se lee
sólo como presencia y en el momento de la solicitud desde `FISH_API_KEY`; la
identidad elegida se obtiene de `CEQIA_FISH_REFERENCE_ID`. Ninguno de los dos
valores se copia a React, memoria, auditoría, documentos ni Git. El endpoint se
invoca únicamente al confirmar una vista previa vigente, con el modelo gratuito
`s3-pro-free`; salvo el pequeño conjunto de frases fijas documentado en el runbook de voz, su resultado MP3 vive sólo en memoria y se descarta
al cerrar el reproductor o iniciar otra vista previa.

La identidad de presentación aprobada para seleccionar la futura voz es femenino,
español latino neutro, joven-adulto, claro, sereno y técnico-cercano. Se evaluará
por escucha comparativa, no por nombre de catálogo. Ver
[identidad de voz de CEQIA](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/architecture/ALICE_VOICE_IDENTITY_R9.md).
La primera terna pública fue investigada sin usar la API. La candidata inicial fue
descartada por Carlos al oírla, por lo que ninguna voz comunitaria queda adoptada.
Voice Design se reserva como alternativa futura porque no está incluido en su plan
gratuito. R9.2 continuará con una búsqueda y audición controlada de voces públicas
sin clonación, franquicias ni suscripción. Ver la
[ruta gratuita de selección](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/architecture/ALICE_ORIGINAL_VOICE_DESIGN_R9.md) y
la [terna inicial descartada](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/research/ALICE_FISH_VOICE_SHORTLIST_2026-09-12.md).

### Estados visibles comunes

Todo puente de R9 debe exponer uno de estos estados, sin sustituirlos por un
mensaje genérico:

| Estado | Significado visible |
|---|---|
| `idle` | no se está usando el puente. |
| `preview` | hay una acción preparada, pero nada se ejecutó ni salió del equipo. |
| `authorizing` | el propietario está tomando la decisión explícita. |
| `active` | existe una operación real en curso; debe indicar cómo detenerla. |
| `complete` | terminó y se aplicó la política de descarte. |
| `no-signal` | la fuente no produjo señal; no es una inferencia ni un error de CEQIA. |
| `denied` | permiso o autorización no concedidos. |
| `cancelled` | el propietario o la parada canceló la operación. |
| `error` | falló la operación; debe mostrar una causa segura y no repetirla sola. |
| `unavailable` | falta runtime, configuración o una capacidad aprobada. |

`active` requiere indicador y parada inmediata. Al cerrar, revocar, vencer un
grant, perder el proveedor o fallar una validación, el estado termina en
`cancelled`, `error` o `unavailable`; nunca se reintenta por sí mismo.

## Orden incremental

### R9.2 — Salida de texto y TTS localmente gobernados

Prechequeo técnico completado sin red desde CEQIA, clave ni audio: la API pública
publica un endpoint REST con Bearer, modelo en encabezado y precio por bytes. Se
mantiene el proveedor como candidato hasta la prueba manual. Ver
[prechequeo Fish Audio](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/research/FISH_AUDIO_R9_PRECHECK_2026-09-12.md).

1. [x] Registrar `output.voice.synthesize` como parcial con adaptador, efectos y
   permiso nativo explícito.
2. [x] Construir vista previa, límite de 1.500 caracteres, cancelación antes del
   envío, auditoría SHA-256 sin contenido y descarte de audio temporal.
3. [x] Probar Fish Audio con una frase no sensible y la voz elegida por Carlos,
   sin crear ni clonar modelos.
4. [x] Reproducir sólo el resultado del intento autorizado. Ninguna conversación
   pasa a voz por defecto.
5. [x] Cubrir por contrato credencial ausente, límite excedido y cancelación
   previa. La cancelación no puede retirar una solicitud que el proveedor ya haya
   recibido; R9.2 no muestra control de parada durante la transferencia para no
   prometer una revocación imposible.
6. [x] Mantener despejado el canal: la interfaz muestra 12 mensajes recientes y
   recupera los anteriores en bloques de 10 sin borrar el historial persistente ni
   promoverlo a memoria.
7. [x] Incorporar una sesión de voz visible y detenible: entrada local por turnos,
   transcripción revisable, interrupción del audio de CEQIA y cierre explícito de
   la sesión. No se habilitará escucha continua implícita.
8. [x] Exponer observaciones del canal sin conservar contenido: duración de la
   toma, latencia de transcripción, latencia de síntesis y estado de reproducción.
   El MP3 se descarta también al terminar o fallar el reproductor.

### Repaso antes de conectar el VRM

El canal de voz se estabiliza antes de controlar boca, expresión o cuerpo. La
próxima prueba manual debe observar, con tres frases breves y no sensibles:

1. si Gemma conserva palabras comunes, nombres y un término técnico;
2. cuánto tarda en transcribir cada toma y cuánto tarda Fish Audio en sintetizar;
3. si detener, descartar y cerrar impiden que una operación atrasada reaparezca;
4. si el chat permanece legible tras varios turnos;
5. si al finalizar la voz el reproductor desaparece y no queda archivo de audio.

Sólo después de esa aceptación se diseñará un modo de conversación por voz. Ese
modo podrá reducir pasos, pero deberá seguir mostrando micrófono, proveedor y una
parada inmediata; no habilitará escucha continua ni recuerdos automáticos. La
sincronización labial del VRM será posterior y consumirá únicamente audio ya
autorizado, sin intervenir en la memoria ni en la decisión cognitiva.

### R9.3 — Presentación VRM desacoplada

1. Partir del catálogo real de 14 presets del VRM; no inventar expresiones.
2. Mapear texto o estados de presentación explícitos a un subconjunto reversible
   de pesos y comprobar cada mapeo visualmente.
3. Mantener expresión, mirada y cuerpo como salidas separadas.
4. Toda lectura facial futura será otra capacidad R2; sólo podrá proponer una
   señal temporal filtrada y jamás operar por acceso implícito a la cámara.

### R9.4 — Cuerpo y entorno controlado

1. Conservar la FSM manual, IK y clips privados como base aislada.
2. Correlacionar intención aprobada, acción, telemetría y resultado antes de
   proponer memoria procedural.
3. Evaluar Active Ragdoll únicamente como respuesta física de una acción ya
   autorizada; no como planificador o decisión cognitiva.
4. La futura sala de observación se inicia/detiene explícitamente y se puede
   reiniciar sin tocar recuerdos aprobados.

## Criterios de R9.1

- [x] Se distingue el piloto de entrada de voz de la futura salida TTS.
- [x] Fish Audio queda sin clave, adaptador activo, llamada de red ni dato privado
  en Git.
- [x] Se define previsualización, autorización, descarte y parada para voz.
- [x] Se separan presentación VRM, sensores y decisión cognitiva.
- [x] Se define un vocabulario visible para ausencia de señal, cancelación y error.
- [x] Se implementa la salida TTS temporal y su contrato de revisión; corresponde
  a R9.2.
- [x] Carlos comprobó manualmente Fish Audio con la identidad elegida y la voz
  quedó operativa sin persistir la clave ni el audio.

## No incluido

- escucha continua, activación por palabra o transcripción en segundo plano;
- envío de texto a aplicaciones externas;
- clonación de voz, perfiles biométricos o persistencia de audio;
- sincronización labial, mirada automática, retarget facial o mocap;
- Active Ragdoll, VRChat, control del sistema o aprendizaje corporal automático.

## Prueba de aceptación de la siguiente entrega

La primera implementación de R9.2 sólo se considerará válida si una respuesta
puede seguir leyéndose cuando TTS no está configurado, y si cancelar la
previsualización o una solicitud no cambia la conversación, la memoria, el VRM ni
el historial de tareas. La auditoría debe permitir reconstruir el intento sin
revelar texto, audio ni secreto.


Incremento 2026-11-03: [ADR-P-101](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/decisions/ADR-P-101-aprendizaje-autonomo-y-volumen-organico.md)
autoriza memoria automática independiente para nuevos mensajes Gemma. La selección
no necesita aprobación por recuerdo; la configuración global y las correcciones
permanecen en Memoria. El Volumen incorpora formas orgánicas y sólo nodos reales.
Los contratos manuales anteriores siguen siendo antecedentes de sus adaptadores.

Incremento 2026-11-03 — [ADR-P-102](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/decisions/ADR-P-102-vision-conversacional-local.md):
visión de cámara y escritorio por turno conectada a conversación Gemma, controles
visibles y dispositivo seleccionable. No cierra R9: la percepción continua, la
identificación del propietario y el avatar siguen fuera de este incremento.

Incremento 2026-11-03 — [ADR-P-103](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/decisions/ADR-P-103-actividad-y-herramientas-delegadas.md):
latido técnico desde arranque, coordenadas de procesos dentro del contorno y
aperturas limitadas a Spotify y D:/E:, con función Gemma para variantes naturales.
No incluye ejecución general, control musical o autenticación facial.

Incremento posterior 2026-11-03 — [ADR-P-104](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/decisions/ADR-P-104-musica-spotify-youtube-chrome.md):
el propietario amplía la delegación a reproducir Tus me gusta, pausar/reanudar
Spotify y reproducir canciones pedidas en YouTube con Google Chrome. Se verificó
Spotify desde CEQIA con datos separados y se dejó pausado. YouTube queda
pendiente de aceptación con la canción que el propietario indique. No cierra R9.

Corrección posterior: las órdenes habladas compuestas y sus repeticiones
transcritas deben activar el control nativo. Se evita que una petición musical
incompleta termine en una promesa sin ejecución y se conserva la sesión ante
errores de selección. Ver [regresión](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/testing/MEDIA_VOICE_REGRESSION_REPORT_2026-11-03.md).

Aceptación reanudada el 2026-11-04: desde CEQIA nativa, la transcripción que
fallaba reprodujo Tus me gusta; pausa, continuación y pausa final se completaron
con recibos correctos y datos separados. El HTML v0.54 recupera la portada y
agrupa las notas de avances en su historial. YouTube mantiene pendiente su
canción de aceptación y el avatar continúa pospuesto.

Incremento 2026-11-04 — [ADR-P-105](https://github.com/enri312/nyxia/blob/99e67bf0b26136962f1b298b6449460dcdf7e4d8/docs/decisions/ADR-P-105-supresion-local-ruido-vite.md):
RNNoise local antes de ambas grabaciones, detección de voz en lugar de sólo
volumen, selección de micrófono y filtro opcional de dirección «CEQIA». Vite
8.3.5 y Vitest 4.1.12. Aceptación con música real de ambos orígenes y separación
de la voz del propietario siguen pendientes; R9 permanece en progreso.
