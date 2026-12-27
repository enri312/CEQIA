import { expect, it } from "vitest";
import { createAttention } from "./avatar-attention";

it("ignora el paso breve, orienta con límites y regresa al reposo", () => {
  const a = createAttention();
  a.notice(10,-10);
  expect(a.step(.05,true).yaw).toBe(0);
  for(let i=0;i<20;i++) a.step(.05,true);
  const f = a.step(.05,true);
  expect(f.state).toBe("orient");
  expect(f.yaw).toBeGreaterThan(.15);
  expect(f.yaw).toBeLessThanOrEqual(.18);
  expect(f.pitch).toBeGreaterThanOrEqual(-.085);
  for(let i=0;i<90;i++) a.step(.05,true);
  expect(a.step(.05,true)).toEqual({state:"rest",yaw:0,pitch:0});
});

it("alternancia en reposo y prioridad del control manual sin movimiento residual", () => {
  const a = createAttention();
  for(let i=0;i<230;i++) a.step(.05,true);
  expect(a.step(.05,true).yaw).toBeGreaterThan(.08);
  for(let i=0;i<360;i++) a.step(.05,true);
  expect(a.step(.05,true).yaw).toBeLessThan(-.08);
  expect(a.step(.05,false)).toEqual({state:"blocked",yaw:0,pitch:0});
  expect(a.step(.05,true).state).toBe("rest");
});
