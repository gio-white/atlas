"""The Rust engine for Atlas's hot calculations, when it is built (docs/architecture/native.md).

`engine()` is the compiled module, or None: not built, built from other sources, or switched off
with `ATLAS_NATIVE=off`. Without it the same answers come from Python, only slower, so nothing
needs Rust to run. Build it with `uv run atlas build-native`.
"""

import hashlib
import os
import shutil
import subprocess
import sys
from functools import lru_cache
from importlib import import_module
from pathlib import Path
from types import ModuleType

NATIVE_ENV_VAR = "ATLAS_NATIVE"
CRATE_DIR = Path(__file__).resolve().parents[3] / "native"
_MODULE = "atlas_native"
_TARGET = Path(__file__).resolve().parent / f"{_MODULE}.abi3.so"


class NativeBuildError(RuntimeError):
    pass


def engine() -> ModuleType | None:
    return None if _switched_off() else _load()


def _switched_off() -> bool:
    return os.environ.get(NATIVE_ENV_VAR, "").strip().lower() in ("off", "0", "no")


def status() -> str:
    """One line for the terminal: which engine answers, and how to get the fast one."""
    if engine() is not None:
        return "Rust engine: on"
    if _switched_off():
        return f"Rust engine: off ({NATIVE_ENV_VAR} is set)"
    if _TARGET.exists() and _import() is not None:
        return "Rust engine: off (built from older code; run `uv run atlas build-native`)"
    return "Rust engine: off (run `uv run atlas build-native` for faster habits)"


def build() -> Path:
    """Compile `native/` and put the module where `engine` finds it."""
    cargo = shutil.which("cargo")
    if cargo is None:
        raise NativeBuildError("Rust is not installed (on Fedora: `sudo dnf install cargo`)")
    if not CRATE_DIR.is_dir():
        raise NativeBuildError(f"no Rust sources at {CRATE_DIR}")
    done = subprocess.run(
        [cargo, "build", "--release", "--locked"],
        cwd=CRATE_DIR,
        env={
            **os.environ,
            "ATLAS_NATIVE_SOURCE": source_fingerprint(),
            "PYO3_PYTHON": sys.executable,
        },
        check=False,
    )
    if done.returncode != 0:
        raise NativeBuildError("the Rust build failed; its messages are above")
    built = CRATE_DIR / "target" / "release" / f"lib{_MODULE}.so"
    if sys.platform == "darwin":
        built = built.with_suffix(".dylib")
    # A copy beside it, then a rename: a running server keeps the file it has loaded.
    fresh = _TARGET.with_suffix(".new")
    shutil.copyfile(built, fresh)
    fresh.replace(_TARGET)
    _load.cache_clear()
    return _TARGET


def source_fingerprint() -> str:
    digest = hashlib.sha256()
    for path in [
        CRATE_DIR / "Cargo.toml",
        CRATE_DIR / "Cargo.lock",
        CRATE_DIR / "build.rs",
        *sorted((CRATE_DIR / "src").glob("*.rs")),
    ]:
        digest.update(path.name.encode())
        digest.update(path.read_bytes())
    return digest.hexdigest()[:16]


@lru_cache(maxsize=1)
def _load() -> ModuleType | None:
    """The module, if it matches the sources here: an old build would answer by old rules."""
    module = _import()
    if module is None:
        return None
    if CRATE_DIR.is_dir() and source_fingerprint() != module.SOURCE:
        return None
    return module


def _import() -> ModuleType | None:
    try:
        return import_module(f"{__name__}.{_MODULE}")
    except ImportError:
        return None
