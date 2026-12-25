"""Run the Stetho two-tab simulator (pywebview desktop or --browser fallback)."""

from __future__ import annotations

from leak_sim.launcher import launch


def main() -> None:
    raise SystemExit(launch())


if __name__ == "__main__":
    main()
