# Stetho MBD Verification Report

| Field | Value |
|---|---|
| Generated (UTC) | `2026-12-25T13:22:32Z` |
| Git revision | `2e3a611f3d36b6fbfa7d847e6cde8dba91dfb5a9` |
| Engine version | `0.4.0` |
| Seed | `20190422` |
| Grid | `65 × 65` |
| Asset mode | `glb` |
| Sweep mode | `full` |
| Overall | **PASS** |

Units: millimetres, milliseconds, dB, m/s. Gates follow `docs/VERIFICATION_PLAN.md`.

## Pass / fail summary

| ID | Metric | Measured | Gate | Result |
|---|---|---:|---|---|
| M8 | Localization error | 3.75 mm | ≤ 15 mm | PASS |
| M9 | Detection margin (nominal DAS+DR) | 16.20 dB | ≥ 6 dB | PASS |
| FRR | False-reject rate (nominal all-pass) | 0.000 ratio | 0 | PASS |
| FNR | Missed-leak rate (nominal mixed line) | 0.000 ratio | 0 | PASS |
| M11 | Reject timing error at 0.50 m/s | 1.00 ms | ≤ 10 ms | PASS |
| M12 | Latency budget margin at 0.50 m/s | 65.67 ms | ≥ 20 ms | PASS |

## Localization error (M8)

Maximum error **3.75 mm** against a **15 mm** gate at SNR 20 dB, stationary DAS+DR.

| Pose | Region | Y (mm) | Z (mm) | Error (mm) | Peak (dB) | Result |
|---|---|---:|---:|---:|---:|---|
| body_mid | can_body | 100.0 | 67.0 | 1.22 | 86.2 | PASS |
| body_low | can_body | 100.0 | 45.0 | 3.12 | 86.3 | PASS |
| body_high | can_body | 100.0 | 90.0 | 0.31 | 86.3 | PASS |
| body_upstream | can_body | 115.0 | 67.0 | 1.22 | 86.1 | PASS |
| body_downstream | can_body | 85.0 | 67.0 | 1.22 | 86.2 | PASS |
| valve_rim | valve_rim | 100.0 | 145.0 | 3.13 | 86.2 | PASS |
| valve_rim_high | valve_rim | 100.0 | 155.0 | 3.75 | 86.0 | PASS |

![Localization error](assets/localization_error.svg)

## Detection margin (M9)

Peak-to-threshold margin and MSR across algorithms and factory ambient cases. The M9 gate applies to the nominal DAS+DR leak.

| Algorithm | Noise | SNR (dB) | Floor below leak (dB) | Peak (dB) | Margin vs 70 dB | Peak−bg (dB) | MSR (dB) |
|---|---|---:|---:|---:|---:|---:|---:|
| DAS | quiet | 30 | 28 | 86.3 | 16.3 | 26.5 | 8.4 |
| DAS | nominal | 20 | 20 | 86.2 | 16.2 | 26.1 | 8.3 |
| DAS | elevated | 12 | 12 | 86.1 | 16.1 | 24.5 | 7.9 |
| DAS | factory | 8 | 8 | 85.9 | 15.9 | 22.6 | 7.5 |
| DAS | harsh | 6 | 6 | 85.8 | 15.8 | 21.2 | 7.2 |
| DAS+DR | quiet | 30 | 28 | 86.3 | 16.3 | 15.8 | 8.8 |
| DAS+DR | nominal | 20 | 20 | 86.2 | 16.2 | 15.6 | 8.7 |
| DAS+DR | elevated | 12 | 12 | 86.1 | 16.1 | 15.5 | 8.3 |
| DAS+DR | factory | 8 | 8 | 85.9 | 15.9 | 15.9 | 7.9 |
| DAS+DR | harsh | 6 | 6 | 85.8 | 15.8 | 16.1 | 7.7 |
| CLEAN | quiet | 30 | 28 | 86.2 | 16.2 | 24.5 | 17.2 |
| CLEAN | nominal | 20 | 20 | 86.1 | 16.1 | 23.6 | 17.0 |
| CLEAN | elevated | 12 | 12 | 85.9 | 15.9 | 21.9 | 12.9 |
| CLEAN | factory | 8 | 8 | 85.8 | 15.8 | 22.1 | 10.5 |
| CLEAN | harsh | 6 | 6 | 85.6 | 15.6 | 21.9 | 9.1 |

![Peak-to-background margin vs noise](assets/detection_margin.svg)

## Classification rates (FRR / FNR)

Closed-loop belt trials. FRR is false rejects among pass cans. FNR is missed leaks among leaking cans. Speeds above the live budget use `allow_miss` so the requested belt speed is actually applied.

| Scenario | Speed (m/s) | Applied (m/s) | Leak SPL (dB) | Cans | FRR | FNR | Timing error (ms) | Budget |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| all_pass | 0.50 | 0.500 | 86 | 6 | 0.000 | 0.000 | — | closed |
| mixed | 0.50 | 0.500 | 86 | 6 | 0.000 | 0.000 | 1.00 | closed |
| mixed | 0.50 | 0.500 | 76 | 6 | 0.000 | 0.000 | 1.00 | closed |
| mixed | 0.50 | 0.500 | 70 | 6 | 0.000 | 0.000 | 1.00 | closed |
| all_pass | 0.75 | 0.750 | 86 | 6 | 0.000 | 0.000 | — | closed |
| mixed | 0.75 | 0.750 | 86 | 6 | 0.000 | 0.000 | 1.33 | closed |
| mixed | 0.75 | 0.750 | 76 | 6 | 0.000 | 0.000 | 1.33 | closed |
| mixed | 0.75 | 0.750 | 70 | 6 | 0.000 | 0.000 | 1.33 | closed |
| all_pass | 1.00 | 1.000 | 86 | 6 | 0.000 | 0.000 | — | open |
| mixed | 1.00 | 1.000 | 86 | 6 | 0.000 | 0.000 | 1.00 | open |
| mixed | 1.00 | 1.000 | 76 | 6 | 0.000 | 0.000 | 1.00 | open |
| mixed | 1.00 | 1.000 | 70 | 6 | 0.000 | 0.500 | 0.00 | open |

## 95 mm latency budget

Array-to-kick travel is **95.0 mm**. At 0.50 m/s the ceiling is **190 ms**; at 1.00 m/s it is **95 ms**.

- Maximum safe conveyor speed (DAS+DR, measured/design `T_need`): **0.764 m/s**
- Required pre-trigger lead time (`T_act = T_valve + T_stroke_contact`): **66.0 ms**
- Budget at 1.00 m/s: **OPEN**

| Algorithm | T_frame (ms) | T_bf (ms) | T_decide (ms) | T_act (ms) | T_margin (ms) | T_need (ms) | Margin @ 0.50 m/s | Margin @ 1.00 m/s | v_max (m/s) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| DAS | 21.3 | 15.0 | 2.0 | 66.0 | 20.0 | 124.3 | 65.7 | -29.3 | 0.764 |
| DAS+DR | 21.3 | 15.0 | 2.0 | 66.0 | 20.0 | 124.3 | 65.7 | -29.3 | 0.764 |
| CLEAN | 21.3 | 38.4 | 2.0 | 66.0 | 20.0 | 147.7 | 42.3 | -52.7 | 0.643 |

![Latency budget breakdown](assets/latency_budget.svg)


Nominal closed-loop reject at 0.50 m/s: contact Y = `4.50 mm`, timing error `1.00 ms`.

## Open TBD items

- Aerosol_out Y pose unconfirmed in pushed CAD
- T_valve and T_stroke remain design-target defaults
- Hardware channel map unpublished; engine uses CAD port sort

## How to reproduce

```bash
cd 3d_leak_sim
python3 scripts/run_verification.py --out ../docs/verification_out
```

