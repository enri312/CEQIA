# Verificar el WASM que quedará en Git

El script `scripts/dioxus/build-state-controls.mjs` calcula una huella de las fuentes Rust, manifiestos Cargo y SVG incluidos por la navegación. `npm run dioxus:check` compara esa huella y los archivos de `Frontend/src/dioxus/dioxus-ui/pkg/` con su manifiesto.

Para compilar, usá `npm run dioxus:build`. El script necesita el destino `wasm32-unknown-unknown` y `wasm-bindgen` 0.2.105. Si se usan herramientas disponibles en `runtime/dioxus-build/tooling/`, confirmá sus rutas y versiones. Pasá rutas absolutas con `--rust-root` y `--bindgen` si ejecutás el script en otra carpeta. `--cargo-home` admite la caché existente de dependencias. `--online` permite descargar dependencias de Cargo que falten.

Si las entradas del árbol local coinciden con lo que quedará en el commit, compilá ahí. Si hay cambios ajenos en esas entradas, prepará las fuentes correctas en el índice y exportá el índice a una carpeta temporal de `runtime/` con `git checkout-index --all --prefix=<carpeta>/`. Ejecutá el generador desde la exportación y verificá ahí el resultado con `node scripts/dioxus/build-state-controls.mjs --check`. Esto evita empaquetar SVG u otras fuentes que todavía son borradores.

Si el árbol local necesita su propio WASM para abrir, conservá esa compilación. Para agregar al índice los artefactos de la exportación sin reemplazar los de trabajo, calculá cada blob con `git hash-object -w --path=<ruta-en-el-repo> -- <archivo-exportado>` y usá `git update-index --cacheinfo 100644,<blob>,<ruta-en-el-repo>`. Revisá el conjunto de archivos del `build-manifest.json` y el diff preparado antes de confirmar. La compilación local y la preparada para Git pueden tener huellas diferentes cuando sus fuentes difieren.
