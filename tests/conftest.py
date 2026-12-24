import pytest


@pytest.fixture(autouse=True)
def _answer_to_the_test_client(monkeypatch):
    """`TestClient` calls itself "testserver", which Atlas does not answer to by itself."""
    monkeypatch.setenv("ATLAS_ALLOWED_HOSTS", "testserver")
