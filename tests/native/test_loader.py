"""Choosing the engine: Rust only when built from the sources here and not switched off."""

import shutil
from types import SimpleNamespace

import pytest
from typer.testing import CliRunner

from atlas import native
from atlas.cli.app import app


@pytest.fixture(autouse=True)
def fresh_loader(monkeypatch):
    monkeypatch.delenv(native.NATIVE_ENV_VAR, raising=False)
    native._load.cache_clear()
    yield
    native._load.cache_clear()


def built(monkeypatch, source: str) -> SimpleNamespace:
    module = SimpleNamespace(SOURCE=source)
    monkeypatch.setattr(native, "_import", lambda: module)
    return module


def test_uses_the_module_built_from_these_sources(monkeypatch):
    module = built(monkeypatch, native.source_fingerprint())
    assert native.engine() is module
    assert native.status() == "Rust engine: on"


def test_ignores_a_module_built_from_older_sources(monkeypatch, tmp_path):
    built(monkeypatch, "older")
    present = tmp_path / "atlas_native.abi3.so"
    present.touch()
    monkeypatch.setattr(native, "_TARGET", present)
    assert native.engine() is None
    assert "built from older code" in native.status()


def test_works_without_the_module(monkeypatch):
    monkeypatch.setattr(native, "_import", lambda: None)
    assert native.engine() is None
    assert "atlas build-native" in native.status()


@pytest.mark.parametrize("value", ["off", "OFF", "0", "no"])
def test_can_be_switched_off(monkeypatch, value):
    built(monkeypatch, native.source_fingerprint())
    monkeypatch.setenv(native.NATIVE_ENV_VAR, value)
    assert native.engine() is None
    assert native.status() == "Rust engine: off (ATLAS_NATIVE is set)"


def test_build_command_says_how_to_get_rust(monkeypatch):
    monkeypatch.setattr(shutil, "which", lambda name: None)
    result = CliRunner().invoke(app, ["build-native"])
    assert result.exit_code == 1
    assert "sudo dnf install cargo" in result.output
