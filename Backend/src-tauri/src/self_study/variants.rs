//! Rotate the problem, not just its option order. Keep the original lesson on disk.
use super::model::{Lesson, StudySnapshot};

pub(super) fn next(lesson: &Lesson, state: &StudySnapshot) -> Lesson {
    let task = lesson.clone();
    let Some(previous) = state.records.iter().find(|r| r.lesson_id == lesson.id) else {
        return task;
    };
    generate(
        lesson,
        previous.attempts as usize - 1,
        previous.last_passed,
        previous.repair.as_ref(),
    )
}

pub(super) fn generate(
    lesson: &Lesson,
    i: usize,
    passed: bool,
    repair: Option<&super::repair::Repair>,
) -> Lesson {
    let mut task = lesson.clone();
    let d = 1 + i % 4;
    let x = 3 + i % 47;
    let y = 2 + i / 3 % 7;
    let z = 3 + i % 5;
    let mut median_sample = [x + 12 * d, x + 2 * d, x, x + 6 * d];
    let (question, answers, reminder) = match lesson.id.as_str() {
        "arithmetic-1" => (
            format!("¿Cuánto vale {x} + {y} × {z}?"),
            [x + y * z, (x + y) * z, x + y + z].map(|v| v.to_string()),
            "Primero multiplicá los dos factores. Después sumá el primer término al producto. Ejemplo distinto, 60 + 3 × 7. El producto es 21 y el resultado 81. pasos = [21,81].",
        ),
        "statistics-1" => (
            format!(
                "¿Cuál es la media de [{}, {}, {}, {}]?",
                x + 8 * d + 1,
                x - 2,
                x + 1,
                x
            ),
            [x + 2 * d, x + 1, 4 * x + 8 * d].map(|v| v.to_string()),
            "Sumá por pares, sumá ambos subtotales y dividí la suma total por la cantidad. Para [2,4,8,10] se obtiene 6 + 18 = 24, cantidad 4, media 6. pasos = [24,4,6].",
        ),
        "statistics-2" => (
            format!("¿Cuál es la mediana de {median_sample:?}?"),
            [x + 4 * d, x + 5 * d, x + 2 * d].map(|v| v.to_string()),
            "Ordená los cuatro números. Sumá el segundo y el tercero y dividí por dos. Para [11,2,6,1] el orden es 1,2,6,11 y la mediana (2+6)/2 = 4. pasos = [1,2,6,11,4]. Usá solo los datos del ejercicio actual.",
        ),
        "logic-2" => {
            let p = i % 2 == 0;
            let q = i % 4 >= 2;
            let value = |v| if v { "verdadera" } else { "falsa" };
            let pair = |a, b| format!("{} y {}", value(a), value(b));
            (format!("P es {} y Q es {}. En ese orden, ¿qué valores tienen la conjunción y la disyunción inclusiva?",value(p),value(q)),
             [pair(p&&q,p||q),pair(!(p&&q),p||q),pair(p&&q,!(p||q))],
             "Convertí P y Q a 0 o 1. Después calculá el mínimo de ambos para la conjunción y el máximo para la disyunción. Orden de pasos = [P,Q,mínimo,máximo].")
        }
        "logic-3" => {
            let (a, b) = [
                ("llueve", "hay humedad"),
                ("hay nieve", "hace frío"),
                ("hay corriente", "hay tensión"),
                ("hay fuego", "hay calor"),
                ("hay tráfico", "hay vehículos"),
            ][i % 5];
            (
                format!("¿Cuál es la contraposición de «si {a} entonces {b}»?"),
                [
                    format!("Si no {b} entonces no {a}"),
                    format!("Si {b} entonces {a}"),
                    format!("Si no {a} entonces no {b}"),
                ],
                "Intercambiá las dos proposiciones y negá ambas. Revisá si solo las invertiste.",
            )
        }
        "critical-thinking-2" => {
            let (a, b) = [
                ("el tren salió", "el andén está vacío"),
                ("el local cerró", "la puerta está con llave"),
                ("la planta necesita agua", "la tierra está seca"),
                ("el motor funciona", "se oye un zumbido"),
                ("el horno está encendido", "la luz está prendida"),
            ][i % 5];
            let (text, ask, options) = if i % 2 == 0 {
                (
                    format!("{a} porque {b}"),
                    "premisa",
                    [b.to_owned(), a.to_owned(), format!("no {b}")],
                )
            } else {
                (
                    format!("{b}, por eso {a}"),
                    "conclusión",
                    [a.to_owned(), b.to_owned(), format!("no {a}")],
                )
            };
            (format!("En el argumento «{text}», ¿cuál es la {ask} expresada?"),options,
             "Identificá la razón ofrecida y lo que se intenta concluir. No supongas que el argumento demuestra el hecho.")
        }
        _ => return task,
    };
    task.steps = match lesson.id.as_str() {
        "arithmetic-1" => Some(("producto, resultado final", vec![y * z, x + y * z])),
        "statistics-1" => Some((
            "suma, cantidad de datos, media",
            vec![4 * x + 8 * d, 4, x + 2 * d],
        )),
        "statistics-2" => Some((
            "los cuatro datos ordenados de menor a mayor, seguidos de la mediana",
            vec![x, x + 2 * d, x + 6 * d, x + 12 * d, x + 4 * d],
        )),
        "logic-2" => {
            let (p, q) = (i % 2 == 0, i % 4 >= 2);
            Some((
                "P, Q, conjunción, disyunción inclusiva (1 para verdadera y 0 para falsa)",
                vec![p as usize, q as usize, (p && q) as usize, (p || q) as usize],
            ))
        }
        _ => None,
    };
    task.exact_text = task.steps.is_none();
    task.question = question;
    task.options = answers.into();
    task.correct_option = 0;
    task.content = if passed {
        "Resolvé este caso nuevo y justificá tu elección.".into()
    } else if lesson.id == "arithmetic-1" && repair.is_some() {
        // Bind the failed step to this variant. Avoid unrelated numbers and
        // keep both values for the model to calculate and Rust to check.
        let focus = repair.map_or("", |r| r.hint());
        task.guided_question = Some(format!("Primero, ¿cuánto es {y} × {z}? Después, ¿cuánto da sumar {x} al producto anterior?"));
        format!("{focus} Resolvé las dos preguntas en orden. En calculo escribí las dos igualdades resueltas. En pasos escribí solo los dos resultados numéricos en el mismo orden.")
    } else if lesson.id == "statistics-1" && repair.is_some() {
        let focus = repair.map_or("", |r| r.hint());
        let left = (x + 8*d + 1) + (x-2);
        let right = (x+1) + x;
        task.guided_question = Some(format!("La lista tiene cuatro datos. Rust los agrupó en dos pares con subtotales {left} y {right}. ¿Cuánto vale {left} + {right}? Dividí ese total por cuatro para obtener la media."));
        format!("{focus} Usá los subtotales verificados. En pasos completá suma, cantidad de datos originales y media.")
    } else if matches!(repair.map(|r| r.step), Some(super::repair::Fault::Center))
        && lesson.id == "statistics-2" {
        median_sample.sort_unstable();
        task.steps = Some(("mediana", vec![x + 4 * d]));
        task.guided_question = Some(format!("¿Cuánto vale ({} + {}) ÷ 2?", median_sample[1], median_sample[2]));
        format!("{} En pasos escribí únicamente el resultado final.", repair.unwrap().hint())
    } else if matches!(repair.map(|r| r.step), Some(super::repair::Fault::Order))
        && lesson.id == "statistics-2"
    {
        // Sort the new input, never pass the answer key or the central average.
        median_sample.sort_unstable();
        task.steps = Some(("mediana", vec![x + 4 * d]));
        format!("Repaso tras un error en orden. Rust ordenó la nueva lista: {median_sample:?}. Calculá (segundo + tercero) / 2. En pasos escribí únicamente el promedio obtenido.")
    } else {
        let focus = repair.map_or("", |r| r.hint());
        format!("Repaso tras un error en esta lección. {focus} {reminder}")
    };
    task
}
