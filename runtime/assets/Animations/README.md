# Animaciones privadas de CEQIA

Los archivos binarios de animación se guardan bajo `runtime/assets/Animations/` y quedan excluidos de Git. El repositorio conserva únicamente esta política y la evidencia técnica necesaria para reproducir el proceso.

## Registro local

| ID | Fuente | Clip | Formato | SHA-256 | Tratamiento |
|---|---|---|---|---|---|
| `mixamo.walk.forward.in-place.v1` | Adobe Mixamo | `Walking` | FBX sin piel | `CC11ED5114B232D9E61A6A35A7F310D29C1646D5688C8300D3008574F63D488B` | Uso dentro de CEQIA; no redistribuir como activo independiente |
| `mixamo.walk.backward.in-place.v1` | Adobe Mixamo | `Walking Backwards` | FBX sin piel | `14984AD4FD14A4D98876DA7C2D35EDB83C47D030D3B690ED936D7DF28BD4167E` | Uso dentro de CEQIA; no redistribuir como activo independiente |
| `mixamo.strafe.left.in-place.v1` | Adobe Mixamo | `Left Strafe Walking` | FBX sin piel | `20261FE03A5A597E7AA18C227D72EDD92E11C93286ABE4500C74CC513EBD98ED` | Uso dentro de CEQIA; no redistribuir como activo independiente |
| `mixamo.strafe.right.in-place.v1` | Adobe Mixamo | `Right Strafe Walking` | FBX sin piel | `680E15042086BFF01B59125C83A0D650A4F6A82AE697B03E765C2DA668A64A63` | Uso dentro de CEQIA; no redistribuir como activo independiente |
| `mixamo.jump.in-place.v1` | Adobe Mixamo | `Jump` | FBX sin piel | `F13A31803ABB384C88524D19EE398384FECDB2C974D55A8BDB9BED3E6AB0EF63` | Uso dentro de CEQIA; no redistribuir como activo independiente |
| `mixamo.run.forward.in-place.v1` | Adobe Mixamo | `Run Forward` | FBX sin piel | `9EE1BED58AAFFC867DB7B44470B8C9C111E5C172E60CF2710C9FACC4A50EE203` | Uso dentro de CEQIA; no redistribuir como activo independiente |
| `mixamo.walk.start.root-motion.v1` | Adobe Mixamo | `Start Walking` | FBX sin piel con desplazamiento de raíz | `D40323E5953B78C345F8F9F0213BA2C99B40BD190A1C8EED3EA26B81FE66BD08` | Máquina corporal elimina traslación horizontal de cadera; no redistribuir como activo independiente |
| `mixamo.stand-up.root-motion.v1` | Adobe Mixamo | `Standing Up` | FBX sin piel; transición no cíclica | `DFF9136E31203D4553892E9A5300D351602AA31385466E2AC12A163C14E54E0E` | Levantarse hacia delante y sentarse en reversa; no redistribuir como activo independiente |
| `mixamo.idle.breathing.v1` | Adobe Mixamo | `Breathing Idle` | FBX sin piel | `97627D8CC0DA4C078BB31C02470389DCD42EF4DD7335EE60E4FCDEFEDA862842` | Uso dentro de CEQIA; no redistribuir como activo independiente |
| `mixamo.idle.sitting.v1` | Adobe Mixamo | `Sitting Idle` | FBX sin piel | `0E7DD4B9A82EEB745F82D25443D53959335ADED1316EBC2B04D54DCA8FBCB49B` | Bucle de reposo sentado dentro de la FSM; no redistribuir como activo independiente |
| `mixamo.idle.standing.v1` | Adobe Mixamo | `Idle` | FBX sin piel | `01349EA06F0B55961E415732A18AD2EB2A1810E5C00BF20635359320AAB3D288` | Uso dentro de CEQIA; no redistribuir como activo independiente |

Rutas privadas esperadas: `runtime/assets/Animations/*.fbx`.

Antes de incorporar un clip nuevo se debe registrar fuente, licencia, fecha, opciones de exportación y SHA-256. Retargeting, conversión o reproducción no convierten automáticamente el activo en propiedad del proyecto.

## Clips locales de Zephir

Ruta: `runtime/assets/Animations/`. Extracción local del archivo `Zephir-principal.blend` en Blender, sin geometría, materiales ni texturas. Solo uso local; no redistribuir. Los FBX de Mixamo están en esa misma carpeta.

- `reposo.json`: Zephir | Reposo atento | Corregido (SHA-256 `e5a90ca8bb98acd931af965a3cdb8ba3e51b0d3c6c9729646851f3a0f7e9aabe`).
- `pensar.json`: Zephir | Pensar | Corregido (SHA-256 `942f25d24da12ec682d5ce9440f843740d6d8651c07c44344b4c9eeb522f817f`).
- `sentarse-piso.json`: Zephir | Sentarse en el suelo | Adaptado (SHA-256 `0b8a876d69aa4bd8a5d84ea73bafcd5ea4f9dc60645bd5386c4322744cd9606d`).
- `levantarse-piso.json`: Zephir | Levantarse del suelo | Adaptado (SHA-256 `a24e05f491e4d813fd5deeaa622f425d5166b15a1229f55e2eed438b7c9063ae`).
- `sentarse-silla.json`: Zephir | Sentarse (SHA-256 `9fddce0ff5db873c2686bef12b43cbf5be78ac1f05c003bd7a2a88593886d7e9`).
- `levantarse-silla.json`: Zephir | Levantarse (SHA-256 `0ec2560de81f6701f7ba0eff494aa1026247f4a459ac0da1a2b5df14fb8253e1`).

En la pestaña Avatar, la silla y el piso usan pares de transición separados. Si faltan los clips privados, sigue disponible el comportamiento de respaldo del visor.

- `expresiones-zephir.json`: pesos faciales compatibles y paleta de iris de diez expresiones de Zephir; no contiene texturas ni geometría.

## Acciones privadas del personaje CEQIA

El paquete anime exportado desde Blender contiene un modelo VRM y 55 clips. El SHA-256 del paquete usado en P19 es `cf104adf5073dc0047edf451f50beb5aa1a3c0a70b28250ceb477f2ea35877a1`. Para importar las curvas sin reemplazar el VRM instalado, desde la raíz de CEQIA:

```powershell
python scripts/avatar/import-ceqia-actions.py --package "E:/Zephir/Version ligera para CEQIA/CEQIA - Paquete anime.zip" --vrm runtime/assets/Ceqia.vrm --out runtime/assets/Animations/ceqia-authored
```

El destino debe ser nuevo. El conversor comprueba el hash del modelo, los nombres de huesos, las muestras y los índices de deformación antes de publicar el directorio privado. El catálogo y los clips son archivos locales excluidos de Git. CEQIA sólo activa los clips importados cuando coincide el hash del VRM. La documentación de las acciones conectadas reside en [P19](../../../docs/architecture/P19_AVATAR_CEREBRO.md).
Las huellas anteriores de los clips adaptados corresponden a la extracción histórica de Zephir. Los archivos locales utilizados en esta aceptación de P19 tienen las siguientes huellas:

| Clip | SHA-256 |
|---|---|
| sentarse-piso.json | 305d2976de25ea36eeb971212391f0403b2381ca10b9f6afd4eae6eaa54260bd |
| levantarse-piso.json | a53f5c608c1c1794fe064495975ea66a479a937f4b1e9885c2ee468e30515d19 |
| sentarse-silla.json | 41368b7334271f026013205141bae77747f576aeb2a60616773f0e2f5719ae14 |
| levantarse-silla.json | da01551432b30c85233ff8c3b1eca7c5db90ab3b3bc8e09774eeaef61dda72a3 |
| expresiones-zephir.json | 749d51b640e7c5e4dd6d99475ed68577c729dc522071751ad92c0a1bb9b9f6fa |