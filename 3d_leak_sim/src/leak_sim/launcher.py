"""Desktop (pywebview) and browser launch helpers for the two-tab shell."""

from __future__ import annotations

import argparse
import json
import os
import socket
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from typing import Sequence

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8765
WINDOW_TITLE = "Stetho — 3D Can Leak Detection"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Stetho 3D can-leak simulator")
    parser.add_argument("--host", default=DEFAULT_HOST)
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument(
        "--browser",
        action="store_true",
        help="Open the two-tab shell in the system browser instead of pywebview",
    )
    parser.add_argument(
        "--no-open",
        action="store_true",
        help="Serve FastAPI only; do not open a window or browser",
    )
    parser.add_argument(
        "--headless",
        action="store_true",
        help="Alias for --no-open: serve the API and shell without opening a window",
    )
    parser.add_argument(
        "--preset",
        default="",
        help="Apply a built-in demo preset after the server starts (nominal, high_noise, subtle_leak, high_speed)",
    )
    return parser


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    return build_parser().parse_args(argv)


def ui_url(host: str, port: int) -> str:
    display_host = "127.0.0.1" if host in ("0.0.0.0", "::") else host
    return f"http://{display_host}:{port}/"


def wait_for_health(url: str, timeout_s: float = 12.0) -> bool:
    deadline = time.time() + timeout_s
    health = url.rstrip("/") + "/api/health"
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(health, timeout=0.4) as resp:
                if resp.status == 200:
                    return True
        except (urllib.error.URLError, TimeoutError, ConnectionError, socket.timeout):
            time.sleep(0.1)
    return False


def apply_preset_http(url: str, preset_id: str) -> bool:
    target = url.rstrip("/") + f"/api/preset/{preset_id}"
    req = urllib.request.Request(target, data=b"{}", method="POST")
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=4.0) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
            return bool(payload.get("ok", True))
    except (urllib.error.URLError, TimeoutError, ConnectionError, socket.timeout, json.JSONDecodeError, ValueError):
        return False


def start_server(host: str, port: int) -> threading.Thread:
    import uvicorn

    def _run() -> None:
        uvicorn.run("leak_sim.api:app", host=host, port=port, reload=False, log_level="info")

    thread = threading.Thread(target=_run, name="stetho-uvicorn", daemon=True)
    thread.start()
    return thread


def open_browser(url: str) -> None:
    webbrowser.open(url, new=1, autoraise=True)


def open_desktop(url: str) -> bool:
    try:
        import webview
    except Exception:
        return False
    try:
        webview.create_window(WINDOW_TITLE, url, width=1440, height=900, min_size=(760, 560))
        webview.start()
        return True
    except Exception:
        return False


def resolve_port(host: str, port: int) -> int:
    """Return ``port`` if free on ``host``, otherwise an OS-assigned free port."""
    bind_host = "127.0.0.1" if host == "" else host
    if port != 0:
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
                probe.bind((bind_host, port))
            return port
        except OSError:
            pass
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind((bind_host, 0))
        return int(probe.getsockname()[1])


def launch(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    if args.headless:
        args.no_open = True
    if args.preset:
        os.environ["STETHO_PRESET"] = args.preset
    port = resolve_port(args.host, args.port)
    if args.port != 0 and port != args.port:
        print(f"Port {args.port} is already in use; using port {port} instead.")
    url = ui_url(args.host, port)
    start_server(args.host, port)
    if not wait_for_health(url):
        print(f"Stetho server did not become ready at {url}")
        return 1
    preset_id = args.preset or os.environ.get("STETHO_PRESET", "")
    if preset_id:
        if apply_preset_http(url, preset_id):
            print(f"Applied preset: {preset_id}")
        else:
            print(f"Failed to apply preset {preset_id!r}")
            return 1
    print(f"Stetho shell: {url}")
    if args.no_open:
        try:
            while True:
                time.sleep(0.5)
        except KeyboardInterrupt:
            return 0
    if args.browser:
        open_browser(url)
        try:
            while True:
                time.sleep(0.5)
        except KeyboardInterrupt:
            return 0
    if open_desktop(url):
        return 0
    print("pywebview unavailable; falling back to the system browser")
    open_browser(url)
    try:
        while True:
            time.sleep(0.5)
    except KeyboardInterrupt:
        return 0
