# P12 · Seguimiento de retención

## Pregunta y protocolo

¿Puede CEQIA resolver una variante nueva sin pistas después de practicar una lección fallada? La unidad de seguimiento es una lección de orden de operaciones, media o mediana con un error diagnosticado. El protocolo acompaña el [examen numérico](P12_PRUEBAS_SIN_PISTAS.md).

1. **Antes.** En el primer turno elegible después del diagnóstico se reserva una variante para la línea base. Gemma recibe únicamente la pregunta y el formato de salida. La respuesta queda separada del marcador de práctica y no activa la ficha.
2. **Práctica.** Se utiliza el último diagnóstico. Rust puede preparar subtotales o seleccionar los números centrales en una actividad guiada. La calificación exige los valores definidos para ese ejercicio. Si falla, la ficha permanece inactiva. Solo comienza la evaluación posterior cuando supera la práctica.
3. **Después.** Se resuelven hasta dos variantes independientes. Si falla la primera, se registra el fallo y termina la evaluación inmediata. El reloj arranca al guardar su último resultado. El tiempo se almacena en segundos UTC.
4. **24 horas.** La primera oportunidad desde las 24 horas y antes del séptimo día permite una sola visita. Se registran los minutos efectivamente transcurridos.
5. **Siete días.** El umbral se calcula desde el final de la evaluación inmediata. Si no hubo visita diaria, figura sin medición y se realiza únicamente la semanal. Una medición atrasada no se presenta como puntual.

El [verificador Rust](../../Backend/src-tauri/src/self_study/retention.rs) comprueba la respuesta de referencia con el generador y el cálculo independiente. Vincula los controles a los intentos guardados y rechaza horarios imposibles, controles adelantados o duplicados. Usa el reloj del sistema. Cambiar manualmente la hora puede afectar al calendario. No se conserva texto libre del modelo ni se validan sus explicaciones en los exámenes numéricos.

El [coordinador](../../Backend/src-tauri/src/self_study.rs) excluye de los repasos ordinarios la lección en seguimiento hasta el próximo control. Otra materia puede recibir un turno. Autoestudio debe estar habilitado. Si la aplicación está cerrada, se comprueba el vencimiento al reanudarse la actividad. La pausa, las prioridades y el filtro de recursos siguen vigentes en el modo adaptativo. No se despierta la notebook ni se exploran archivos personales. El protocolo no impide que el usuario consulte el mismo tema por su cuenta.

## Lectura del Volumen

El resumen muestra aciertos sobre visitas realizadas, por separado para 24 horas y siete días. El detalle de la ficha contiene el resultado previo, el marcador inmediato y las fechas pendientes o el tiempo real de cada visita. Las mediciones faltantes no cuentan como errores. Las fichas anteriores sin línea base conservan sus resultados. Se abre una sola serie prospectiva por lección elegible, con un máximo de 42 intentos previos y sin exámenes independientes anteriores. No se reconstruyen resultados históricos.

La comparación es descriptiva. Acertar desde la línea base impide atribuir una mejora a la práctica. Se emplean variantes distintas de dificultad potencialmente diferente. La visita diaria también puede influir en la semanal. No hay grupo de control y Gemma no cambia sus pesos. La memoria de procedimientos, selección y verificación pertenecen a CEQIA.

## Cómo reproducir

La prueba de escritorio `node scripts/testing/desktop/p13-native.mjs --study-blind` requiere el frontend compilado con `npm run build`. Usa un perfil desechable. La inactividad es simulada y la hora de las evaluaciones es real. El modo `--study-cycle` deja el reloj y la entrada de Windows sin cambios.

Para el seguimiento longitudinal se usa una carpeta de laboratorio nueva en D, separada de los datos personales. Debe llamarse `retention-lab` y contener un archivo `lab.marker` con el texto `CEQIA isolated numeric study`. Cada materia conserva un almacén distinto. La inicialización requiere `CEQIA_LAB_INIT=1` y siembra un acierto y un fallo sintéticos. Los exámenes posteriores usan Gemma local. No establecer esa variable para los controles diferidos. Ejecutar con el motor local libre desde la raíz del repositorio.

```powershell
$env:CEQIA_SELF_STUDY_LIVE = '1'
$env:CEQIA_RETENTION_LAB = 'D:/CEQIA-Lab/retention-lab'
Remove-Item Env:CEQIA_LAB_INIT -ErrorAction SilentlyContinue
Push-Location Backend/src-tauri
cargo test --lib --locked --offline live_retention_visit -- --ignored --nocapture
Pop-Location
```

El ensayo diferido no inicia materias nuevas, exige alimentación externa y 6144 MiB libres y solo mide las fichas vencidas. La salida de una prueba sin evaluaciones no acredita retención. El perfil de laboratorio no se copia al personal. La interfaz de cada perfil muestra solo los datos de ese perfil.

## Evidencia del 28 de diciembre de 2026

El ensayo natural en la notebook se documenta en [P19](P19_MIRADA_AUTOESTUDIO.md). En la ventana de depuración con inactividad simulada, la aritmética pasó de una línea base correcta a un repaso guiado y 2/2 sin pistas, con ambos controles visibles como pendientes. Esta sesión no se suma al banco longitudinal.

El banco longitudinal conservó los fallos observados al producir pasos estructurados. La práctica de media pasó a campos separados para suma, cantidad y media después de fallar con una lista de pasos. Rust rechaza un resultado correcto con una suma incorrecta. En mediana se aisló el cálculo con los dos números centrales después de un error en ese paso. Durante las prácticas se intercalaron lecciones. Un fallo de probabilidad pospuso la prueba inmediata de media. Se corrigió la prioridad para que un examen posterior a la práctica no quede bloqueado por errores de otra materia. Los ejercicios independientes conservaron el formato sin pistas.

| Tema | Antes sin pistas | Después sin pistas | Fin de la evaluación inmediata en Paraguay | 24 h | 7 días |
|---|---|---|---|---|---|
| Aritmética | 1/1 | 2/2 | 28/12/2026 04:40:28 | Pendiente | Pendiente |
| Media | 1/1 | 2/2 | 28/12/2026 04:49:06 | Pendiente | Pendiente |
| Mediana | 1/1 | 2/2 | 28/12/2026 04:43:03 | Pendiente | Pendiente |

El resultado previo fue 3/3 y el posterior 6/6. No se observó aumento de exactitud. En media hubo ocho fallos de práctica estructurada antes de superar el ejercicio con campos explícitos. En mediana hubo uno. La respuesta numérica final y la producción de pasos son métricas diferentes. Se modificaron las instrucciones y la prioridad durante el ensayo, lo que impide atribuir causalidad a la práctica.

Una visita anticipada a los tres perfiles persistentes devolvió cero evaluaciones. Se programaron dos comprobaciones locales de Codex para el 29/12/2026 y el 04/01/2027 a las 04:52 de Paraguay. Son visitas de laboratorio independientes del calendario ordinario de la aplicación. Requieren el equipo encendido y despierto, Codex disponible, el motor libre y recursos suficientes. Los intervalos reales se computan por perfil.

La suite general del árbol local pasó 563 pruebas de Rust (53 omitidas), 1059 de frontend (2 omitidas), 15 evaluaciones (1 omitida), 23 de Obsidian, 22 de respaldo y 2 de privacidad. La compilación del frontend conserva el aviso de tamaño de paquetes. El avance global se mantiene en 17 de 20 hitos, 85 %.
