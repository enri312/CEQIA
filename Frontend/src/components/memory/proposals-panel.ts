import { contextualPlan, reasonLabels, type Preferences, entities, eligible, pairKey, parseProposal, type Episode } from "../../core/memory/proposals";

type Snapshot = {
  memory: { sessions: Episode[] };
  relations: { associations: { evidence: { recordId: string }[] }[] };
  graph: { nodes: { recordVersion:number; lifecycle: { recordId: string; recordSha256:string } }[] };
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

type Invoke = (command:string,args?:Record<string,unknown>)=>Promise<unknown>;
export async function showProposals(value: unknown, raw:unknown, invoke:Invoke, open=false) {
  const { memory, relations, graph } = value as Snapshot;
  const host = document.querySelector(".memory-associations");
  if (!host || !Array.isArray(memory?.sessions) || !graph?.nodes || !relations?.associations) return;
  host.querySelector(".episode-proposals")?.remove();
  const ids = new Set(graph.nodes.map(n => n.lifecycle.recordId));
  const records = memory.sessions.filter(r => eligible(r) && ids.has(r.id));
  const historyKeys = new Set(relations.associations.map(({ evidence: [a,b] }) => pairKey(a.recordId,b.recordId)));
  const prefs = raw as Preferences;
  if (!Array.isArray(prefs?.rejected)) {
    const error=document.createElement("p");
    error.className="episode-proposals";
    error.textContent="No se pudieron comprobar los rechazos. Actualizá las relaciones.";
    host.querySelector("header")?.after(error);
    return;
  }
  const panelPlan=await contextualPlan(records,historyKeys,prefs);
  if(!host.isConnected || host.querySelector(".episode-proposals")) return;
  const {suggestions,excluded,gap,prevented,active}=panelPlan;
  const panel = document.createElement("details");
  panel.open=open;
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
  function decision(parent:HTMLElement,pair:[string,string],reject:boolean,episodes:Episode[]=[]) {
    const button=add(parent,"button",reject?"Rechazar sugerencia":"Volver a permitir");
    button.type="button";
    const message=add(parent,"span","");
    message.setAttribute("role","status");
    let select:HTMLSelectElement|undefined;
    button.onclick=async()=>{
      if(!button.dataset.confirm) {
        button.dataset.confirm="yes";
        button.textContent=reject?"Confirmar rechazo":"Confirmar restitución";
        if(reject) {
          select=document.createElement("select");
          select.setAttribute("aria-label","Motivo del rechazo");
          select.add(new Option("Solo este par",""));
          for(const [id,label] of Object.entries(reasonLabels)) select.add(new Option(label,id));
          message.textContent="Motivo opcional · Se reutiliza solo para los mismos nombres identificables. ";
          message.append(select);
        }
        const cancel=add(parent,"button","Cancelar");
        cancel.type="button";
        cancel.onclick=()=>{
          delete button.dataset.confirm;
          button.textContent=reject?"Rechazar sugerencia":"Volver a permitir";
          message.replaceChildren(); select=undefined;
          cancel.remove();
        };
        return;
      }
      button.disabled=true;
      try {
        const evidence=episodes.map(r=>{
          const node=graph.nodes.find(n=>n.lifecycle.recordId===r.id)!;
          return {recordId:r.id,recordSha256:node.lifecycle.recordSha256,recordVersion:node.recordVersion,quote:r.intention.slice(0,400).trim()};
        });
        const updated=await invoke("set_association_preference",{decision:{
          reason:select?.value||null,pair,expectedRevision:prefs.revision,confirmed:true,reject,evidence
        }});
        if(panel.isConnected) await showProposals(value,updated,invoke,true);
      } catch { message.textContent="No se pudo guardar. Actualizá las relaciones y revisá las fichas."; }
    };
  }
  function offer(parent: HTMLElement, a: Episode, b: Episode, reason: string) {
    add(parent, "p", reason + " · Falta comprobar si hablan del mismo asunto.");
    const quotes = [a,b].map(r => r.intention.slice(0,400).trim());
    for (const [i,quote] of quotes.entries()) {
      const labels=entities(quote).labels;
      const hint=panelPlan.hints.get([a,b][i].intention);
      if(hint && !labels.includes(hint)) labels.push(hint);
      add(parent,"blockquote", (labels.length?"Posible "+labels.join(" y ")+" · ":"")+quote);
    }
    decision(parent,[a.id,b.id],true,[a,b]);
    const button = add(parent, "button", "Preparar revisión");
    button.type = "button";
    button.onclick = () => {
      const selects = host?.querySelectorAll<HTMLSelectElement>("fieldset select");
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
  if(prevented.size) add(panel,"p","Pares omitidos por motivos anteriores · "+prevented.size+". Revisá Pares rechazados para revertirlos.");
  if (gap) {
    add(panel,"p","Pregunta pendiente · " + gap.question);
    add(panel,"blockquote","Ficha común · " + gap.via.intention.slice(0,400));
  }
  for (const {a,b,terms} of suggestions) offer(panel, a,b, "Coincidencia sin confirmar · " + terms.join(", "));
  if(prefs.rejected.length) {
    const history=add(panel,"details","");
    history.className="rejected-pairs";
    add(history,"summary","Pares rechazados ("+prefs.rejected.length+")");
    const titles=new Map(records.map(r=>[r.id,r.intention.slice(0,100)]));
    for(const pair of prefs.rejected) {
      add(history,"p",pair.map(id=>titles.get(id)??"Ficha no disponible").join(" ↔ "));
      const key=pairKey(...pair);
      const rule=prefs.reasons?.find(r=>pairKey(...r.pair)===key);
      const count=[...prevented.values()].filter(id=>id===key).length;
      const state=active.has(key)?" · Regla activa · Pares omitidos "+count:" · Solo este par, sin identificación vigente";
      add(history,"p",rule?reasonLabels[rule.reason]+state:"Solo este par");
      decision(history,pair,false);
    }
  }
  host.querySelector("header")?.after(panel);
}
