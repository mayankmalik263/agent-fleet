"""Refuse URLs that point to this computer or to a private network.

Agents read untrusted web pages. A page could tell an agent to call the local Agent Fleet API
(127.0.0.1:8420, no authentication) or another local service. This guard stops that for the URL
that an agent gives to a scraping tool. Scrapling's own "safe" redirect mode covers redirects.
"""

import ipaddress
import socket
from urllib.parse import urlsplit

ALLOWED_SCHEMES = {"http", "https"}
BLOCKED_HOSTNAMES = {"localhost", "localhost.localdomain", "ip6-localhost", "ip6-loopback"}


class BlockedUrlError(ValueError):
    """The URL is not allowed for agent scraping."""


def _is_internal(address: str) -> bool:
    ip = ipaddress.ip_address(address.split("%", 1)[0])
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return bool(
        ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved or ip.is_unspecified
    )


def _resolve(host: str) -> list[str]:
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        # The fetch will fail on its own. Nothing internal can be reached through a name that does not resolve.
        return []
    return [str(info[4][0]) for info in infos]


def check_public_url(url: str) -> str:
    """Return the URL when it points to a public internet address. Raise BlockedUrlError if not."""
    parts = urlsplit(url.strip())
    if parts.scheme.lower() not in ALLOWED_SCHEMES:
        raise BlockedUrlError(f"Only http and https URLs are allowed, not {parts.scheme or 'no scheme'!r}.")
    host = (parts.hostname or "").rstrip(".").lower()
    if not host:
        raise BlockedUrlError("The URL has no host name.")
    if host in BLOCKED_HOSTNAMES or host.endswith(".localhost"):
        raise BlockedUrlError("URLs on this computer (localhost) are blocked for agents.")
    try:
        addresses = [str(ipaddress.ip_address(host))]
    except ValueError:
        addresses = _resolve(host)
    for address in addresses:
        if _is_internal(address):
            raise BlockedUrlError(
                f"{host} points to a local or private network address ({address}). Agents may only scrape public sites."
            )
    return url
