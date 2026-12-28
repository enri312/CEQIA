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

it("una señal SNN de repaso no acredita una consulta a Gemma", () => {
  const a = createAttention();
  for (const value of [null, [0,0,1], [true,true,false], [true], [false,false,true,false]]) {
    a.spike(value);
    expect(a.step(.05,true).state).toBe("rest");
  }
  a.spike([false,false,true]);
  expect(a.step(.05,true).state).toBe("review");
  for (let i=0;i<33;i++) expect(a.step(.05,true).state).not.toBe("study");
  for (const phase of ["preparing","waiting"]) {
    a.lesson({enabled:true,phase});
    expect(a.step(.05,true).state).toBe("rest");
  }
  a.lesson({enabled:true,phase:"consulting"});
  expect(a.step(.05,true).state).toBe("study");
  a.lesson({enabled:true,phase:"completed"});
  expect(a.step(.05,true).state).toBe("rest");
});

it("el puntero, una pausa y el bloqueo cancelan las señales sin diferirlas", () => {
  const a = createAttention();
  a.spike([true,true,true]);
  a.lesson({enabled:true,phase:"checking"});
  a.notice(1,0);
  a.spike([true,true,true]);
  for(let i=0;i<6;i++) a.step(.05,true);
  expect(a.step(.05,true).state).toBe("orient");
  a.reset();
  a.lesson({enabled:true,phase:"checking"});
  a.lesson({enabled:false,phase:"disabled"});
  expect(a.step(.05,true).state).toBe("rest");
  a.spike([true,true,true]);
  expect(a.step(.05,false).state).toBe("blocked");
  expect(a.step(.05,true).state).toBe("rest");
});

it("relee un fallo solo durante la consulta y cede ante el puntero", () => {
  const a = createAttention();
  a.lesson({enabled:true,phase:"consulting",retryLessonId:"arithmetic-1"});
  expect(a.step(.05,true).state).toBe("retry");
  a.notice(1,0);
  expect(a.step(.05,true).state).not.toBe("retry");
  a.reset();
  a.lesson({enabled:true,phase:"checking"});
  expect(a.step(.05,true).state).toBe("study");
});
