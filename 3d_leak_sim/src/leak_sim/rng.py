"""Deterministic PRNG. Seed default matches the 2D simulator lineage."""

from __future__ import annotations

import numpy as np


class SeededRNG:
    def __init__(self, seed: int) -> None:
        self.seed = int(seed)
        self._rng = np.random.Generator(np.random.PCG64(self.seed))

    def reset(self, seed: int | None = None) -> None:
        if seed is not None:
            self.seed = int(seed)
        self._rng = np.random.Generator(np.random.PCG64(self.seed))

    def complex_gaussian(self, shape: tuple[int, ...], variance: float) -> np.ndarray:
        if variance <= 0.0:
            return np.zeros(shape, dtype=np.complex128)
        sigma = np.sqrt(variance * 0.5)
        real = self._rng.normal(0.0, sigma, size=shape)
        imag = self._rng.normal(0.0, sigma, size=shape)
        return real + 1j * imag

    def uniform(self, low: float, high: float, size: int | tuple[int, ...] | None = None) -> np.ndarray:
        return self._rng.uniform(low, high, size=size)

    def normal(self, mean: float, sigma: float, size: int | tuple[int, ...] | None = None) -> np.ndarray:
        return self._rng.normal(mean, sigma, size=size)
