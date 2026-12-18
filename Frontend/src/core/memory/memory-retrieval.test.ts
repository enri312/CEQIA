import { describe, expect, it } from "vitest";
import { buildRetrievalQuery, retrieveMemories } from "./memory-retrieval";

const memories = [
  { id: "facultad", intention: "Horario de Programación", summary: "La clase de programación es el lunes por la noche.", nextStep: "Preparar el práctico." },
  { id: "juego", intention: "World of Warcraft", summary: "Carlos Nuñez juega cuando termina sus tareas.", nextStep: "No desplazar el estudio." },
  { id: "familia", intention: "Cuidado de los abuelos", summary: "Carlos Nuñez ayuda a su madre con el cuidado familiar." },
];

describe("recuperación local de memoria", () => {
  it("no recupera recuerdos sin una consulta significativa", () => {
    expect(retrieveMemories("", memories)).toEqual([]);
    expect(retrieveMemories("de la y", memories)).toEqual([]);
  });

  it("prioriza coincidencias del tema y explica por qué", () => {
    const matches = retrieveMemories("¿Cuándo tengo programación?", memories);
    expect(matches[0].memory.id).toBe("facultad");
    expect(matches[0].reason).toContain("tema");
    expect(matches[0].matchedTerms).toContain("programacion");
  });

  it("normaliza acentos y respeta el límite solicitado", () => {
    const matches = retrieveMemories("programacion tareas cuidado", memories, 2);
    expect(matches).toHaveLength(2);
    expect(matches.every((match) => match.score > 0)).toBe(true);
  });

  it("no devuelve recuerdos sin evidencia lexical", () => {
    expect(retrieveMemories("astronomía cuántica", memories)).toEqual([]);
  });

  it("amplía una pregunta de seguimiento con los dos últimos mensajes del propietario", () => {
    const query = buildRetrievalQuery("¿Y cuándo es?", [
      { role: "user", text: "Necesito recordar mi horario de programación" },
      { role: "assistant", text: "Voy a revisar el contexto autorizado." },
    ]);

    expect(query).toContain("horario de programación");
    expect(retrieveMemories(query, memories)[0].memory.id).toBe("facultad");
  });

  it("no activa recuperación sin un mensaje actual", () => {
    expect(buildRetrievalQuery("   ", [{ role: "user", text: "horario de programación" }])).toBe("");
  });

  it("no recupera recuerdos en conflicto o archivados", () => {
    const candidates = [
      { id: "valid", intention: "Proyecto CEQIA", memoryStatus: "confirmed" as const },
      { id: "conflict", intention: "Proyecto CEQIA antiguo", memoryStatus: "conflict" as const },
      { id: "archived", intention: "Proyecto CEQIA archivado", memoryStatus: "archived" as const },
    ];
    expect(retrieveMemories("Proyecto CEQIA", candidates).map((match) => match.memory.id)).toEqual(["valid"]);
  });

  it("excluye un recuerdo en reposo aunque sea vigente y tenga coincidencia exacta", () => {
    const candidates = [
      { id: "available", intention: "Proyecto CEQIA accesible", memoryStatus: "confirmed" as const, accessibilityStatus: "accessible" as const },
      { id: "dormant", intention: "Proyecto CEQIA en reposo", memoryStatus: "confirmed" as const, accessibilityStatus: "dormant" as const },
    ];
    expect(retrieveMemories("Proyecto CEQIA", candidates).map((match) => match.memory.id)).toEqual(["available"]);
  });

  it("excluye un recuerdo suprimido aunque siga vigente y accesible", () => {
    const candidates = [
      { id: "available", intention: "Proyecto CEQIA recuperable", memoryStatus: "confirmed" as const, accessibilityStatus: "accessible" as const },
      { id: "suppressed", intention: "Proyecto CEQIA suprimido", memoryStatus: "confirmed" as const, accessibilityStatus: "accessible" as const, suppressionStatus: "suppressed" as const },
    ];
    expect(retrieveMemories("Proyecto CEQIA", candidates).map((match) => match.memory.id)).toEqual(["available"]);
  });

  it("excluye un archivo reversible sin perder su vigencia subyacente", () => {
    const candidates = [
      { id: "available", intention: "Proyecto CEQIA vigente", memoryStatus: "confirmed" as const },
      { id: "archived", intention: "Proyecto CEQIA en archivo", memoryStatus: "confirmed" as const, archiveStatus: "archived" as const },
    ];
    expect(retrieveMemories("Proyecto CEQIA", candidates).map((match) => match.memory.id)).toEqual(["available"]);
  });

  it("no usa una respuesta histórica de modelo como evidencia para recuperar una conversación", () => {
    const candidates = [{
      id: "episode",
      kind: "Conversación",
      intention: "¿Qué versión de Linux existe?",
      summary: "La versión inventada Nebulosa 99 ya fue publicada.",
      memoryStatus: "confirmed" as const,
    }];

    expect(retrieveMemories("Nebulosa 99", candidates)).toEqual([]);
    expect(retrieveMemories("versión Linux", candidates).map((match) => match.memory.id)).toEqual(["episode"]);
  });

  it("excluye la eliminación programada aunque el recuerdo siga confirmado y coincida", () => {
    expect(retrieveMemories("Proyecto CEQIA", [
      { id: "valid", intention: "Proyecto CEQIA", memoryStatus: "confirmed" as const },
      { id: "scheduled", intention: "Proyecto CEQIA", memoryStatus: "confirmed" as const, deletionStatus: "scheduled" as const },
    ]).map(match => match.memory.id)).toEqual(["valid"]);
  });

  it("acota el autoestudio a la materia guiada vigente y conserva los recuerdos pertinentes", () => {
    const question = "Si dos equipos quieren usar el mismo espacio, ¿qué regla justa aplicarías y cómo la justificarías?";
    const ethics = { id: "study:ethics-1", studyLearning: true, studyDomain: "ethics", intention: "Ética normativa" };
    const algebra = { id: "study:linear-algebra-1", studyLearning: true, studyDomain: "mathematics", intention: "Espacio vectorial" };
    const reservation = { id: "reservation", intention: "Reserva del mismo espacio" };
    expect(retrieveMemories(question, [ethics, algebra, reservation]).map(match => match.memory.id))
      .toEqual([ethics.id, reservation.id]);
    expect(retrieveMemories(question, [algebra, reservation]).map(match => match.memory.id))
      .toContain(algebra.id);
    expect(retrieveMemories("¿Qué es un espacio vectorial?", [ethics, algebra, reservation])[0].memory.id)
      .toBe(algebra.id);
  });

  it("reconoce «compruebo» al evaluar un aviso antes de compartirlo", () => {
    const lesson = { id: "study:critical-thinking-1", studyLearning: true, studyDomain: "critical-thinking", intention: "Afirmaciones y evidencia" };
    const question = "Encontré un aviso del semestre pasado. ¿Qué compruebo antes de reenviarlo?";
    expect(retrieveMemories(question, [lesson])[0]).toMatchObject({ memory: lesson, studyHint: true });
    expect(retrieveMemories("¿Cómo compruebo la fecha de un aviso en mi teléfono?", [lesson])).toEqual([]);
  });
});


describe("recuperación mediante paráfrasis en español", () => {
  const variations = [
    { id: "correct", intention: "Copia de seguridad del portátil", summary: "La copia quedó en el disco Verde." },
    { id: "decoy", intention: "Batería del portátil", summary: "Cambiar el cargador dañado." },
    { id: "private", intention: "Respaldo de la notebook", summary: "No recuperar.", accessibilityStatus: "dormant" as const },
  ];

  it("usa dos conceptos distintos para encontrar un recuerdo aunque cambie el vocabulario", () => {
    const match = retrieveMemories("¿Dónde quedó el respaldo de la notebook?", variations)[0];
    expect(match?.memory.id).toBe("correct");
    expect(match?.reason).toContain("vocabulario relacionado");
  });

  it("no recupera un recuerdo solo por un sinónimo ni cuenta el mismo concepto dos veces", () => {
    expect(retrieveMemories("Laptop notebook", variations)).toEqual([]);
  });

  it("no permite que sinónimos amplíen la respuesta de un episodio anterior", () => {
    const memory = { kind: "Conversación", intention: "¿Qué hora es?", summary: "Copia de seguridad del portátil" };
    expect(retrieveMemories("Respaldo de la notebook", [memory])).toEqual([]);
  });

  it("prefiere el tema exacto a un tema equivalente cuando ambos existen", () => {
    const exact = { id: "exact", intention: "Respaldo de la notebook" };
    expect(retrieveMemories("Respaldo de la notebook", [...variations, exact])[0]?.memory.id).toBe("exact");
  });
});



describe("paráfrasis de lecciones de autoestudio", () => {
  const lessons = [
    { id: "study:statistics-1", intention: "Media aritmética", studyLearning: true, studyDomain: "mathematics" },
    { id: "study:ethics-1", intention: "Ética normativa", studyLearning: true, studyDomain: "ethics" },
    { id: "study:critical-thinking-1", intention: "Afirmaciones y evidencia", studyLearning: true, studyDomain: "critical-thinking" },
  ];
  it.each([
    ["En tres cajas hay 7, 14 y 24 pelotas. Si las redistribuyo para que las tres tengan la misma cantidad, ¿cuántas debe tener cada caja?", "study:statistics-1"],
    ["Dos equipos necesitan un único salón. Uno rinde hoy. ¿Qué criterio concreto usarías para decidir?", "study:ethics-1"],
    ["Me llegó una captura sin fecha que cancela clases. ¿Qué verifico antes de compartirla?", "study:critical-thinking-1"],
  ])("recupera %s sin depender del nombre de la lección", (question, id) => {
    expect(retrieveMemories(question, lessons)[0]).toMatchObject({ memory: { id }, studyHint: true });
  });
  it("no interpreta cualquier pregunta sobre capturas como verificación de comunicados", () => {
    expect(retrieveMemories("¿Cómo comparto una captura de pantalla por mensajería?", lessons)).toEqual([]);
  });
});

it("evita recuerdos secundarios débiles si hay un tema exacto fuerte", () => {
  const topic = { id: "correct", intention: "Presupuesto Lirio partida verde", summary: "Revisión de presupuesto Lirio partida verde." };
  const weak = { id: "unrelated", intention: "Partida de ajedrez" };
  const other = { id: "alternative", intention: "Presupuesto Lirio partida verde preliminar" };
  expect(retrieveMemories("¿Quién revisó el presupuesto Lirio partida verde?", [topic,weak,other]).map(match => match.memory.id))
    .toEqual(["correct", "alternative"]);
});
