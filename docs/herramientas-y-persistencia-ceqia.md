# Herramientas Tecnológicas y Evolución de Persistencia para CEQIA

Este documento consolida las herramientas locales evaluadas para resolver los pendientes del Roadmap de CEQIA sin vulnerar sus principios fundamentales: **local-first**, **denegación predeterminada**, **autorización con alcance visible (R2)**, **auditoría unificada (R3)** y **trazabilidad criptográfica**.

---

## 1. 🎙️ faster-whisper — ASR más rápido y preciso

**Problema que resuelve:** Whisper `small` en CPU tarda y sustituye palabras en órdenes breves o voz baja.

| Aspecto | Detalle |
|---|---|
| **Qué es** | Reimplementación de Whisper con CTranslate2. Mismos pesos, hasta 4× más rápido |
| **Ventaja clave** | Permite usar `medium` o `large-v3` con latencia similar al `small` actual, especialmente con cuantización INT8 en CPU o GPU NVIDIA |
| **Instalación** | `pip install faster-whisper` en `local/venv` |
| **Integración** | Script Python que recibe WAV por `stdin` y devuelve texto por `stdout` — idéntico contrato que `whisper-cli.exe`. Rust lo invoca como proceso hijo acotado en RAM |
| **Gobierno** | ✅ Mismo contrato de E/S. Se registra como capacidad R1. Auditoría R3 sin cambios |

```python
# Ejemplo mínimo del adaptador que Rust invocaría
import sys
from faster_whisper import WhisperModel

model = WhisperModel("medium", device="cpu", compute_type="int8")
segments, _ = model.transcribe(sys.stdin.buffer, language="es", beam_size=5)
print(" ".join(s.text for s in segments).strip())
```

> [!TIP]
> Es la mejora de menor fricción y mayor impacto para R9. Con INT8 en CPU, `medium` en `faster-whisper` es más rápido que `small` en `whisper.cpp` estándar y resuelve las sustituciones de palabras en español.

---

## 2. 🔔 openWakeWord — Activación acústica "CEQIA"

**Problema que resuelve:** CEQIA actualmente transcribe todo el audio para buscar "CEQIA" en el texto. Con música de fondo o ruido ambiente, Whisper consume CPU innecesariamente y genera falsos positivos.

| Aspecto | Detalle |
|---|---|
| **Qué es** | Detector de wake words en Python con TFLite / ONNX (licencia Apache 2.0) |
| **Ventaja clave** | Detecta "CEQIA" acústicamente en ~10 ms, antes de activar Whisper. Ahorra todo el pipeline ASR cuando no se habla a CEQIA |
| **Entrenamiento** | Script automatizado: se entrena un modelo `.onnx` para "CEQIA" con TTS sintético y mezclas de ruido en pocos minutos |
| **Instalación** | `pip install openwakeword` en `local/venv` |
| **Integración** | Proceso ligero que procesa el stream en paralelo a RNNoise. Al detectar "CEQIA", señaliza a Rust para iniciar la toma de ASR |
| **Gobierno** | ✅ Observación pura, no ejecuta acciones externas. Capacidad R1 tipo `observation`. No modifica memoria |

```mermaid
flowchart LR
    subgraph "Flujo Actual"
        A["Micrófono"] --> B["RNNoise"] --> C["Whisper\n(siempre)"] --> D["Buscar 'CEQIA'\nen texto"]
    end
    subgraph "Flujo Optimizado con openWakeWord"
        E["Micrófono"] --> F["RNNoise"] --> G["openWakeWord\n(~10 ms)"]
        G -->|"'CEQIA' detectado"| H["Whisper\n(solo con trigger)"]
        G -->|"No detectado"| I["Ignorar"]
    end
```

---

## 3. 🔍 sentence-transformers + FAISS — Búsqueda semántica local

**Problema que resuelve:** El RAG actual de CEQIA es léxico con reranqueo manual por Gemma. Los embeddings de Gemma fueron rechazados en R8.3 por dispersión. Un modelo dedicado permite calcular proximidad semántica real.

| Aspecto | Detalle |
|---|---|
| **Qué es** | `sentence-transformers`: proyecta texto a espacios vectoriales densos. `FAISS`: índice de búsqueda vectorial rápida |
| **Modelo recomendado** | `paraphrase-multilingual-MiniLM-L12-v2` — multilingüe (español), 118M params, corre en CPU, vectores de 384 dimensiones |
| **Instalación** | `pip install sentence-transformers faiss-cpu` en `local/venv` |
| **Integración** | Script Python auxiliar que genera embeddings de `records.json` y devuelve los $N$ más relevantes para una consulta |
| **Gobierno** | ✅ Solo lectura sobre `records.json`. Los resultados se presentan con procedencia explícita y no alteran la memoria |

---

## 4. 🧠 spaCy — Análisis sintáctico y extracción de entidades

**Problema que resuelve:** Pérdida de verbos de acción en órdenes habladas breves (ej. "CEQIA pausa Spotify") y ambigüedad de pronombres en continuidad conversacional.

| Aspecto | Detalle |
|---|---|
| **Qué es** | Pipeline NLP industrial: tokenización, análisis de dependencias (POS/dep) y reconocimiento de entidades (NER) |
| **Modelo recomendado** | `es_core_news_md` (44 MB, local) |
| **Instalación** | `pip install spacy && python -m spacy download es_core_news_md` |
| **Uso para CEQIA** | Extrae la tripleta sujeto-verbo-objeto de la transcripción antes de pasarlo a Gemma o adaptadores locales, asegurando la captura del verbo de control |
| **Gobierno** | ✅ Solo lectura en RAM. Complementa la resolución local de referentes de ADR-P-110 |

---

## 5. 🖥️ pywinauto — Automatización de escritorio gobernada

**Problema que resuelve:** Necesidad futura de interactuar con ventanas o controles del sistema operativo más allá de los adaptadores hardcodeados (Spotify, YouTube).

| Aspecto | Detalle |
|---|---|
| **Qué es** | Automatización de UI en Windows vía UIAutomation y Win32 APIs |
| **Instalación** | `pip install pywinauto` en `local/venv` |
| **Gobierno** | ⚠️ **Alto riesgo.** Debe encapsularse estrictamente en habilidades R4 con alcance acotado, previsualización inmutable y confirmación del propietario. **Prohibido como shell libre o control general del PC** |

---

## 6. 🗄️ Persistencia y Grafos: Evolución futura de R6 y R8

El Roadmap de CEQIA establece expresamente:
> *"SQLite se adoptará solamente cuando las relaciones, transacciones o el volumen demuestren que JSON dejó de ser suficiente, mediante migración respaldada y reversible."* (Roadmap R8).

### 6.1 Diagnóstico: Cuello de botella del modelo actual (JSON en RAM)

El almacenamiento en `data/memory/records.json` coordinado con `MoveFileExW` y digests SHA-256 es seguro y auditable para cientos de recuerdos. Sin embargo, al alcanzar miles de registros surgen limitaciones estructurales:

1. **Deserialización completa ($O(N)$):** Cada turno de voz o memoria deserializa el JSON completo en RAM.
2. **Consultas de grafo transversales:** Resolver asociaciones `relatedExperience` de `associations-v1` cruzando capas (episódica, procedimental) y emociones de `MemoryAffect` exige recorridos en memoria sin índices relacionales.
3. **Coordinación de transacciones:** Mover o reconsolidar un registro requiere coreografías manuales de respaldo atómico y comprobación de huellas.

### 6.2 La solución local-first: SQLite Embebido + `sqlite-vec`

La evolución recomendada **no requiere servidores externos** (ni Neo4j, ni Qdrant, ni PostgreSQL). Se basa en **SQLite compilado en Rust (`rusqlite`) con la extensión `sqlite-vec`** dentro del archivo local `data/memory/alice-memory.db`.

```mermaid
flowchart TD
    subgraph "Base Embebida: data/memory/alice-memory.db"
        T_REC["Tabla: memory_records\n(Mapeo idéntico de MemorySession)"]
        T_AFF["Tabla: memory_affects\n(Mapeo de MemoryAffect)"]
        T_GRA["Tablas: graph_associations & evidence\n(Mapeo de associations-v1)"]
        T_FTS["Virtual FTS5: fts_memory\n(Búsqueda léxica BM25)"]
        T_VEC["Virtual vec0: vec_memory\n(sqlite-vec: embeddings 384d)"]
    end

    subgraph "Motor de Consulta Híbrido"
        Q["Consulta"] --> FTS["1. FTS5 BM25"]
        Q --> VEC["2. sqlite-vec Cosine"]
        FTS --> RRF["Fusión RRF (Top 12 candidatos)"]
        VEC --> RRF
        RRF --> GEMMA["Gemma 4 reranker (Top 3 verificado)"]
    end
```

### 6.3 Esquema SQL DDL con Paridad 1:1

Este esquema preserva **los 28 comandos estables de memoria en Rust** y sus contratos TypeScript:

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

-- 1. REGISTROS DE MEMORIA (Mapeo exacto de MemorySession de model.rs)
CREATE TABLE memory_records (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    intention TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    summary TEXT,
    next_step TEXT,
    memory_type TEXT,                -- 'episodic', 'semantic', 'procedural'
    source TEXT,
    importance INTEGER CHECK(importance IS NULL OR (importance >= 0 AND importance <= 100)),
    storage_strength REAL,
    
    -- Eje de Vigencia y Ciclo R6.5
    memory_status TEXT CHECK(memory_status IN ('notAssessed', 'confirmed', 'conflict')),
    accessibility_status TEXT CHECK(accessibility_status IN ('accessible', 'dormant')),
    accessibility_updated_at TEXT,
    suppression_status TEXT CHECK(suppression_status IN ('active', 'suppressed')),
    suppression_reason TEXT,
    suppression_updated_at TEXT,
    archive_status TEXT CHECK(archive_status IN ('active', 'archived')),
    archive_reason TEXT,
    archive_updated_at TEXT,
    deletion_status TEXT CHECK(deletion_status IN ('active', 'scheduled')),
    deletion_reason TEXT,
    deletion_requested_at TEXT,
    deletion_eligible_at TEXT,
    
    -- Eje de Reconsolidación y Versionado R6.5-H
    memory_version INTEGER DEFAULT 1,
    reconsolidated_at TEXT,
    reconsolidation_reason TEXT,
    previous_version_sha256 TEXT,
    
    -- Evidencia de Recuperación R6.5-F
    successful_recalls INTEGER DEFAULT 0,
    failed_recalls INTEGER DEFAULT 0,
    last_recalled_at TEXT,
    retrieval_evidence_version INTEGER,
    successful_reviews INTEGER DEFAULT 0,
    correction_count INTEGER DEFAULT 0,
    last_reviewed_at TEXT,
    
    -- Verificación Criptográfica
    record_sha256 TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

-- 2. AFECTOS Y ASOCIACIONES EMOCIONALES (Mapeo de MemoryAffect)
CREATE TABLE memory_affects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    record_id TEXT NOT NULL REFERENCES memory_records(id) ON DELETE CASCADE,
    emotion TEXT NOT NULL,
    intensity REAL NOT NULL CHECK(intensity >= 0.0 AND intensity <= 1.0),
    evidence TEXT NOT NULL
);
CREATE INDEX idx_affects_record ON memory_affects(record_id);
CREATE INDEX idx_affects_emotion ON memory_affects(emotion);

-- 3. EVENTOS DE CONTEXTO EFÍMERO (Mapeo de MemoryContextEvent)
CREATE TABLE memory_context_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    record_id TEXT NOT NULL REFERENCES memory_records(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    recorded_at TEXT NOT NULL
);

-- 4. GRAFO DE CONOCIMIENTO (Mapeo de associations-v1 y ValidatedEvidence)
CREATE TABLE graph_associations (
    association_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    previous_sha256 TEXT,
    withdrawn BOOLEAN NOT NULL DEFAULT 0,
    timestamp_ms INTEGER NOT NULL,
    PRIMARY KEY (association_id, revision)
);

CREATE TABLE graph_association_evidence (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    association_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    record_id TEXT NOT NULL REFERENCES memory_records(id),
    record_version INTEGER NOT NULL,
    record_sha256 TEXT NOT NULL,
    field TEXT NOT NULL,
    start_byte INTEGER NOT NULL,
    end_byte INTEGER NOT NULL,
    quote_sha256 TEXT NOT NULL,
    FOREIGN KEY(association_id, revision) REFERENCES graph_associations(association_id, revision) ON DELETE CASCADE
);

-- 5. ÍNDICES DE BÚSQUEDA HÍBRIDA
CREATE VIRTUAL TABLE fts_memory USING fts5(
    record_id UNINDEXED,
    intention,
    summary,
    content='memory_records',
    content_rowid='rowid'
);

CREATE VIRTUAL TABLE vec_memory USING vec0(
    record_id TEXT PRIMARY KEY,
    embedding float[384] distance_metric=cosine
);
```

### 6.4 Búsqueda Híbrida con Fusión RRF (Reciprocal Rank Fusion)

En una única consulta atómica se combinan coincidencias exactas por BM25 y similitud semántica antes de pasar candidatos acotados a Gemma:

```sql
WITH fts_matches AS (
    SELECT record_id, rank AS bm25_score,
           ROW_NUMBER() OVER (ORDER BY rank) AS fts_rank
    FROM fts_memory
    WHERE fts_memory MATCH :search_query
    LIMIT 20
),
vec_matches AS (
    SELECT record_id, distance AS vec_distance,
           ROW_NUMBER() OVER (ORDER BY distance ASC) AS vec_rank
    FROM vec_memory
    WHERE embedding MATCH :query_vector
      AND k = 20
)
SELECT 
    r.id,
    r.intention,
    r.summary,
    COALESCE(1.0 / (60 + f.fts_rank), 0.0) + COALESCE(1.0 / (60 + v.vec_rank), 0.0) AS rrf_score
FROM memory_records r
LEFT JOIN fts_matches f ON r.id = f.record_id
LEFT JOIN vec_matches v ON r.id = v.record_id
WHERE (f.record_id IS NOT NULL OR v.record_id IS NOT NULL)
  AND r.accessibility_status = 'accessible'
  AND (r.suppression_status IS NULL OR r.suppression_status = 'active')
ORDER BY rrf_score DESC
LIMIT 12;
```

### 6.5 Consultas de Grafo con CTEs Recursivos (Sin necesidad de Neo4j)

Para consultar redes de recuerdos interconectados por experiencias compartidas hasta dos saltos de profundidad:

```sql
WITH RECURSIVE memory_network(record_id, depth, path) AS (
    SELECT :start_record_id, 0, :start_record_id
    UNION
    SELECT 
        CASE WHEN e1.record_id = mn.record_id THEN e2.record_id ELSE e1.record_id END,
        mn.depth + 1,
        mn.path || ' -> ' || CASE WHEN e1.record_id = mn.record_id THEN e2.record_id ELSE e1.record_id END
    FROM memory_network mn
    JOIN graph_association_evidence e1 ON e1.record_id = mn.record_id
    JOIN graph_associations a ON a.association_id = e1.association_id AND a.revision = e1.revision
    JOIN graph_association_evidence e2 ON e2.association_id = e1.association_id AND e2.record_id != e1.record_id
    WHERE a.withdrawn = 0 
      AND mn.depth < 2
      AND mn.path NOT LIKE '%' || e2.record_id || '%'
)
SELECT DISTINCT m.id, m.intention, m.memory_type, mn.depth
FROM memory_network mn
JOIN memory_records m ON m.id = mn.record_id
WHERE mn.depth > 0;
```

### 6.6 Protocolo de Migración Reversible y Verificación Criptográfica

Para respetar la Puerta de Calidad Obligatoria del Roadmap:

```mermaid
sequenceDiagram
    participant Propietario as Carlos (Propietario)
    participant Rust as Motor de Migración Rust
    participant JSON as records.json (Fuente Actual)
    participant DB as alice-memory.db (Nueva SQLite)
    participant Auditoria as Auditoría R3

    Note over Rust: 1. Snapshot y Respaldo Previo
    Rust->>JSON: Lee fuente y calcula SHA-256 inicial
    Rust->>Rust: Crea copia en data/backups/pre-sqlite/
    
    Note over Rust: 2. Carga en SQLite Temporal
    Rust->>DB: Inserta records, affects y asociaciones verificando hashes individuales
    Rust->>DB: Genera índices FTS5 y embeddings sqlite-vec
    
    Note over Rust: 3. Prueba de Reversibilidad (Export Check)
    Rust->>DB: Ejecuta exportador a JSON canónico
    Rust->>Rust: Compara SHA-256 del export vs records.json original
    alt Hashes Coinciden (Paridad 100%)
        Rust->>Auditoria: Registra MEMORY_SQLITE_MIGRATION_VERIFIED
        Rust->>Propietario: Solicita confirmación explícita para conmutar
        Propietario->>Rust: Aprueba activación
        Rust->>DB: Fija alice-memory.db como motor activo
    else Discrepancia de Hashes
        Rust->>DB: Destruye base temporal
        Rust->>Auditoria: Registra MEMORY_SQLITE_MIGRATION_ABORTED
        Rust->>Propietario: Informa fallo sin tocar records.json
    end
```

---

## 7. Matriz de Prioridades y Adopción

| Prioridad | Componente | Ubicación | Impacto Principal | Momento de Adopción |
|---|---|---|---|---|
| 🥇 | **faster-whisper** | `local/venv` | Elimina lentitud y sustitución de palabras en ASR | **Inmediato (R9)** |
| 🥈 | **openWakeWord** | `local/venv` | Activación acústica en 10 ms y ahorro de CPU | **Inmediato (R9)** |
| 🥉 | **SQLite + sqlite-vec** | `src-tauri` (Rust) | Búsqueda híbrida <3 ms y persistencia transaccional | **Futuro (R8/R10 al saturar JSON)** |
| 4 | **spaCy** | `local/venv` | Extracción estricta de acciones y entidades | **Siguiente incremento** |
| 5 | **pywinauto** | `local/venv` | Acciones de escritorio gobernadas por R4 | **Fase posterior bajo demanda** |

