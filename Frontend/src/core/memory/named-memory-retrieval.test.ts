import { describe, expect, it } from "vitest";
import { buildRetrievalQuery, retrieveMemories, selectRetrievableMemories } from "./memory-retrieval";

const north = {
  id: "north",
  intention: "Sala de la reunión Ciprés",
  summary: "SALA-17 figura en la ficha de la primera coordinación.",
};
const alternate = {
  id: "alternate",
  intention: "Coordinación de salas",
  summary: "En la reunión Ciprés se informó SALA-29 sin confirmar.",
};
const other = {
  id: "other",
  intention: "Sala confirmada de la reunión Cipresal",
  summary: "SALA-32 quedó confirmada para la reunión Cipresal.",
};
const query = "¿Cuál es la sala confirmada de la reunión Ciprés?";

describe("recuperación por tema identificado", () => {
  it("conserva ambas fichas del tema y excluye la sala de otra reunión", () => {
    const memories = [other, north, alternate];
    expect(selectRetrievableMemories(query, memories).eligibleMemories).toEqual([north, alternate]);
    expect(retrieveMemories(query, memories).map(match => match.memory.id).sort())
      .toEqual([alternate.id, north.id]);
  });

  it("no usa un nombre parecido ni una respuesta anterior del asistente como evidencia", () => {
    const previousReply = { ...other, id: "reply", kind: "Conversación", summary: north.intention };
    expect(selectRetrievableMemories(query, [previousReply, other]).eligibleMemories).toEqual([]);
  });

  it("conserva los dos temas cuando el turno los menciona explícitamente", () => {
    const query = "¿Qué salas tienen la reunión Ciprés y la reunión Cipresal?";
    expect(selectRetrievableMemories(query, [north, other]).eligibleMemories).toEqual([north, other]);
  });

  it("aplica el tema del turno actual aunque el historial mencione otra reunión", () => {
    const expanded = buildRetrievalQuery(query, [{ role: "user", text: other.intention }]);
    expect(retrieveMemories(expanded, [other, north], 3, query).map(match => match.memory.id))
      .toEqual([north.id]);
  });
});
