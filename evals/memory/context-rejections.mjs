// Run against the shared projection used by desktop and Obsidian. No personal stores.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { contextualPlan, pairKey } from "../../Frontend/src/core/memory/proposals.ts";

const cases = [
  ["people","Contacto","Luis Fernández","Luis Campos"],
  ["people","Contacto","Vera Solís","Vera Mendoza"],
  ["places","Lugar","Puerto Norte","Puerto Sur"],
  ["places","Lugar","Santa Clara","Santa Elena"],
  ["objects","Objeto","Motor Azul","Motor Blanco"],
  ["objects","Objeto","Sensor Exterior","Sensor Interior"],
];

const episode = (intention,i)=>({
  id:String(i),kind:"Conversación",memoryType:"episodic",memoryStatus:"confirmed",intention,
});
const noise=Array.from({length:4996},(_,i)=>episode("Distractor "+i,i+4));
for(const [reason,label,left,right] of cases) {
  const rows=[label+" "+left,label+" "+right,"Entrega de "+left,"Entrega de "+right].map(episode);
  const records=[...rows,...noise];
  const prefs={revision:1,rejected:[["0","1"]]};
  const run=()=>contextualPlan(records,new Set(),prefs);
  const before=await run();
  const wrong=[["0","3"],["1","2"],["2","3"]].map(([a,b])=>pairKey(a,b));
  const errors=plan=>plan.suggestions.filter(({a,b})=>wrong.includes(pairKey(a.id,b.id))).length;
  assert.equal(errors(before),3);
  prefs.reasons=[{pair:["0","1"],reason,quotes:rows.slice(0,2).map(r=>
    "sha256:"+createHash("sha256").update(r.intention).digest("hex"))}];
  const after=await run();
  assert.equal(errors(after),0);
  assert.equal(after.prevented.size,3);
  assert.deepEqual(after.links.map(({a,b})=>pairKey(a.id,b.id)),[pairKey("0","2"),pairKey("1","3")]);
  assert.equal(after.suggestions.length,2);
  rows[0].intention+=" corregido";
  const changed=await run();
  assert.equal(changed.active.size,0);
  assert(changed.excluded.has(pairKey("0","1")));
  console.log(reason,left,right,"· cruces",errors(before),"→",errors(after),"· coincidencias",after.links.length);
}
