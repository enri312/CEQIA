---
name: nyxia-git-delivery
description: Prepara commits de Nyxia y verifica publicaciones autorizadas en GitHub. Usala para cerrar cambios con Git, actualizar el README o comprobar qué llegó a master.
---

# Entregar cambios de Nyxia en Git

- Empezá por `git status --short --branch`, los cambios preparados y la comparación con `origin/master`. El árbol puede contener iconos, adaptadores y pruebas locales de otras tareas. Prepará los archivos propios por ruta y revisá el diff antes del commit.
- Actualizá el [README de la raíz](../../../README.md) cuando el cambio afecte uso, instalación o arquitectura. Tomá las versiones de insignias de manifiestos o archivos de bloqueo. Conservá el trabajo en `master` según el flujo del proyecto.
- Ejecutá `git diff --cached --check` y `npm run test:privacy` cuando el alcance incluya archivos nuevos, exclusiones o entrega pública. Si hay varios commits pendientes de publicar, revisá los archivos introducidos en toda la serie. Archivos borrados en commits posteriores aún pueden quedar en Git. `data/obsidian/` sólo lleva su marcador y `experiments/` es local.
- Para una publicación solicitada, confirmá remoto y rama predeterminada. En `enri312/nyxia` se usa `master`. Si el remoto diverge, investigá antes de publicar. Usá `gh repo view` para consultar la ficha del repositorio y `gh repo edit --description` cuando el pedido incluya «About». Verificá que el SHA remoto coincida con el local después del push y confirmá la descripción si se cambió.

Al cerrar la tarea, indicá el commit, las pruebas y el estado de publicación.
