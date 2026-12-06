import { describe, expect, it } from "vitest";
import { retrieveMemories, selectRetrievableMemories } from "./memory-retrieval";

const examples = [
  {
    question: "¿Cuánto costó el microscopio Orión?",
    title: "Compra del microscopio Orión",
    unrelated: "La factura del microscopio Orión está guardada en el archivo COPAL-65.",
    evidence: "El microscopio Orión costó 345.000 guaraníes.",
  },
  {
    question: "¿A quién se entregará el cuaderno Mimbre?",
    title: "Entrega del cuaderno Mimbre",
    unrelated: "El cuaderno Mimbre se entregará a las 14:00.",
    evidence: "El cuaderno Mimbre se entregará a Mónica.",
  },
  {
    question: "¿En qué unidad mide el medidor Quilla?",
    title: "Medidor Quilla",
    unrelated: "El medidor Quilla es modelo LIMO-32 y se calibra con una referencia de voltaje.",
    evidence: "El medidor Quilla mide en milímetros.",
  },
  {
    question: "¿Qué día se reúne el grupo Plátano?",
    title: "Reunión del grupo Plátano",
    unrelated: "El grupo Plátano se reúne a las 08:40.",
    evidence: "El grupo Plátano se reúne el próximo miércoles.",
  },
  {
    question: "¿Cuál es la fecha de entrega del informe Sauce?",
    title: "Entrega del informe Sauce",
    unrelated: "La entrega del informe Sauce está programada a las 10:30.",
    evidence: "El informe Sauce se entrega el 18 de abril.",
  },
];

describe("evidencia explícita en preguntas de memoria", () => {
  for (const { question, title, unrelated, evidence } of examples) {
    const distractor = { id: "contexto", intention: title, summary: unrelated };
    const source = { id: "fuente", intention: title, summary: evidence };
    it(`separa la fuente del contexto para ${question}`, () => {
      expect(retrieveMemories(question, [distractor]).map(match => match.memory.id)).toEqual([]);
      expect(retrieveMemories(question, [distractor, source]).map(match => match.memory.id)).toEqual(["fuente"]);
      expect(selectRetrievableMemories(question, [distractor, source]).eligibleMemories.map(memory => memory.id))
        .toEqual(["fuente"]);
    });
  }

  it("conserva datos útiles si el mensaje combina una pregunta de importe con otra", () => {
    const record = { intention: "Factura del equipo Faro", summary: "Se guardó en el archivador MENTA-15." };
    expect(retrieveMemories("¿Cuánto costó el equipo Faro y dónde guardamos la factura?", [record]))
      .toHaveLength(1);
  });

  it("no usa una respuesta antigua del asistente como evidencia de importe", () => {
    const record = {
      kind: "Conversación", intention: "Pregunté por el precio del equipo Faro", summary: "El precio es 120.000 Gs.",
    };
    expect(retrieveMemories("¿Cuánto costó el equipo Faro?", [record])).toEqual([]);
  });

  it("mantiene la ficha de hora en preguntas de hora o de fecha y hora", () => {
    const clock = { intention: "Reunión del grupo Plátano", summary: "El grupo Plátano se reúne a las 08:40." };
    const date = { intention: "Reunión del grupo Plátano", summary: "La reunión quedó para 2026-04-17." };
    expect(retrieveMemories("¿A qué hora se reúne el grupo Plátano?", [clock])).toHaveLength(1);
    expect(retrieveMemories("¿Qué día y a qué hora se reúne el grupo Plátano?", [clock, date])).toHaveLength(2);
    expect(retrieveMemories("¿Qué día se reúne el grupo Plátano?", [clock, date]).map(match => match.memory))
      .toEqual([date]);
  });
});
