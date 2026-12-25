"""State snapshot helpers for the WebSocket contract."""

from __future__ import annotations

import base64
from datetime import datetime, timezone
from typing import Any

import numpy as np

LOG_RING_MAX = 500
LOG_SNAPSHOT_MAX = 200


def encode_map_b64(array: np.ndarray) -> str:
    data = np.ascontiguousarray(array, dtype="<f4")
    return base64.b64encode(data.tobytes()).decode("ascii")


def decode_map_b64(payload: str, shape: tuple[int, ...] | None = None) -> np.ndarray:
    raw = base64.b64decode(payload.encode("ascii"))
    arr = np.frombuffer(raw, dtype="<f4")
    if shape is not None:
        arr = arr.reshape(shape)
    return arr


def wall_stamp(now: datetime | None = None) -> str:
    stamp = now or datetime.now(timezone.utc)
    return stamp.strftime("%d/%m/%Y(%H:%M)")


def classify_log_category(message: str) -> str:
    text = message.upper()
    if text.startswith("PASS"):
        return "PASS"
    if text.startswith("LEAK"):
        return "LEAK"
    if text.startswith("FIRE") or text.startswith("REJECT") or "KICK" in text:
        return "KICK"
    if text.startswith("CONFIG"):
        return "CONFIG"
    return "INFO"


def reject_rate_pct(can_count: int, leak_count: int) -> float:
    if can_count <= 0:
        return 0.0
    return 100.0 * float(leak_count) / float(can_count)


def serialize_log_event(ev: Any) -> dict[str, Any]:
    category = getattr(ev, "category", None) or classify_log_category(ev.message)
    return {
        "type": "log",
        "id": int(ev.id),
        "generation": int(getattr(ev, "generation", 0)),
        "t_wall": ev.t_wall,
        "t_sim_s": ev.t_sim_s,
        "level": ev.level,
        "category": category,
        "message": ev.message,
    }
