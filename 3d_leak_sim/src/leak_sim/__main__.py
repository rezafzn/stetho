"""Run the Phase 1 FastAPI engine on the documented bind address."""

from __future__ import annotations

import argparse

import uvicorn


def main() -> None:
    parser = argparse.ArgumentParser(description="Stetho Phase 1 simulation engine")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    uvicorn.run("leak_sim.api:app", host=args.host, port=args.port, reload=False)


if __name__ == "__main__":
    main()
