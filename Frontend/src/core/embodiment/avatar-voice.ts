import {previewVoiceOutput,confirmVoiceOutput,cancelVoiceOutput} from "../conversation/conversation-transport";
import {lipFrame} from "./avatar-reaction";

export function avatarVoice(form:HTMLElement) {
  const box=document.createElement("section"), action=document.createElement("button"),
    info=document.createElement("p"), cancel=document.createElement("button"), audio=document.createElement("audio");
  action.type=cancel.type="button";
  action.textContent="Revisar voz de Fish Audio";
  cancel.textContent="Cancelar voz";
  info.setAttribute("role","status");
  audio.controls=true;
  box.append(info,action,cancel,audio);
  form.append(box);
  box.hidden=audio.hidden=cancel.hidden=true;
  let generation=0, exchange="", request="", url="";
  let context:AudioContext|undefined, meter:AnalyserNode|undefined;
  const bytes=new Uint8Array(512);
  function reset(id=""){
    generation++;
    if(request)void cancelVoiceOutput(request).catch(()=>{});
    request="";
    exchange=id;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    if(url)URL.revokeObjectURL(url);
    url="";
    box.hidden=!id;
    cancel.hidden=audio.hidden=true;
    action.hidden=action.disabled=false;
    action.textContent="Revisar voz de Fish Audio";
    info.textContent="";
  }
  cancel.onclick=()=>reset(exchange);
  action.onclick=async()=>{
    const token=generation;
    action.disabled=true;
    try{
      if(!request){
        const review=await previewVoiceOutput(exchange);
        if(token!==generation||review.exchangeId!==exchange){
          await cancelVoiceOutput(review.requestId);
          if(token===generation)throw Error();
          return;
        }
        request=review.requestId;
        info.textContent=review.spokenText;
        cancel.hidden=false;
        action.textContent=review.localClip==="available"?"Reproducir copia local":"Autorizar envío a Fish Audio";
        if(!review.canConfirm)info.textContent+=" · Revisá la clave y el perfil de voz en Configuración.";
        action.disabled=!review.canConfirm;
        return;
      }
      if(!context){
        context=new AudioContext();
        meter=context.createAnalyser();
        meter.fftSize=bytes.length;
        context.createMediaElementSource(audio).connect(meter).connect(context.destination);
      }
      await context.resume();
      if(token!==generation)return;
      const id=request;
      request="";
      info.textContent="Preparando voz…";
      const clip=await confirmVoiceOutput(id);
      if(token!==generation)return;
      if(clip.requestId!==id)throw Error();
      url=URL.createObjectURL(new Blob([Uint8Array.from(atob(clip.audioBase64),c=>c.charCodeAt(0))],{type:clip.mimeType}));
      audio.src=url;
      audio.hidden=false;
      action.hidden=true;
      info.textContent=clip.localClip==="reused"?"Voz local de Fish Audio":"Fish Audio";
      await audio.play().catch(()=>{if(token===generation)info.textContent="Pulsá reproducir para escuchar la voz."});
    }catch{
      if(token===generation){
        reset(exchange);
        info.textContent="No se pudo preparar la voz. Revisá la configuración de Fish Audio y la conexión.";
      }
    }
  };
  return {
    reset,
    get playing(){return !audio.paused&&!audio.ended&&audio.readyState>=2},
    lips(){
      if(!meter||!this.playing)return { level: 0, bright: 0 };
      meter.getByteTimeDomainData(bytes);
      return lipFrame(bytes, meter.context.sampleRate);
    },
    dispose(){reset();void context?.close();box.remove()}
  };
}
