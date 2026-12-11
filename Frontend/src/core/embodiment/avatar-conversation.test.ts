import { expect, it, vi } from "vitest";
import { emptyMemoryRetrieval } from "../memory/retrieval-observation";
import { avatarConversationActivity, mountAvatarConversation } from "./avatar-conversation";

const source = vi.hoisted(() => ({ read: vi.fn(), subscribe: vi.fn() }));
vi.mock("../conversation/conversation-session", () => ({
  conversationSnapshot: source.read,
  subscribeToConversation: source.subscribe,
}));

it("indica las fichas sólo cuando la respuesta tiene un contexto completo", () => {
  const retrieval = { ...emptyMemoryRetrieval("responded"), responseId: "turno", count: 2 };
  expect(avatarConversationActivity({ pending: false, messages: [], retrieval: { ...retrieval, contextMode: "full" } }))
    .toMatchObject({ phase: "response", label: expect.stringContaining("2 fichas") });
  expect(avatarConversationActivity({ pending: false, messages: [], retrieval: { ...retrieval, contextMode: "limited" } }).label)
    .not.toContain("fichas");
  expect(avatarConversationActivity({ pending: true, messages: [], retrieval }).phase).toBe("processing");
});

it("conecta y desconecta el observador del visor", () => {
  const node = { className: "", dataset: {} as DOMStringMap, textContent: "", setAttribute: vi.fn(), remove: vi.fn() };
  const host = { closest: () => null, append: vi.fn() };
  const unsubscribe = vi.fn();
  source.subscribe.mockReturnValueOnce(unsubscribe);
  source.read.mockReturnValue({ pending: false, retrieval: emptyMemoryRetrieval(), messages: [] });
  vi.stubGlobal("document", { createElement: () => node });
  try {
    const avatar = mountAvatarConversation(host as unknown as HTMLElement);
    expect(node.dataset.phase).toBe("idle");
    source.read.mockReturnValue({ pending: true, retrieval: emptyMemoryRetrieval("sending"), messages: [] });
    source.subscribe.mock.calls[0][0]();
    expect(avatar.processing).toBe(true);
    avatar.dispose();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(node.remove).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
