---
name: nyxia-r9-voice
description: Diagnostica y compara la voz local de Nyxia en R9, desde la captura hasta la ejecución. Usala ante transcripciones erradas, activación por nombre, órdenes de Spotify descartadas, música de fondo o evaluación de reconocedores.
---

# Diagnosticar la voz de Nyxia en R9

1. Leé el estado de R9 en el [roadmap](../../../Roadmap.md) y la [guía de voz](../../../docs/runbooks/03-conversacion-y-voz.md). Buscá primero evidencia de las tomas ya realizadas. Pedí otra toma solo cuando cambie una condición que ayude a aislar el fallo.
2. Ubicá el primer eslabón que falla. Confirmá el micrófono que se abrió y si se oye la frase completa. Compará la transcripción literal antes y después de RNNoise en la misma toma. Revisá por separado la aceptación del nombre, la identificación de la orden y el resultado confirmado por Spotify.
3. Si está disponible el piloto local `experiments/r9-voice-pilot/server.mjs`, usá `node experiments/r9-voice-pilot/server.mjs --guided-preview` desde la raíz y verificá `http://127.0.0.1:18096/`. Si hay una sesión activa, conservala. Abrí `http://127.0.0.1:18096/#solo-nombre` para aislar «Hola, Nyxia». El modo por botón sirve para aislar el reconocimiento de la orden. Las acciones del piloto son simuladas.
4. Compará los reconocedores con el mismo audio y la misma ruta de captura. Registrá si es voz real o sintética, micrófono, salida de la música, filtro, modelo y versión, transcripción literal, nombre aceptado, orden reconocida y resultado. Medí carga inicial e inferencia con el modelo cargado por separado. Conservá las grabaciones privadas en almacenamiento local.
5. Usá controles independientes con «Hola, Alicia», frases negadas y música sin voz. No amplíes los alias por una sola toma. Antes de integrar un candidato al flujo principal, verificá los controles y la aceptación de cinco turnos reales al primer intento, sin clics, con resultado comprobado en el destino cuando aplique.

Informá el primer fallo observado, qué pruebas lo respaldan y qué condición falta medir. Conservá en el roadmap los resultados que cambien la decisión sobre R9.
