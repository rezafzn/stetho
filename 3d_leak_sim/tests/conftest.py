from __future__ import annotations

import pytest

from leak_sim.config import SimConfig
from leak_sim.simulation import Simulation


@pytest.fixture
def default_cfg() -> SimConfig:
    return SimConfig(auto_grid_fallback=False)


def make_sim(**kwargs) -> Simulation:
    cfg = SimConfig(auto_grid_fallback=False, **kwargs)
    sim = Simulation(cfg)
    sim.reset()
    return sim
