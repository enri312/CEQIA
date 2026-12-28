# P12 · Comprobación de resultados sin pistas

## Qué mide el Volumen Cognitivo

La ficha de Autoestudio y el último repaso del Volumen muestran los aciertos sobre el total de pruebas independientes registradas en esa lección. Por ejemplo, «Sin pistas · 1/2» significa que Gemma entregó una respuesta final correcta de dos evaluables. La corrección con pista queda fuera del denominador. Los registros antiguos sin esta evidencia ya no se interpretan como aciertos independientes.

## Cómo funciona

1. Tras un error diagnosticado y un acierto guiado, el [coordinador](../../Backend/src-tauri/src/self_study.rs) elige hasta dos variantes nuevas de orden de operaciones, media o mediana. La segunda requiere superar la primera. Los errores pendientes siguen teniendo prioridad. La política de inactividad y recursos sigue en [P19](P19_MIRADA_AUTOESTUDIO.md).
2. El [examen](../../Backend/src-tauri/src/self_study/independent.rs) envía a Gemma una petición nueva con el enunciado y el formato JSON. Omite historial, explicaciones, procedimiento, opciones, pista y respuesta. Se excluye la pregunta curricular original y se limita la serie para evitar repetir los operandos del generador dentro de la lección.
3. Rust recupera el método de la corrección cuando está disponible, recalcula la operación a partir de la pregunta y contrasta la clave generada. Califica el entero final. La explicación libre del modelo no se certifica ni se guarda. Una salida inválida o incompleta no se califica.
4. Cada control conserva el intento, el entero propuesto y el veredicto en `repair.checks`. Al leer el perfil se regenera el ejercicio y se coteja el veredicto. Un fallo desactiva la ficha, conserva el historial y devuelve el tema al repaso. El resultado final incorrecto por sí solo no identifica el paso equivocado.
5. El [Volumen](../../Frontend/src/core/memory/study-repair.ts) separa aciertos guiados, resultados independientes y correcciones de Rust. Los resultados son por lección y acumulados, sin incluir evaluaciones de varianza que ya cuentan con otro protocolo.

## Interpretación

El aprendizaje persistente ocurre en la selección, la memoria de procedimientos y el verificador de CEQIA. Una respuesta sin pistas mide el rendimiento de Gemma ante otro ejercicio. Por diseño Gemma no recibe la experiencia anterior en el examen ni se modifican sus pesos. Para estimar una mejora atribuible a la intervención falta comparar problemas equivalentes antes y después, con un grupo de control y una prueba diferida. No extrapolar estos resultados a razonamiento general.

## Verificación en la notebook

La prueba del motor usó seis perfiles desechables con antecedentes simulados, dos ejercicios por tema, Gemma local y el verificador real. Las seis respuestas numéricas coincidieron con el cálculo de Rust.

| Tema | Primera variante | Segunda variante | Aciertos |
|---|---|---|---|
| Orden de operaciones | 5 + 2 × 5 = 15 | 6 + 3 × 6 = 24 | 2/2 |
| Media | [30, 3, 6, 5] → 11 | [39, 4, 7, 6] → 14 | 2/2 |
| Mediana | [41, 11, 5, 23] → 17 | [54, 14, 6, 30] → 22 | 2/2 |

En Tauri se sembró un fallo previo de multiplicación. Gemma resolvió con pista 4 + 2 × 4 en el mismo perfil en que luego afrontó los dos ejercicios de aritmética de la tabla. La secuencia visible fue «Acierto con pista», «Sin pistas · 1/1» y «Sin pistas · 2/2». Esos dos ejercicios ya están incluidos en la tabla. La ausencia se simuló con el reloj acelerado del ensayo de escritorio, manteniendo las comprobaciones de recursos de Windows. Los ensayos no modificaron el perfil personal.

Las pruebas de regresión también sometieron cada materia a un acierto y un fallo deliberado. Comprobaron que el fallo retira la ficha de la recuperación, conserva el resultado anterior y deja el marcador en 1/2. Se rechazaron veredictos alterados y pruebas duplicadas.

La repetición del banco confirmó 6/6 sobre los mismos seis problemas y la segunda ejecución de escritorio volvió a mostrar 2/2. La suite local pasó 561 pruebas en Rust (52 omitidas en la ejecución general), 1058 en frontend (2 omitidas), 15 de evaluación (1 omitida), 23 de Obsidian, 22 de respaldos y 2 de privacidad. El ensayo con Gemma se ejecutó aparte. El avance global permanece en 17/20 hitos, 85 %.

### Reproducción local

Con Gemma instalado y sin otra instancia que ocupe el motor, ejecutar desde la raíz en PowerShell. El segundo ensayo utiliza únicamente la compilación de depuración y un perfil aislado.

```powershell
$env:CEQIA_SELF_STUDY_LIVE = '1'
Push-Location Backend/src-tauri
cargo test --lib --locked --offline live_cold_numeric -- --ignored --nocapture
Pop-Location
Remove-Item Env:CEQIA_SELF_STUDY_LIVE
npm run build
node scripts/testing/desktop/p13-native.mjs --study-blind
```

La prueba del motor requiere seis respuestas evaluables y muestra sus resultados, incluidos posibles fallos. La de escritorio comprueba la coincidencia del marcador con el registro y detiene la serie si falla un examen. Las capturas y los perfiles de prueba permanecen fuera del repositorio.
