import { describe, expect, it } from "vitest";
import { requestedAvatarPosture } from "./avatar-brain";

describe("órdenes del avatar por texto",()=>{
  it("distingue una petición explícita de silla, piso y levantarse",()=>{
    expect(requestedAvatarPosture("CEQIA, sentate en la silla.")).toBe("chair");
    expect(requestedAvatarPosture("¿Podés sentarte en el piso?")).toBe("floor");
    expect(requestedAvatarPosture("Levantate del piso, por favor.")).toBe("stand");
  });
  it("no confunde instrucciones negadas, citas ni preguntas generales con órdenes",()=>{
    expect(requestedAvatarPosture("No te sientes en el piso")).toBeNull();
    expect(requestedAvatarPosture("Explicame qué significa «sentate en el piso»")).toBeNull();
    expect(requestedAvatarPosture("¿Qué pasa si me siento en la silla?")).toBeNull();
  });
});
