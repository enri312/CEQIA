import { it, expect, vi } from "vitest";
import { createVolumeTransport, type VolumeInputs } from "./volume-transport";

const events = vi.hoisted(() => ({ listen: vi.fn(), off: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: events.listen }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: () => new Promise(() => {}) }));
vi.mock("../shared/polling", () => ({ startSerializedPolling: () => () => {} }));

it("conecta la SNN en escritorio, caduca a los ocho segundos y desconecta al salir", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", {matchMedia: () => ({matches:false, addEventListener:vi.fn(), removeEventListener:vi.fn()})});
  events.listen.mockResolvedValue(events.off);
  const volume = createVolumeTransport("test", () => ({
    desktopApp:true, learningReady:false, onRefreshLearning:vi.fn(),
    snapshot:{memoryNodes:[], affectChannels:[], retrievedMemory:{phase:"idle", ids:[]}},
  } as unknown as VolumeInputs));
  try {
    let nodes: string[] = [];
    volume.dispatch('{"type":"connect"}', value => {
      const message = value as {type:string,projection:{nodes:{id:string}[]}};
      if (message.type === "projection") nodes = message.projection.nodes.map(n => n.id);
    });
    await Promise.resolve();
    const [name, emit] = events.listen.mock.calls[0];
    expect(name).toBe("idle-snn-spikes");
    emit({payload:[false,true,false]});
    expect(nodes).toEqual(["process:snn-1"]);
    vi.advanceTimersByTime(7999);
    expect(nodes).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(nodes).toEqual([]);
  } finally {
    volume.dispose();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
  expect(events.off).toHaveBeenCalledOnce();
});
