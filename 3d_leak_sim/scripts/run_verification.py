#!/usr/bin/env python3
"""Run the Stetho MBD verification sweep and write an exportable report."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from leak_sim.verification import run_verification_sweep, write_verification_outputs  # noqa: E402


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Stetho closed-loop MBD verification sweep")
    parser.add_argument(
        "--out",
        required=True,
        help="Output directory for verification_results.json, verification_report.md, and SVG charts",
    )
    parser.add_argument("--smoke", action="store_true", help="Run the fast reduced sweep used by pytest")
    parser.add_argument("--seed", type=int, default=20190422)
    parser.add_argument(
        "--docs-report",
        default="",
        help="Optional path to also write a copy of the markdown report (for docs/VERIFICATION_REPORT.md)",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    results = run_verification_sweep(smoke=args.smoke, seed=args.seed)
    paths = write_verification_outputs(results, Path(args.out))
    if args.docs_report:
        docs_path = Path(args.docs_report)
        docs_path.parent.mkdir(parents=True, exist_ok=True)
        report = paths["report"].read_text(encoding="utf-8")
        # Point committed docs at docs/assets if that is where charts will live.
        report = report.replace("](assets/", "](assets/")
        docs_path.write_text(report, encoding="utf-8")
    status = "PASS" if results["pass"] else "FAIL"
    print(f"Verification {status}: wrote {paths['report']}")
    print(f"JSON: {paths['json']}")
    return 0 if results["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
