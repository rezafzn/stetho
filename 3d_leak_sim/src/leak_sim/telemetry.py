"""State snapshot helpers for the WebSocket contract."""

from __future__ import annotations

import base64
from datetime import datetime, timezone

import numpy as np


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
