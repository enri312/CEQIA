import { describe, expect, it } from "vitest";
import { buildRetrievalQuery, retrieveMemories } from "./memory-retrieval";

const purchase = {
  id: "sierra-factura",
  intention: "Factura del equipo Sierra",
  summary: "La factura del equipo Sierra está en ÁLAMO-28.",
};
const backup = {
  id: "sierra-respaldo",
  intention: "Respaldo de datos del equipo Sierra",
  summary: "La copia de seguridad del equipo Sierra está en NOGAL-17.",
};

describe("recuperación de comprobantes de compra", () => {
  it("prioriza el comprobante ante una paráfrasis con el mismo equipo", () => {
    const query = "¿Dónde quedó el justificante de la compra del equipo Sierra?";
    expect(retrieveMemories(query, [backup, purchase]).map(match => match.memory.id))
      .toEqual([purchase.id]);
  });

  it("no presenta un respaldo como evidencia cuando falta el comprobante", () => {
    expect(retrieveMemories("¿Dónde guardamos el comprobante de adquisición de Sierra?", [backup]))
      .toEqual([]);
  });

  it("conserva el respaldo si el mensaje pide los dos documentos", () => {
    const query = "¿Dónde guardamos la factura y el resguardo del equipo Sierra?";
    expect(retrieveMemories(query, [backup, purchase]).map(match => match.memory.id))
      .toEqual(expect.arrayContaining([backup.id, purchase.id]));
  });

  it("usa el tipo de documento del turno actual aunque el historial pida otro", () => {
    const message = "¿Dónde está el respaldo del equipo Sierra?";
    const query = buildRetrievalQuery(message, [{ role: "user", text: "Necesito la factura del equipo Sierra." }]);
    expect(retrieveMemories(query, [purchase, backup], 3, message)[0]?.memory.id).toBe(backup.id);
  });
});
