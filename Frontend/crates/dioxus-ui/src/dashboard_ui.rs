use crate::dashboard_model::Payload;
use dioxus::prelude::*;
use futures_channel::mpsc::UnboundedReceiver;
use futures_util::StreamExt;
use serde_json::json;
use std::{cell::RefCell, rc::Rc};
use wasm_bindgen::JsValue;

#[derive(Clone)]
pub struct PageProps {
    pub initial: Payload,
    pub rx: Rc<RefCell<Option<UnboundedReceiver<Payload>>>>,
    pub on_action: js_sys::Function,
    pub on_ready: js_sys::Function,
}

impl PartialEq for PageProps {
    fn eq(&self, _: &Self) -> bool {
        true
    }
}

fn navigation(callback: js_sys::Function, screen: &'static str) -> impl FnMut(MouseEvent) {
    move |_| {
        let action = json!({ "type": "navigate", "value": screen }).to_string();
        let _ = callback.call1(&JsValue::NULL, &JsValue::from_str(&action));
    }
}

pub fn page(props: PageProps) -> Element {
    let mut payload = use_signal(|| props.initial.clone());
    let receiver = props.rx.clone();
    use_future(move || {
        let receiver = receiver.borrow_mut().take();
        async move {
            if let Some(mut receiver) = receiver {
                while let Some(next) = receiver.next().await {
                    payload.set(next);
                }
            }
        }
    });
    let ready = props.on_ready.clone();
    use_effect(move || {
        let _ = ready.call0(&JsValue::NULL);
    });

    let view = payload.read();
    let metrics = view.metrics();
    let ram_percent = view.ram_percent();
    let ram_style = format!("--dashboard-ram: {}deg", ram_percent.unwrap_or(0.0) * 3.6);
    let gauge_state = if ram_percent.is_some() { "reading" } else { "empty" };
    let daily_tools = [
        (
            "identificacion",
            &view.assets.conversation,
            "Conversación",
            "Pide ayuda por texto o por voz.",
        ),
        (
            "planificador",
            &view.assets.planner,
            "Planificador",
            "Revisa acciones y los pasos que requieren tu aprobación.",
        ),
        (
            "memoria",
            &view.assets.memory,
            "Memoria",
            "Consulta recuerdos, enseñanzas y aprendizaje.",
        ),
    ];
    let workspaces = [
        (
            "nucleo",
            &view.assets.volume,
            "Núcleo cognitivo",
            "Volumen, flujo y controles del comportamiento.",
        ),
        (
            "rostro",
            &view.assets.face,
            "Presencia y avatar",
            "Calibración facial, cuerpo y avatar local.",
        ),
        (
            "puentes",
            &view.assets.permissions,
            "Núcleo de gobernanza",
            "Capacidades y permisos, auditoría, procedimientos y habilidades.",
        ),
    ];

    rsx! {
        main { class: "ceqia-dashboard", "aria-labelledby": "dashboard-title",
            header { class: "dashboard-brand",
                img { src: view.assets.emblem.as_str(), width: "68", height: "68", alt: "" }
                div { class: "dashboard-brand-copy",
                    span { class: "dashboard-kicker", "ASISTENTE PERSONAL" }
                    h1 { id: "dashboard-title", "CEQIA" }
                    p { "Conversá, consultá tu memoria o revisá lo que está pasando." }
                }
                div { class: "dashboard-brand-actions",
                    button { r#type: "button", class: "dashboard-link", "data-destination": "configuracion",
                        onclick: navigation(props.on_action.clone(), "configuracion"),
                        "Configuración"
                    }
                }
            }
            div { class: "dashboard-overview",
                section { class: "dashboard-panel dashboard-assistant", "aria-labelledby": "dashboard-assistant-title",
                    header { class: "dashboard-panel-heading",
                        h2 { id: "dashboard-assistant-title", "Estado de CEQIA" }
                        button { r#type: "button", class: "dashboard-link", onclick: navigation(props.on_action.clone(), "actividad"),
                            "Ver actividad " span { "aria-hidden": "true", "↗" }
                        }
                    }
                    dl { class: "dashboard-assistant-summary",
                        div { class: "dashboard-assistant-engine",
                            dt {
                                span { class: "dashboard-assistant-icon", "aria-hidden": "true",
                                    svg { view_box: "0 0 24 24",
                                        rect { x: "6", y: "6", width: "12", height: "12", rx: "3" }
                                        rect { x: "10", y: "10", width: "4", height: "4", rx: "1" }
                                        path { d: "M9 3v3m6-3v3M9 18v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3" }
                                    }
                                }
                                span { "Motor seleccionado" }
                            }
                            dd { "{view.assistant.provider}" }
                        }
                        div { class: "dashboard-assistant-stat", "data-stat": "memory",
                            dt {
                                span { class: "dashboard-assistant-icon", "aria-hidden": "true",
                                    svg { view_box: "0 0 24 24",
                                        path { d: "m12 4 8 4-8 4-8-4 8-4Zm-8 8 8 4 8-4m-16 4 8 4 8-4" }
                                    }
                                }
                                span { "Recuerdos disponibles" }
                            }
                            dd { span { key: "memory-{view.assistant.memory_count}", "{view.assistant.memory_count}" } }
                        }
                        div { class: "dashboard-assistant-stat", "data-stat": "activity",
                            dt {
                                span { class: "dashboard-assistant-icon", "aria-hidden": "true",
                                    svg { view_box: "0 0 24 24",
                                        path { d: "M3 12h4l3-6 4 12 3-6h4" }
                                    }
                                }
                                span { "Eventos de esta sesión" }
                            }
                            dd { span { key: "events-{view.assistant.event_count}", "{view.assistant.event_count}" } }
                        }
                    }
                }
                section { class: "dashboard-panel dashboard-system", "aria-labelledby": "dashboard-system-title",
                    header { class: "dashboard-panel-heading",
                        h2 { id: "dashboard-system-title", "Estado del equipo" }
                        span { class: "dashboard-reading-status", role: "status", "data-tone": view.reading_tone(),
                            i { "aria-hidden": "true" }
                            "{view.reading_status()}"
                        }
                    }
                    div { class: "dashboard-system-content",
                        dl { class: "dashboard-metrics",
                            for row in metrics {
                                div { class: "dashboard-metric", key: "{row.label}", "data-metric": row.symbol,
                                    dt { span { "aria-hidden": "true", "{row.symbol}" } "{row.label}" }
                                    dd { "{row.value}" if let Some(detail) = row.detail { small { "{detail}" } } }
                                    if let Some(ratio) = row.ratio {
                                        div { class: "dashboard-metric-meter", "aria-hidden": "true",
                                            i { style: format!("transform: scaleX({})", ratio / 100.0) }
                                        }
                                    }
                                }
                            }
                        }
                        div { class: "dashboard-gauge", style: "{ram_style}", "data-state": gauge_state, "aria-hidden": "true",
                            div { class: "dashboard-gauge-ring" }
                            div { class: "dashboard-gauge-marker" }
                            div { class: "dashboard-gauge-value",
                                strong { "{view.ram_text()}" }
                                span { if ram_percent.is_some() { "RAM en uso" } else { "RAM sin lectura" } }
                            }
                        }
                    }
                }
            }
            for (id, label, description, kind, cards) in [
                ("dashboard-daily-title", "Accesos rápidos", "Lo que usás en el día a día.", "daily", daily_tools),
                ("dashboard-workspace-title", "Áreas de trabajo", "Dónde podés revisar y ajustar cómo funciona CEQIA.", "workspace", workspaces),
            ] {
                section { key: "{id}", class: "dashboard-workspace", "data-group": kind, "aria-labelledby": id,
                    header { class: "dashboard-section-heading", h2 { id, "{label}" } p { "{description}" } }
                    ul { class: "dashboard-shortcuts",
                        for (screen, icon, title, detail) in cards {
                            li { key: "{screen}",
                                button { r#type: "button", class: "dashboard-panel dashboard-shortcut", "data-destination": screen, onclick: navigation(props.on_action.clone(), screen),
                                    span { class: "dashboard-shortcut-icon",
                                        img { src: icon.as_str(), width: "68", height: "68", alt: "" }
                                    }
                                    span { class: "dashboard-shortcut-text", strong { "{title}" } small { "{detail}" } }
                                    span { class: "dashboard-arrow", "aria-hidden": "true", "→" }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
