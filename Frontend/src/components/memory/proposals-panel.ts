import { discover, missingBridge, eligible, pairKey, parseProposal, type Episode } from "../../core/memory/proposals";

type Snapshot = {
  memory: { sessions: Episode[] };
  relations: { associations: { evidence: { recordId: string }[] }[] };
  graph: { nodes: { lifecycle: { recordId: string } }[] };
};

async function resolveLinks(records: Episode[], hashes: string[]) {
  const result = new Map<string, Episode>();
  for (let i = 0; i < records.length && result.size < 2; i += 100) {
    await Promise.all(records.slice(i, i + 100).map(async r => {
      const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(r.id));
      const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
      if (hashes.includes(hash)) result.set(hash, r);
    }));
  }
  return hashes.map(hash => result.get(hash));
}

// This panel can only fill the existing review form. It has no IPC capability.
export function showProposals(value: unknown) {
  const { memory, relations, graph } = value as Snapshot;
  const host = document.querySelector(".memory-associations");
  if (!host || !Array.isArray(memory?.sessions) || !graph?.nodes || !relations?.associations) return;
  host.querySelector(".episode-proposals")?.remove();
  const ids = new Set(graph.nodes.map(n => n.lifecycle.recordId));
  const records = memory.sessions.filter(r => eligible(r) && ids.has(r.id));
  const excluded = new Set(relations.associations.map(({ evidence: [a,b] }) => pairKey(a.recordId,b.recordId)));
  const suggestions = discover(records, excluded);
  const panel = document.createElement("details");
  panel.className = "episode-proposals";
  function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, text: string) {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  }
  add(panel, "summary", "Sugerencias locales (" + suggestions.length + ") · Proponer desde Obsidian");
  add(panel, "p", "Pegá dos enlaces del índice separados por →. Solo se usarán las fichas locales actuales.");
  const input = add(panel, "input", "");
  input.maxLength = 700;
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = "Enlace → enlace";
  input.setAttribute("aria-label", "Enlaces de Obsidian");
  const lookup = add(panel, "button", "Buscar fichas");
  lookup.type = "button";
  const result = add(panel, "div", "");
  result.setAttribute("aria-live", "polite");
  function offer(parent: HTMLElement, a: Episode, b: Episode, reason: string) {
    add(parent, "p", reason + " · Falta comprobar si hablan del mismo asunto.");
    const quotes = [a,b].map(r => r.intention.slice(0,400).trim());
    for (const quote of quotes) add(parent, "blockquote", quote);
    const button = add(parent, "button", "Preparar revisión");
    button.type = "button";
    button.onclick = () => {
      const selects = host?.querySelectorAll("select");
      const fields = host?.querySelectorAll("textarea");
      if (selects?.length !== 2 || fields?.length !== 2 || selects[0].matches(":disabled")) return;
      [a,b].forEach((r,i) => {
        selects[i].value = r.id;
        selects[i].dispatchEvent(new Event("change", { bubbles: true }));
      });
      requestAnimationFrame(() => {
        if (!panel.isConnected || selects[0].value !== a.id || selects[1].value !== b.id) return;
        fields.forEach((field,i) => {
          field.value = quotes[i];
          field.dispatchEvent(new Event("input", { bubbles: true }));
        });
        panel.open = false;
        fields[0].focus();
      });
    };
  }
  lookup.onclick = async () => {
    result.replaceChildren();
    const hashes = parseProposal(input.value);
    if (!hashes) { result.textContent = "Usá dos enlaces distintos del índice de recuerdos registrados."; return; }
    input.value = "";
    lookup.disabled = true;
    try {
      const [a,b] = await resolveLinks(records, hashes);
      if (!a || !b || excluded.has(pairKey(a.id,b.id))) result.textContent = "Fichas no disponibles o relación ya registrada. Revisá el historial.";
      else offer(result, a,b,"Propuesta de Obsidian");
    } catch { result.textContent = "No se pudieron comprobar los enlaces."; }
    finally { lookup.disabled = false; }
  };
  const gap = missingBridge(suggestions, excluded);
  if (gap) {
    add(panel,"p","Pregunta pendiente · " + gap.question);
    add(panel,"blockquote","Ficha común · " + gap.via.intention.slice(0,400));
  }
  for (const {a,b,terms} of suggestions) offer(panel, a,b, "Coincidencia sin confirmar · " + terms.join(", "));
  host.querySelector("header")?.after(panel);
}
