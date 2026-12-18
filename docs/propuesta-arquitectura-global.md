# 🏛️ Diseño Arquitectónico Global — CEQIA

**Autor y Propietario:** Carlos Nuñez  
**Fecha:** 20 de noviembre de 2026  
**Documento Maestro:** 0.65 · **Versión:** 0.1.0  
**Dirección arquitectónica:** puertos y adaptadores por módulo funcional, con datos locales y permisos explícitos.

---

## 1. Estado del proyecto

La [verificación posterior a la migración](../Roadmap.md) registró 825 pruebas frontend, 41 de Obsidian, respaldo y privacidad, 478 Rust y 29 Python aprobadas. Hubo 35 casos omitidos en esas suites. La aceptación de voz y proveedores de uso cotidiano sigue en R9.

1. **Backend (`Backend/src-tauri/src/`):**
   - Antes del piloto había 49 archivos `.rs` en el primer nivel. Memoria, permisos, autoestudio y otros módulos ya tienen submódulos. Algunos archivos aún reúnen el comando Tauri, la lógica y las lecturas del sistema.
2. **Frontend (`Frontend/`):**
   - `Frontend/src/main.ts` inicia la raíz en `Frontend/crates/dioxus-ui/src/app.rs`. La interfaz activa usa Dioxus/WASM y adaptadores TypeScript para el WebView y la recuperación cuando falla WebAssembly. La antigua interfaz React y sus pruebas están archivadas en `Frontend/src/Legacy/`.
3. **Adaptadores y Scripts (`Backend/adapters/`, `scripts/`):**
   - Hay scripts de Python, CJS, MJS y Bash distribuidos entre `Backend/adapters/`, `scripts/testing/`, `scripts/obsidian/`, etc.
4. **Almacenamiento (`data/` vs `runtime/`):**
   - `data/` guarda memoria, auditoría y la bóveda Obsidian.
   - `runtime/` reúne modelos, ejecutables, recursos instalados y artefactos locales de prueba.

---

## 2. Fronteras propuestas

El diagrama muestra los flujos de llamada que orientan los cambios. Dentro de cada módulo, las reglas y los casos de uso pueden probarse con entradas controladas. Los adaptadores implementan los puertos y llevan las dependencias de Tauri, el sistema operativo, el almacenamiento y los proveedores. Un trait se incorpora cuando facilita una sustitución real o una prueba.

```mermaid
graph TD
    subgraph PRESENTATION ["1. Capa de Presentación (Frontend Dioxus / WASM)"]
        UI_Views["Vistas Dioxus (Dashboard, Conversación, Memoria, Gobernanza, etc.)"]
        UI_State["Gestores de Sesión en Rust (app.rs, conversation_session, etc.)"]
        UI_Bridges["Puentes de Plataforma (WebAudio, Canvas 3D, Three.js VRM)"]
    end

    subgraph DRIVERS ["2. Capa de Entrada / Controladores Desktop (Tauri IPC)"]
        TauriHandlers["Comandos IPC de Tauri, registrados en lib.rs"]
    end

    subgraph USECASES ["3. Capa de Aplicación / Casos de Uso (Application Services)"]
        UC_Chat["Diálogo y Recuperación Contextual"]
        UC_Memory["Ciclo de Vida de Memoria y Consolidación"]
        UC_Study["Coordinador de Autoestudio y Progreso"]
        UC_Perms["Gestión de Permisos y Concesión de Grants"]
        UC_Tasks["Planificador de Tareas e Intenciones"]
    end

    subgraph DOMAIN ["4. Capa de Dominio Puro (Core Entities & Rules)"]
        Ent_Memory["Modelos de Memoria (Record, Layer, Lifecycle, Conflicto)"]
        Ent_Graph["Grafo de Conocimiento (Nodos, Aristas, Citas literales)"]
        Ent_Caps["Capacidades y Políticas de Riesgo"]
        Ent_Audit["Eventos R3 con rotación de archivos"]
        Rules["Reglas de permiso, vigencia y cita literal según la operación"]
    end

    subgraph PORTS ["5. Puertos (Interfaces / Abstracciones Rust)"]
        Port_Llm["LlmInferencePort"]
        Port_Asr["SpeechRecognitionPort"]
        Port_Tts["VoiceSynthesisPort"]
        Port_Storage["Puerto de persistencia si hace falta"]
        Port_System["DesktopSystemPort"]
    end

    subgraph ADAPTERS ["6. Adaptadores de Infraestructura (Implementaciones)"]
        Adapt_Gemma["Ollama o servidor local llama.cpp con Gemma"]
        Adapt_Whisper["Whisper.cpp (Proceso hijo CPU)"]
        Adapt_Fish["Fish Audio con envío autorizado"]
        Adapt_Json["Almacenamiento Atómico JSON / JSONL"]
        Adapt_WinMedia["Windows Media / Spotify API"]
    end

    PRESENTATION --> DRIVERS
    DRIVERS --> USECASES
    USECASES --> DOMAIN
    USECASES --> PORTS
    PORTS --> ADAPTERS
    ADAPTERS --> DOMAIN
```

---

## 3. Estructura y primer incremento

### A. Backend por función

Organizar cada módulo en su propia carpeta cuando se distingan responsabilidades
concretas. El piloto utiliza la consulta de solo lectura que alimenta el Dashboard.

```text
Backend/src-tauri/src/
├── lib.rs                 # Registra system_overview
└── system_overview/
    ├── mod.rs             # Comando Tauri y acceso desde la ventana principal
    ├── sampler.rs         # Muestreo, caché y respuesta del Dashboard
    └── platform.rs        # Lecturas de disco y energía por plataforma
```

El piloto conserva el comando IPC, las claves y valores opcionales de la respuesta,
la política de acceso, el intervalo de muestreo y el comportamiento de cada
plataforma. El [ensayo nativo](../scripts/testing/dioxus-native-smoke.mjs)
comprueba la forma de la respuesta y su uso en el Dashboard.

Memoria, permisos, autoestudio e inferencia se revisan después por separado. Los
cambios de esquemas y nomenclatura requieren una evaluación propia de compatibilidad
con los clientes y datos que ya existen.

### B. Frontend Dioxus y puentes del WebView

La raíz Dioxus y los adaptadores en TypeScript ya están activos. Mantener
`main.ts` como entrada y revisar agrupaciones por pantalla sólo cuando haya
evidencia de que simplifican el mantenimiento. Los respaldos interactivos
pertenecen al comportamiento a preservar. La retirada del archivo histórico
`Legacy` requiere comprobar qué pruebas siguen usando sus componentes.

### C. Datos, recursos locales y adaptadores

- `data/` guarda memoria, auditoría y Obsidian. Git conserva las guías y los marcadores permitidos.
- `runtime/` guarda los recursos instalados y los artefactos locales. Conservar la evidencia de pruebas hasta cerrar la revisión y limpiar únicamente los temporales identificados.
- `Backend/adapters/` mantiene los adaptadores Python. El próximo traspaso de formateo Obsidian sigue el [plan Node.js y Python](architecture/REPARTO_NODE_PYTHON.md#próximo-incremento) y se prueba por separado.
- La auditoría agrega eventos en JSONL y rota sus archivos según el límite configurado. Los servicios remotos operan con la autorización correspondiente.

## 4. Plan de transición

| Paso | Alcance | Criterio de cierre |
|---|---|---|
| 0 | Registrar el arranque Dioxus ya completado. | La entrada activa, los respaldos y el archivo histórico están descritos en la [guía frontend](../Frontend/README.md). |
| 1 | Separar el comando, el muestreo y las lecturas por plataforma de `system_overview`. | Prueba nativa del Dashboard en Windows con datos aislados y compilación en Ubuntu mediante CI. |
| 2 | Elegir el siguiente módulo por acoplamiento y pruebas existentes. | Un cambio por módulo, con IPC y persistencia compatibles y una ruta de reversión por commit. |
| 3 | Evaluar cambios de contrato con ejemplos de versiones previas. | Los cambios que requieran migración cuentan con pruebas de compatibilidad y recuperación. |

El piloto de arquitectura avanza junto con las mejoras de esta propuesta. La
aceptación con voz, Spotify y el ciclo personal de autoestudio conserva sus
propios criterios en el [Roadmap](../Roadmap.md).

El piloto `52af0d1` pasó la compilación y la prueba nativa del Dashboard en
Windows. La validación en Ubuntu queda registrada en el
[ensayo de CI](https://github.com/enri312/alice-continuum/actions/runs/44669380848).
