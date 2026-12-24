import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

import pytest

from atlas.domain import LibraryKind, LibraryStatus
from atlas.services import (
    AlreadyExistsError,
    UpstreamError,
    ValidationError,
    create_library_title,
    create_title_from_link,
    lookup_link,
    public_web,
)
from atlas.services.library_lookup import http_get_text

VIDEO = "https://www.youtube.com/watch?v=aircAruvnKk"


def fake_fetch(pages: dict[str, str]):
    calls: list[str] = []

    def fetch(url: str) -> str:
        calls.append(url)
        for prefix, body in pages.items():
            if url.startswith(prefix):
                return body
        raise UpstreamError(f"no page for {url}")

    fetch.calls = calls
    return fetch


YOUTUBE = fake_fetch(
    {
        "https://www.youtube.com/oembed": json.dumps(
            {
                "title": "But what is a neural network?",
                "author_name": "3Blue1Brown",
                "thumbnail_url": "https://i.ytimg.com/vi/aircAruvnKk/hqdefault.jpg",
            }
        )
    }
)


def test_lookup_uses_oembed_without_fetching_the_page(session):
    result = lookup_link(session, VIDEO, fetch=YOUTUBE)
    assert result.suggestion.name == "But what is a neural network?"
    assert result.suggestion.kind is LibraryKind.VIDEO
    assert result.existing is None
    assert all("oembed" in call for call in YOUTUBE.calls)


def test_lookup_falls_back_to_page_meta_and_flags_saved_links(session):
    page = '<title>Arrival (2016)</title><meta property="og:type" content="video.movie">'
    fetch = fake_fetch({"https://example.com/": page})
    result = lookup_link(session, "https://example.com/arrival", fetch=fetch)
    assert result.suggestion.name == "Arrival (2016)"
    assert result.suggestion.kind is LibraryKind.FILM

    create_library_title(
        session, "arrival", kind=LibraryKind.FILM, link="https://example.com/arrival"
    )
    assert lookup_link(session, "https://example.com/arrival", fetch=fetch).existing == "arrival"


def test_lookup_errors(session):
    with pytest.raises(ValidationError):
        lookup_link(session, "not a link", fetch=fake_fetch({}))
    with pytest.raises(UpstreamError):
        lookup_link(session, "https://unreachable.example/", fetch=fake_fetch({}))


def test_create_from_link_fills_fields_and_refuses_duplicates(session):
    title = create_title_from_link(
        session,
        VIDEO,
        status=LibraryStatus.DONE,
        topics=["math"],
        fetch=YOUTUBE,
    )
    assert title.slug == "but-what-is-a-neural-network"
    assert title.creator == "3Blue1Brown"
    assert title.link == VIDEO
    assert title.image_url == "https://i.ytimg.com/vi/aircAruvnKk/hqdefault.jpg"
    assert title.finished_on is not None
    with pytest.raises(AlreadyExistsError):
        create_title_from_link(session, VIDEO, fetch=YOUTUBE)

    other = create_title_from_link(session, f"{VIDEO}&t=10", kind=LibraryKind.OTHER, fetch=YOUTUBE)
    assert other.slug == "but-what-is-a-neural-network-other"
    assert other.kind is LibraryKind.OTHER


def test_create_from_link_needs_a_name(session):
    fetch = fake_fetch({"https://example.com/": "<p>no metadata</p>"})
    with pytest.raises(ValidationError):
        create_title_from_link(session, "https://example.com/blank", fetch=fetch)


# --- reading the page itself ------------------------------------------------------------------


class _Site(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        self.server.asked.append(self.path)
        if self.path == "/elsewhere":
            self.send_response(302)
            self.send_header("Location", "file:///etc/passwd")
            self.end_headers()
            return
        if self.path == "/broken":
            self.wfile.write(b"this is not http\r\n\r\n")
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=made-up")
        self.end_headers()
        self.wfile.write(b"<title>Router settings</title>")

    def log_message(self, format: str, *args: object) -> None:
        return


@pytest.fixture
def site():
    server = ThreadingHTTPServer(("127.0.0.1", 0), _Site)
    server.asked = []
    Thread(target=server.serve_forever, daemon=True).start()
    yield server
    server.shutdown()
    server.server_close()


@pytest.fixture
def as_if_public(monkeypatch):
    """Lets the test site stand in for one on the public web."""
    monkeypatch.setattr(public_web, "is_public", lambda _address: True)


def _url(site, path: str) -> str:
    return f"http://127.0.0.1:{site.server_port}{path}"


def test_a_link_into_your_own_network_is_not_read(site):
    with pytest.raises(ValidationError, match="own network"):
        http_get_text(_url(site, "/admin"))
    assert site.asked == []


def test_a_redirect_cannot_reach_a_local_file(site, as_if_public):
    with pytest.raises(UpstreamError):
        http_get_text(_url(site, "/elsewhere"))


def test_an_answer_that_is_not_http_is_reported(site, as_if_public):
    with pytest.raises(UpstreamError):
        http_get_text(_url(site, "/broken"))


def test_a_link_with_a_space_is_reported(as_if_public):
    with pytest.raises(UpstreamError):
        http_get_text("http://127.0.0.1/a page")


def test_a_page_in_an_unknown_encoding_is_still_read(site, as_if_public):
    assert "Router settings" in http_get_text(_url(site, "/page"))


@pytest.mark.parametrize(
    ("address", "public"),
    [
        ("93.184.215.14", True),
        ("2606:2800:21f:cb07:6820:80da:af6b:8b2c", True),
        ("127.0.0.1", False),
        ("192.168.1.1", False),
        ("100.101.102.103", False),
        ("169.254.169.254", False),
        ("::1", False),
        ("::ffff:127.0.0.1", False),
        ("fe80::1%eth0", False),
    ],
)
def test_which_addresses_are_public(address, public):
    assert public_web.is_public(address) is public
