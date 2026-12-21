"""Import the author's local CEQIA animation package without modifying the VRM."""
import argparse
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import tempfile
import zipfile

MAX_CLIP = 2 * 1024 * 1024
MAX_FRAMES = 900


def finite_vector(row, size, bound):
    return isinstance(row, list) and len(row) == size and all(
        isinstance(x, (int, float)) and math.isfinite(x) and abs(x) <= bound for x in row
    )


def read_clip(archive, item, bones, nodes, index):
    filename = f"{index:02d}.json.gz"
    if item["file"] != filename or not 2 <= item["frames"] <= MAX_FRAMES:
        raise ValueError(f"Invalid clip {index}")
    with archive.open("movimientos/" + filename) as compressed, gzip.GzipFile(fileobj=compressed) as stream:
        data = stream.read(MAX_CLIP + 1)
    if len(data) > MAX_CLIP:
        raise ValueError(f"Clip {index} exceeds size limit")
    clip = json.loads(data)
    tracks = {}
    frames = item["frames"]
    for key, rows in clip["trs"].items():
        bone = bones[int(key)]
        if len(rows) != frames or not all(finite_vector(row, 10, 4) and abs(math.hypot(*row[3:7]) - 1) < .002 for row in rows):
            raise ValueError(f"Invalid bone transform {index}: {bone}")
        tracks[bone] = rows
    morphs = []
    if len(clip["shapes"]) != frames:
        raise ValueError(f"Invalid morph frame count {index}")
    for row in clip["shapes"]:
        converted = {}
        for name, weights in row.items():
            node, count = nodes[name]
            if not all(k.isdecimal() and 0 <= int(k) < count and isinstance(v, (float, int)) and math.isfinite(v) and abs(v) <= 2
                       for k, v in weights.items()):
                raise ValueError(f"Invalid morph {index}: {name}")
            converted[str(node)] = weights
        morphs.append(converted)
    return {"id": index, "frames": frames, "tracks": tracks, "morphs": morphs}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--package", required=True, type=Path)
    parser.add_argument("--vrm", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    installed = hashlib.sha256(args.vrm.read_bytes()).hexdigest()
    if args.out.exists():
        raise FileExistsError(f"Destination already exists: {args.out}")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(args.package) as archive:
        vrm = archive.read("CEQIA.vrm")
        if hashlib.sha256(vrm).hexdigest() != installed:
            raise ValueError("Package does not match installed VRM")
        if vrm[:4] != b"glTF":
            raise ValueError("Invalid VRM")
        gltf = json.loads(vrm[20:20 + int.from_bytes(vrm[12:16], "little")])
        nodes = {
            node["name"]: (index, len(gltf["meshes"][node["mesh"]]["extras"]["targetNames"]))
            for index, node in enumerate(gltf["nodes"])
            if "mesh" in node and "targetNames" in gltf["meshes"][node["mesh"]].get("extras", {})
        }
        source = json.loads(archive.read("movimientos/indice.json"))
        bones = source["bones"]
        if source["fps"] != 30 or len(bones) != len(set(bones)) or not 1 <= len(source["clips"]) <= 64:
            raise ValueError("Invalid package index")
        if not set(bones).issubset({n.get("name") for n in gltf["nodes"]}):
            raise ValueError("Unrecognized skeleton")
        manifest = {"schemaVersion": 1, "vrmSHA256": installed, "fps": 30, "clips": []}
        with tempfile.TemporaryDirectory(prefix="ceqia-actions-", dir=args.out.parent) as temp:
            staged = Path(temp) / "actions"
            staged.mkdir()
            for i, item in enumerate(source["clips"]):
                clip = read_clip(archive, item, bones, nodes, i)
                content = json.dumps(clip, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
                if len(content) > MAX_CLIP:
                    raise ValueError(f"Converted clip {i} exceeds size limit")
                (staged / f"{i:02d}.json").write_bytes(content)
                manifest["clips"].append({"id": i, "name": item["name"], "frames": item["frames"], "face": item["face"], "seat": item["seat"]})
            (staged / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
            os.rename(staged, args.out)
        print(f"Imported {len(manifest['clips'])} private clips for VRM SHA256 {installed}")


if __name__ == "__main__":
    main()
