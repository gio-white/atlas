"""Reading a page on the public web, and only there.

A link is fetched by Atlas itself, from inside your home network. Without a check, a link (or a
page that redirects) could have Atlas read your router or another program on this computer. The
address is checked on the open connection, before anything is asked, so a name that changes
between two look-ups cannot slip through."""

import http.client
import ipaddress
import socket
import urllib.request
from typing import Any


class PrivateAddressError(OSError):
    """The link leads to this computer or its local network."""

    def __init__(self) -> None:
        super().__init__("the link leads to a private address")


class _PublicHTTPConnection(http.client.HTTPConnection):
    def connect(self) -> None:
        super().connect()
        _refuse_private(self)


class _PublicHTTPSConnection(http.client.HTTPSConnection):
    def connect(self) -> None:
        super().connect()
        _refuse_private(self)


class _PublicHTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req: urllib.request.Request) -> Any:
        return self.do_open(_PublicHTTPConnection, req)


class _PublicHTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req: urllib.request.Request) -> Any:
        return self.do_open(_PublicHTTPSConnection, req)


def open_public(request: urllib.request.Request, *, timeout: float) -> Any:
    """Like `urlopen`, for http and https on public addresses. Raises `PrivateAddressError`."""
    # Built by hand: `build_opener` would add the handlers that read ftp and local files.
    opener = urllib.request.OpenerDirector()
    for handler in (
        # Straight to the site: behind a proxy the check would only ever see the proxy.
        urllib.request.ProxyHandler({}),
        _PublicHTTPHandler(),
        _PublicHTTPSHandler(),
        urllib.request.HTTPRedirectHandler(),
        urllib.request.HTTPDefaultErrorHandler(),
        urllib.request.HTTPErrorProcessor(),
        urllib.request.UnknownHandler(),
    ):
        opener.add_handler(handler)
    return opener.open(request, timeout=timeout)


def is_public(address: str) -> bool:
    ip = ipaddress.ip_address(address.split("%", 1)[0])
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def _refuse_private(connection: http.client.HTTPConnection) -> None:
    sock: socket.socket = connection.sock
    if not is_public(sock.getpeername()[0]):
        connection.close()
        raise PrivateAddressError
