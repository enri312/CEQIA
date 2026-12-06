"""File tools and approved terminal tasks for a locally selected workspace."""

from __future__ import annotations

import argparse
from fnmatch import fnmatchcase
import hashlib
import json
import ntpath
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
from uuid import uuid4


MAX_FILE_BYTES = 256 * 1024
MAX_RESULTS = 50
MAX_VISITED = 512
MAX_REQUEST_BYTES = MAX_FILE_BYTES * 6 + 4096
TEXT_EXTENSIONS = {".md", ".txt", ".json"}
TOOLS = {
    "list_dir": ({"subpath": str}, ()),
    "read_file": ({"subpath": str}, ("subpath",)),
    "search_files": ({"pattern": str}, ()),
    "write_file": ({"subpath": str, "content": str, "overwrite": bool}, ("subpath", "content")),
    "move_file": ({"source": str, "destination": str}, ("source", "destination")),
    "delete_file": ({"subpath": str}, ("subpath",)),
    "execute_terminal": ({"task": str, "subpath": str}, ("task",)),
}
NEEDS_APPROVAL = ("write_file", "move_file", "delete_file", "execute_terminal")
TERMINAL_TASKS = {
    "python_version": ("--version",),
    "validate_json": ("-c", """
import json
import sys

def reject_constant(value):
    raise ValueError(value)

json.load(sys.stdin.buffer, parse_constant=reject_constant)
print('JSON válido')
"""),
}


class NodSecurityError(ValueError):
    pass


def safe_name(name: str) -> bool:
    if not name or name.startswith(".") or any(char in name for char in ":\\/"):
        return False
    return not ntpath.isreserved(name)


def inspect(path: Path) -> os.stat_result:
    info = path.lstat()
    attributes = getattr(info, "st_file_attributes", 0)
    if stat.S_ISLNK(info.st_mode) or attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise NodSecurityError("No se admiten enlaces ni redirecciones.")
    return info


def is_text_file(path: Path, info: os.stat_result) -> bool:
    return stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and path.suffix.casefold() in TEXT_EXTENSIONS


def move_without_replacing(source: Path, destination: Path) -> None:
    if os.name == "nt":
        source.rename(destination)
        return
    os.link(source, destination, follow_symlinks=False)
    try:
        source.unlink(missing_ok=True)
    except OSError:
        if os.path.samestat(inspect(source), inspect(destination)):
            destination.unlink()
        raise


class NodWorkspace:
    def __init__(self, root: str | Path):
        self.root = Path(root)
        if not self.root.is_absolute() or self.root.anchor.startswith("\\\\") or ".." in self.root.parts:
            raise NodSecurityError("Seleccioná una carpeta local mediante una ruta absoluta.")
        for directory in [*reversed(self.root.parents), self.root]:
            if not stat.S_ISDIR(inspect(directory).st_mode):
                raise NodSecurityError("La raíz debe ser una carpeta existente.")
        self.root_info = inspect(self.root)

    def _path(self, subpath: str) -> tuple[Path, os.stat_result]:
        path = self.root
        info = inspect(path)
        if not os.path.samestat(info, self.root_info):
            raise NodSecurityError("La carpeta seleccionada cambió durante la operación.")
        if not subpath:
            return path, info
        parts = subpath.split("/")
        if len(subpath) > 512 or any(not safe_name(part) for part in parts):
            raise NodSecurityError("Usá una ruta relativa con barras / dentro de la carpeta seleccionada.")
        for part in parts:
            path = path / part
            info = inspect(path)
        return path, info

    def list_dir(self, subpath: str = "") -> dict:
        directory, info = self._path(subpath)
        if not stat.S_ISDIR(info.st_mode):
            raise NodSecurityError("La ruta debe ser una carpeta.")
        return self._catalog(directory)

    def search_files(self, pattern: str = "*") -> dict:
        if not 1 <= len(pattern) <= 100 or any(char in pattern for char in "/\\:"):
            raise NodSecurityError("El patrón debe referirse al nombre del archivo.")
        return self._catalog(self.root, pattern=pattern.casefold())

    def _catalog(self, directory: Path, pattern: str | None = None) -> dict:
        pending = [directory]
        results = []
        visited = 0
        while pending:
            folder = pending.pop()
            relative = folder.relative_to(self.root).as_posix() if folder != self.root else ""
            self._path(relative)
            with os.scandir(folder) as entries:
                for entry in entries:
                    visited += 1
                    if visited > MAX_VISITED or len(results) >= MAX_RESULTS:
                        return {"entries": results, "limit_reached": True}
                    if not safe_name(entry.name):
                        continue
                    path = folder / entry.name
                    try:
                        info = inspect(path)
                    except (FileNotFoundError, NodSecurityError):
                        continue
                    directory_entry = stat.S_ISDIR(info.st_mode)
                    if directory_entry and pattern is not None:
                        pending.append(path)
                        continue
                    if not directory_entry and not is_text_file(path, info):
                        continue
                    if pattern is not None and not fnmatchcase(entry.name.casefold(), pattern):
                        continue
                    results.append({"path": path.relative_to(self.root).as_posix(),
                                    "type": "directory" if directory_entry else "file"})
        return {"entries": results, "limit_reached": False}

    def read_file(self, subpath: str) -> dict:
        path, before = self._path(subpath)
        if not is_text_file(path, before):
            raise NodSecurityError("Solo se permiten archivos .md, .txt y .json sin enlaces.")
        flags = (os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
                 | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0))
        with os.fdopen(os.open(path, flags), "rb") as stream:
            opened = os.fstat(stream.fileno())
            _, current = self._path(subpath)
            if not (is_text_file(path, opened) and os.path.samestat(before, opened)
                    and os.path.samestat(current, opened)):
                raise NodSecurityError("El archivo cambió al abrirlo.")
            if opened.st_size > MAX_FILE_BYTES:
                raise NodSecurityError("El archivo excede el límite de lectura.")
            raw = stream.read(MAX_FILE_BYTES + 1)
        if len(raw) > MAX_FILE_BYTES:
            raise NodSecurityError("El archivo excede el límite de lectura.")
        return {"path": subpath, "content": raw.decode("utf-8"), "sha256": hashlib.sha256(raw).hexdigest()}

    def _file_target(self, subpath: str) -> tuple[Path, os.stat_result | None]:
        parent, separator, name = subpath.rpartition("/")
        if subpath.startswith("/") or len(subpath) > 512 or not safe_name(name):
            raise NodSecurityError("Usá una ruta relativa a un documento.")
        directory, info = self._path(parent if separator else "")
        if not stat.S_ISDIR(info.st_mode):
            raise NodSecurityError("La carpeta de destino debe existir.")
        path = directory / name
        if path.suffix.casefold() not in TEXT_EXTENSIONS:
            raise NodSecurityError("Solo se admiten archivos .md, .txt y .json.")
        try:
            existing = inspect(path)
        except FileNotFoundError:
            return path, None
        if not is_text_file(path, existing):
            raise NodSecurityError("El archivo de destino no se puede modificar.")
        return path, existing

    def write_file(self, subpath: str, content: str, overwrite: bool = False) -> dict:
        path, existing = self._file_target(subpath)
        if existing is not None and not overwrite:
            raise FileExistsError("El archivo ya existe.")
        raw = content.encode("utf-8")
        if len(raw) > MAX_FILE_BYTES:
            raise NodSecurityError("El contenido excede el límite de escritura.")
        staged = None
        try:
            with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".nod-", delete=False) as stream:
                staged = Path(stream.name)
                stream.write(raw)
            _, current = self._file_target(subpath)
            if existing is None:
                move_without_replacing(staged, path)
            else:
                if (current is None or not os.path.samestat(existing, current)
                        or current.st_mtime_ns != existing.st_mtime_ns):
                    raise NodSecurityError("El archivo cambió antes de reemplazarlo.")
                staged.replace(path)
        finally:
            if staged is not None:
                staged.unlink(missing_ok=True)
        return {"path": subpath, "sha256": hashlib.sha256(raw).hexdigest()}

    def move_file(self, source: str, destination: str) -> dict:
        origin, info = self._path(source)
        if not is_text_file(origin, info):
            raise NodSecurityError("Solo se pueden mover documentos sin enlaces.")
        target, existing = self._file_target(destination)
        if existing is not None:
            raise FileExistsError("El destino ya existe.")
        move_without_replacing(origin, target)
        return {"source": source, "destination": destination}

    def delete_file(self, subpath: str) -> dict:
        origin, info = self._path(subpath)
        if not is_text_file(origin, info):
            raise NodSecurityError("Solo se pueden retirar documentos sin enlaces.")
        trash = self.root / ".nod-trash"
        try:
            trash.mkdir()
        except FileExistsError:
            pass
        if not stat.S_ISDIR(inspect(trash).st_mode):
            raise NodSecurityError("La papelera local debe ser una carpeta.")
        removed = trash / (uuid4().hex + origin.suffix)
        move_without_replacing(origin, removed)
        return {"path": subpath, "recoverable_at": removed.relative_to(self.root).as_posix()}

    def execute_terminal(self, task: str, subpath: str | None = None) -> dict:
        if task not in TERMINAL_TASKS:
            raise NodSecurityError("Tarea de terminal no habilitada.")
        if task == "validate_json" and subpath and Path(subpath).suffix.casefold() == ".json":
            source = self.read_file(subpath)["content"]
        elif task == "python_version" and subpath is None:
            source = ""
        else:
            raise NodSecurityError("Argumentos inválidos para la tarea de terminal.")
        environment = {name: os.environ[name] for name in ("SystemRoot", "WINDIR") if name in os.environ}
        process = subprocess.run(
            [sys.executable, "-I", "-B", "-X", "utf8", *TERMINAL_TASKS[task]], cwd=Path(sys.executable).parent,
            env=environment, input=source.encode("utf-8"), capture_output=True, timeout=8, shell=False,
        )
        if process.returncode != 0:
            raise NodSecurityError("La tarea no pudo completarse.")
        return {"task": task, "output": process.stdout.decode("utf-8").strip()}


class NodAgent:
    def __init__(self, root: str | Path):
        self.workspace = NodWorkspace(root)

    def dispatch_tool(self, tool: str, args: dict, *, approved_tool: str | None = None) -> dict:
        if tool not in TOOLS:
            return {"status": "error", "error": "Herramienta deshabilitada."}
        if tool in NEEDS_APPROVAL and approved_tool != tool:
            return {"status": "approval_required", "tool": tool}
        fields, required = TOOLS[tool]
        if (not isinstance(args, dict) or args.keys() - fields.keys() or set(required) - args.keys()
                or any(type(value) is not fields[name] for name, value in args.items())):
            return {"status": "error", "error": "Argumentos inválidos."}
        try:
            if tool == "read_file":
                return {"status": "ok", "file": self.workspace.read_file(**args)}
            action = getattr(self.workspace, tool)
            return {"status": "ok", **action(**args)}
        except (OSError, UnicodeError, NodSecurityError, subprocess.TimeoutExpired) as error:
            return {"status": "error", "error": str(error)}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--schema", action="store_true")
    mode.add_argument("--tool", choices=TOOLS)
    arguments = parser.add_mutually_exclusive_group()
    arguments.add_argument("--args", default="{}")
    arguments.add_argument("--args-stdin", action="store_true")
    parser.add_argument("--approve", choices=NEEDS_APPROVAL)
    options = parser.parse_args()
    if options.schema:
        json_types = {str: "string", bool: "boolean"}
        print(json.dumps([
            {"type": "function", "function": {"name": name, "parameters": {
                "type": "object", "properties": {field: {"type": json_types[kind]} for field, kind in fields.items()},
                "required": list(required), "additionalProperties": False,
            }}} for name, (fields, required) in TOOLS.items()
        ]))
        return 0
    if options.root is None:
        parser.error("Se requiere --root para ejecutar una herramienta.")
    if options.approve is not None and options.approve != options.tool:
        parser.error("La aprobación debe corresponder a esta herramienta.")
    try:
        raw_args = sys.stdin.buffer.read(MAX_REQUEST_BYTES + 1) if options.args_stdin else options.args.encode("utf-8")
        if len(raw_args) > MAX_REQUEST_BYTES:
            raise NodSecurityError("Los argumentos exceden el límite de tamaño.")
        result = NodAgent(options.root).dispatch_tool(options.tool, json.loads(raw_args), approved_tool=options.approve)
    except (OSError, ValueError) as error:
        result = {"status": "error", "error": str(error)}
    print(json.dumps(result))
    return int(result["status"] != "ok")


if __name__ == "__main__":
    raise SystemExit(main())
