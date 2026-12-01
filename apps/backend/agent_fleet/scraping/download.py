"""A safe file download tool for agents: `download_file` on the scrapling MCP server.

- Only public http(s) URLs. Every redirect is checked again with the same guard (guard.py).
- The file goes into `downloads/` inside the run's working folder, never anywhere else.
- A size limit (AGENT_FLEET_DOWNLOAD_MAX_MB, default 1024 MB) stops large files. A partial file is deleted.
- The runner turns the tool on only for runs that may edit files (env AGENT_FLEET_DOWNLOADS=1).
"""

import asyncio
import os
import re
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import unquote, urljoin, urlsplit

from pydantic import BaseModel, Field

from .guard import BlockedUrlError, check_public_url

DOWNLOAD_DIR = "downloads"
MAX_REDIRECTS = 10
DEFAULT_MAX_MB = 1024
_UNSAFE = re.compile(r"[^A-Za-z0-9._ -]+")


class DownloadResult(BaseModel):
    path: str = Field(description="Path of the saved file, relative to the run folder")
    bytes: int
    content_type: str | None = None
    final_url: str


def enabled() -> bool:
    return os.environ.get("AGENT_FLEET_DOWNLOADS") == "1"


def limit_bytes(requested_mb: float | None) -> int:
    try:
        ceiling = float(os.environ.get("AGENT_FLEET_DOWNLOAD_MAX_MB", DEFAULT_MAX_MB))
    except ValueError:
        ceiling = DEFAULT_MAX_MB
    mb = ceiling if requested_mb is None else max(0.001, min(float(requested_mb), ceiling))
    return int(mb * 1024 * 1024)


def safe_name(url: str, filename: str | None) -> str:
    raw = filename or unquote(Path(urlsplit(url).path).name) or "download"
    name = _UNSAFE.sub("_", Path(raw).name).strip(" .") or "download"
    return name[:120]


def unique_path(folder: Path, name: str) -> Path:
    target = folder / name
    stem, suffix = target.stem, target.suffix
    n = 1
    while target.exists():
        target = folder / f"{stem} ({n}){suffix}"
        n += 1
    return target


def _fetch(url: str, target_dir: Path, filename: str | None, max_bytes: int) -> DownloadResult:
    from curl_cffi import requests as http  # Scrapling's HTTP client; impersonates a browser

    current = check_public_url(url)
    for _ in range(MAX_REDIRECTS + 1):
        response = http.get(current, stream=True, allow_redirects=False, impersonate="chrome", timeout=60)
        try:
            if response.status_code in (301, 302, 303, 307, 308):
                location = response.headers.get("location")
                if not location:
                    raise ValueError(f"Redirect without a location from {current}")
                current = check_public_url(urljoin(current, location))
                continue
            if response.status_code >= 400:
                raise ValueError(f"The server answered HTTP {response.status_code} for {current}")
            size = response.headers.get("content-length")
            if size and size.isdigit() and int(size) > max_bytes:
                raise ValueError(
                    f"The file is {int(size) / 1048576:.0f} MB. The limit is {max_bytes / 1048576:.0f} MB. "
                    "Give the user the link instead."
                )
            target_dir.mkdir(parents=True, exist_ok=True)
            target = unique_path(target_dir, safe_name(current, filename))
            written = 0
            try:
                with target.open("wb") as fh:
                    for chunk in response.iter_content():
                        if not chunk:
                            continue
                        written += len(chunk)
                        if written > max_bytes:
                            raise ValueError(
                                f"The file is larger than the limit of {max_bytes / 1048576:.0f} MB. "
                                "Give the user the link instead."
                            )
                        fh.write(chunk)
            except BaseException:
                target.unlink(missing_ok=True)
                raise
            return DownloadResult(
                path=f"{DOWNLOAD_DIR}/{target.name}",
                bytes=written,
                content_type=response.headers.get("content-type"),
                final_url=current,
            )
        finally:
            response.close()
    raise ValueError(f"More than {MAX_REDIRECTS} redirects")


async def download_file(
    url: Annotated[str, Field(description="Public http(s) URL of the file.")],
    filename: Annotated[str | None, Field(description="File name to save as. Default: the name in the URL.")] = None,
    max_mb: Annotated[
        float | None, Field(description="Stop when the file is larger than this many MB. Default: the run's limit.")
    ] = None,
) -> DownloadResult:
    """Download a file (dataset, archive, PDF, CSV) into the run folder's downloads/ directory.

    Use it when the user asked for the files themselves. Check the size on the source page first. Files that
    need a login or a data use agreement cannot be downloaded: give the user the link and the steps instead.
    """
    try:
        return await asyncio.to_thread(_fetch, url, Path.cwd() / DOWNLOAD_DIR, filename, limit_bytes(max_mb))
    except BlockedUrlError:
        raise
    except ValueError:
        raise
    except Exception as exc:  # network errors from curl_cffi: report them as a tool error
        raise ValueError(f"Download failed: {exc}") from exc


def register(server: Any) -> None:
    """Add download_file to a Scrapling MCPServer."""
    from mcp.types import ToolAnnotations

    server.add_tool(
        download_file,
        title="Download a file",
        description=download_file.__doc__,
        structured_output=True,
        annotations=ToolAnnotations(read_only_hint=False, destructive_hint=False, open_world_hint=True),
    )
