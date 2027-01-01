// Only the explicit action button resolves true. Stop, timeout and Escape cancel.
export function confirmVoiceApp(name: string, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise(resolve => {
    const dialog = document.createElement("dialog");
    dialog.style.cssText = "color:#e6f3ff;background:#101c30;border:1px solid #528999;border-radius:16px;padding:24px;font:inherit";
    dialog.setAttribute("aria-label", "Confirmar apertura de " + name);
    const title = document.createElement("strong");
    title.textContent = "¿Abrir " + name + "?";
    const detail = document.createElement("p");
    detail.textContent = "Escucha en pausa. Se cancela en 12 segundos.";
    const cancel = document.createElement("button");
    const open = document.createElement("button");
    cancel.textContent = "Cancelar";
    cancel.autofocus = true;
    open.textContent = "Abrir " + name;
    for (const button of [cancel, open]) {
      button.type = "button";
      button.style.cssText = "font:inherit;color:inherit;background:#20344d;border:0;border-radius:8px;padding:9px 14px;margin-right:8px;cursor:pointer";
    }
    open.style.background = "#14665f";
    const dismiss = () => finish(false);
    const timer = setTimeout(dismiss, 12000);
    function finish(approved: boolean) {
      clearTimeout(timer);
      signal.removeEventListener("abort", dismiss);
      dialog.onclose = null;
      dialog.close();
      dialog.remove();
      resolve(approved && !signal.aborted);
    }
    signal.addEventListener("abort", dismiss, { once: true });
    cancel.onclick = dismiss;
    open.onclick = () => finish(true);
    dialog.onclose = dismiss;
    dialog.append(title, detail, cancel, open);
    document.body.append(dialog);
    try { dialog.showModal(); } catch { dismiss(); }
  });
}
