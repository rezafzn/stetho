# Scene Specification — Stetho 3D Line

| Field | Value |
|---|---|
| Document | `docs/SCENE_SPEC.md` |
| CAD file | `simulation_3dsetup.FCStd` |
| CAD units | millimetres, FreeCAD Z-up |
| Simulation units | SI metres, same axis directions as FreeCAD |
| Source of truth | `Document.xml` inside the `.FCStd` archive, cross-checked against the assembly screenshots |

All placements below were read from `Document.xml`. Simulation code must convert millimetres to metres by dividing by 1000. Angles stay in radians internally; degree values are documentary.

## 1. Coordinate frames

### 1.1 World frame `W` (FreeCAD / simulation)

- Origin: conveyor body origin, `(0, 0, 0)`.
- `+X`: across the belt, positive toward the microphone array.
- `+Y`: along the belt. Cans travel in **−Y**, from `Aerosol_in` toward the exit.
- `+Z`: up. Belt top surface is `Z = 0`.

The renderer keeps this Z-up convention (`camera.up = (0, 0, 1)`). A silent Y-up swap is not allowed. If a graphics library requires Y-up internally, the conversion must be an explicit, tested basis change and must not alter physics coordinates.

### 1.2 Array frame `A` (SonicCam-64 local)

- Origin: `mic-array` body origin.
- Local `U = +X_A`, `V = +Y_A`, `W = +Z_A`.
- The baffle faces **−W**.

### 1.3 FreeCAD placement convention

A placement is translation `P = (Px, Py, Pz)` plus unit quaternion `(Q0, Q1, Q2, Q3) = (x, y, z, w)`.

Rotation matrix from the quaternion:

```text
R = | 1-2(y²+z²)   2(xy-zw)    2(xz+yw)  |
    | 2(xy+zw)     1-2(x²+z²)  2(yz-xw)  |
    | 2(xz-yw)     2(yz+xw)    1-2(x²+y²)|
```

A local point maps to world as `p_W = R * p_local + P`.

## 2. Verified assembly placements

| Label | Internal name | Position (mm) | Rotation | Quaternion `(x, y, z, w)` |
|---|---|---|---|---|
| `conveyor-belt` | `Body` | `(0, 0, 0)` | identity | `(0, 0, 0, 1)` |
| `Aerosol_in` | `Body006` | `(0, 430, 67)` | +90° about X | `(0.7071067811865476, 0, 0, 0.7071067811865476)` |
| `Aerosol_kicked` | `Body002` | `(0, 5, 67)` | +90° about X | `(0.7071067811865476, 0, 0, 0.7071067811865476)` |
| `Aerosol_out` | **not in pushed CAD** | `(0, −430, 67)` default | +90° about X | same as the other cans |
| `mic-array` | `Body005` | `(335, 100, 90)` | see §4 | `(-0.7071067811865475, 0, -0.7071067811865476, 0)` |
| Pneumatic `Part` | `Part` | `(-40, 0, 40)` | +90° about Z | `(0, 0, 0.7071067811865476, 0.7071067811865476)` |
| `pneumatic_1` | `Body003` | parent `Part`, local identity | identity in `Part` | `(0, 0, 0, 1)` |
| `pneumatic_2` | `Body004` | local `Y = VarSet.pnemOn` | identity in `Part` | `(0, 0, 0, 1)` |

`VarSet.pnemOn` is stored as **−75.0** in the pushed file, so the saved CAD pose is the **extended** stroke. The expression on `pneumatic_2` is `.Placement.Base.y = VarSet.pnemOn`.

**[TBD: confirm exact Y from updated simulation_3dsetup.FCStd]** for `Aerosol_out`. The default is the symmetric station of `Aerosol_in`. The exit can appears at the left end of the local FreeCAD screenshot and is not a separate body in the pushed file. No object named `Aerosol_out` exists in `Document.xml`.

## 3. Geometry extracted from CAD

### 3.1 Conveyor belt

`conveyor-belt` world bounding box from the body shape:

| Axis | Min (mm) | Max (mm) | Size |
|---|---:|---:|---|
| X | −30 | 30 | **60 mm width** |
| Y | −500 | 500 | **1000 mm straight length** |
| Z | −90 | 0 | 90 mm overall height, belt top at Z = 0 |

Sketch details that the parametric fallback must preserve:

- Straight run: Y from −500 mm to +500 mm.
- End arcs: radius 45 mm, so overall racetrack length is 1090 mm.
- Belt thickness: 5 mm.
- Pad length: 60 mm (the belt width).

Belt centreline used for acoustics and control: `X = 0`, `Z` of the can axis = `67 mm`.

### 3.2 Aerosol can

Both saved can bodies share the same local shape. Local bounding box:

| Axis | Min (mm) | Max (mm) |
|---|---:|---:|
| X | −15.355 | 21.914 |
| Y | −66.419 | 99.592 |
| Z | −22.500 | 22.500 |

The +90° X rotation maps local Y to world Z and local Z to world −Y. With body origin `Z = 67 mm`:

| Quantity | Value |
|---|---|
| Can diameter | **45.0 mm** (local radius 22.5 mm) |
| Can height | **166.0 mm** (local Y span) |
| Bottom above belt top | **0.58 mm** |
| Top | **166.59 mm** |
| Axis height | **Z = 67 mm** |

Parametric fallback: upright cylinder, diameter 45 mm, height 166 mm, axis on the belt centreline, bottom at `Z = 0.58 mm`.

### 3.3 Microphone array baffle

`mic-array` local bounding box: X and Y from −88 mm to +88 mm, Z from −7 mm to +2 mm. The visible outline is the octagonal SonicCam-64 baffle.

From the baffle BREP, cylinder faces of radius **1.6 mm** give **64** unique port centres. Those ports are the simulation microphone positions. Radial extent of the ports: **24.004 mm to 74.276 mm**. Equivalent aperture diameter:

```text
D = 2 * r_max = 148.551 mm = 0.1486 m
```

Minimum port spacing:

```text
d_min = 13.287 mm
```

A centre feature of radius 12.0 mm is present and is **not** a microphone.

Parametric fallback: octagonal plate, across-flats consistent with the 176 mm local span, 64 markers at the coordinates in §5, thickness 9 mm.

### 3.4 Pneumatic actuator

| Part | CAD facts |
|---|---|
| `pneumatic_1` barrel | Local Y from 0 to 155 mm; outer radius 37.5 mm (75 mm OD); mounting flange reaches local Z = 45 mm |
| Barrel pad | 150 mm, reversed, plus 5 mm end pad |
| Bore | Pocket length 137 mm |
| `pneumatic_2` rod | Pad length 135 mm, reversed; rod radius 22.4–22.5 mm; tip pad 5 mm |
| Stroke variable | `pnemOn` from **0 mm retracted** to **−75.0 mm extended** |

## 4. Transform matrices

Homogeneous transforms are written for column vectors, translation in millimetres in this section. Simulation uses the same matrices with translation in metres.

### 4.1 Can, +90° about X

```text
R_can = | 1  0  0 |
        | 0  0 -1 |
        | 0  1  0 |

T_can(Y) = | 1  0  0  0 |
           | 0  0 -1  Y |
           | 0  1  0  67 |
           | 0  0  0  1 |
```

`Y = 430` for `Aerosol_in`, `Y = 5` for `Aerosol_kicked`, `Y = −430` for the default `Aerosol_out`.

### 4.2 Microphone array

Quaternion `(-0.7071067811865475, 0, -0.7071067811865476, 0)` produces:

```text
R_array = | 0  0  1 |
          | 0 -1  0 |
          | 1  0  0 |

T_array = | 0  0  1  335 |
          | 0 -1  0  100 |
          | 1  0  0   90 |
          | 0  0  0    1 |
```

Axis mapping, verified against the CAD axis glyph:

| Local axis | World direction |
|---|---|
| `U (+X_A)` | world `+Z` |
| `V (+Y_A)` | world `−Y` (conveyor travel) |
| `W (+Z_A)` | world `+X` |
| `−W` (facing normal) | world `(−1, 0, 0)` |

The facing normal points at the belt centreline. Stand-off from array origin to belt centreline is **335 mm**.

World position of a local port `(u, v, w)` in millimetres:

```text
X_W = 335 + w
Y_W = 100 - v
Z_W =  90 + u
```

Default acoustic microphone positions use the baffle front plane `w = 0` unless a later calibration file supplies port depth.

### 4.3 Pneumatic `Part`, +90° about Z

```text
R_pneu = | 0 -1  0 |
         | 1  0  0 |
         | 0  0  1 |

T_Part = | 0 -1  0  -40 |
         | 1  0  0    0 |
         | 0  0  1   40 |
         | 0  0  0    1 |
```

Local `+Y` maps to world `−X`. Local `−Y` maps to world `+X`.

### 4.4 Rod stroke

`pneumatic_2` local origin is `(0, pnemOn, 0)` in the `Part` frame, with `pnemOn ∈ [−75, 0]` mm.

World origin of the rod:

```text
X_rod = -40 - pnemOn
Y_rod = 0
Z_rod = 40
```

| `pnemOn` | Rod origin world X | Stroke along world +X |
|---:|---:|---:|
| 0 mm (retracted) | −40 mm | 0 mm |
| −75 mm (extended) | +35 mm | **+75 mm** |

The kick station is the can at `Y = 5 mm`. The rod axis is `Y = 0`, `Z = 40 mm`, which intersects the lower body of a can whose axis is at `Z = 67 mm`.

Normalized stroke command `s ∈ [0, 1]`:

```text
pnemOn_mm = -75 * s
X_rod_mm  = -40 + 75 * s
```

## 5. Microphone port coordinates

Local baffle coordinates of the 64 radius-1.6 mm ports, extracted from `Body005.Shape.brp`. Units: millimetres. IDs are stable sort order by `(v, u)` and are the channel order until a hardware channel map is published.

| ID | u (mm) | v (mm) | r (mm) |
|---:|---:|---:|---:|
| 00 | 36.911 | -59.081 | 69.663 |
| 01 | -35.222 | -54.389 | 64.798 |
| 02 | -22.799 | -48.311 | 53.420 |
| 03 | 23.641 | -45.884 | 51.616 |
| 04 | 37.701 | -45.479 | 59.074 |
| 05 | -54.868 | -41.363 | 68.712 |
| 06 | -41.232 | -40.765 | 57.982 |
| 07 | 51.887 | -40.455 | 65.794 |
| 08 | -27.560 | -35.706 | 45.105 |
| 09 | 34.171 | -31.509 | 46.481 |
| 10 | 20.896 | -29.928 | 36.501 |
| 11 | 47.145 | -27.527 | 54.593 |
| 12 | -42.596 | -26.902 | 50.380 |
| 13 | -56.595 | -25.925 | 62.250 |
| 14 | -26.560 | -22.237 | 34.640 |
| 15 | -69.311 | -21.123 | 72.458 |
| 16 | -12.002 | -20.788 | 24.004 |
| 17 | 58.749 | -18.953 | 61.731 |
| 18 | 22.691 | -15.897 | 27.706 |
| 19 | 37.550 | -15.643 | 40.678 |
| 20 | -38.984 | -14.093 | 41.453 |
| 21 | -53.922 | -11.671 | 55.171 |
| 22 | 48.962 | -8.825 | 49.751 |
| 23 | 67.921 | -6.518 | 68.233 |
| 24 | -66.079 | -5.258 | 66.288 |
| 25 | -28.853 | -3.787 | 29.100 |
| 26 | 33.619 | -1.500 | 33.652 |
| 27 | -47.153 | 0.153 | 47.153 |
| 28 | 57.388 | 2.186 | 57.430 |
| 29 | 43.747 | 7.592 | 44.401 |
| 30 | -59.054 | 8.141 | 59.613 |
| 31 | -36.486 | 8.146 | 37.384 |
| 32 | 73.735 | 8.946 | 74.276 |
| 33 | 62.224 | 16.186 | 64.295 |
| 34 | -48.997 | 18.074 | 52.224 |
| 35 | -67.581 | 18.758 | 70.136 |
| 36 | 33.149 | 19.067 | 38.241 |
| 37 | 48.894 | 19.997 | 52.825 |
| 38 | -23.045 | 23.083 | 32.617 |
| 39 | 19.528 | 23.247 | 30.361 |
| 40 | -36.783 | 23.567 | 43.685 |
| 41 | -5.644 | 25.476 | 26.094 |
| 42 | -56.368 | 29.860 | 63.788 |
| 43 | 62.921 | 32.032 | 70.605 |
| 44 | 35.363 | 32.184 | 47.816 |
| 45 | 49.485 | 34.192 | 60.149 |
| 46 | 4.688 | 35.278 | 35.588 |
| 47 | -16.788 | 36.181 | 39.886 |
| 48 | -43.368 | 36.792 | 56.872 |
| 49 | 19.577 | 37.397 | 42.211 |
| 50 | -29.756 | 39.074 | 49.114 |
| 51 | -60.046 | 42.948 | 73.824 |
| 52 | 32.207 | 45.497 | 55.743 |
| 53 | -3.856 | 45.636 | 45.799 |
| 54 | 45.507 | 48.872 | 66.778 |
| 55 | 13.400 | 49.210 | 51.002 |
| 56 | -45.357 | 50.328 | 67.751 |
| 57 | -15.996 | 51.586 | 54.009 |
| 58 | -30.258 | 53.205 | 61.207 |
| 59 | 24.420 | 57.821 | 62.766 |
| 60 | 2.894 | 58.458 | 58.530 |
| 61 | 37.072 | 62.788 | 72.915 |
| 62 | -10.850 | 64.390 | 65.298 |
| 63 | 12.605 | 68.031 | 69.189 |

World coordinates follow §4.2. The acoustic model consumes these positions in metres.

## 6. Conveyor kinematics

State of can `i`:

```text
Y_i(t) = Y_i(t0) - v_belt * (t - t0)     # travel toward -Y
X_i(t) = X_i(t0)                         # 0 while on the belt
Z_i(t) = 67 mm
```

| Parameter | Default | Range |
|---|---|---|
| `v_belt` | 0.50 m/s | 0.10–1.00 m/s |
| Spawn station | `Y = 430 mm` | matches `Aerosol_in` |
| Inspection array station | `Y = 100 mm` | matches `mic-array` |
| Kick station | `Y = 5 mm` | matches `Aerosol_kicked` |
| Exit station | `Y = −430 mm` | default `Aerosol_out`; TBD |
| Can pitch | 200 mm | configurable demo spacing |

A can that is kicked leaves the belt:

```text
during stroke contact:  X_i increases with the rod, then follows a short reject trajectory off +X
after reject:           can is removed once X_i > belt half-width + can radius
```

The demo reject trajectory is kinematic, not a contact-dynamics solver. The requirement is visual agreement with the CAD kick and a correct pass/leak count.

Key distances:

| Segment | Distance | Time at 0.50 m/s | Time at 1.00 m/s |
|---|---:|---:|---:|
| Array `Y=100` → kick `Y=5` | **95 mm** | **190 ms** | **95 ms** |
| Spawn `Y=430` → array `Y=100` | 330 mm | 660 ms | 330 ms |
| Kick `Y=5` → exit `Y=−430` | 435 mm | 870 ms | 435 ms |

## 7. Pneumatic kinematics

The actuator is a commanded stroke, not a free mass.

```text
s(t) = 0                         retracted
s(t) = clamp((t - t_fire) / T_stroke, 0, 1)     extend
s(t) = clamp(1 - (t - t_retract) / T_stroke, 0, 1)  retract
```

| Parameter | Design-target default | Notes |
|---|---|---|
| `T_valve` | 15 ms | Command to motion start. **[TBD: measure]** |
| `T_stroke` | 60 ms | 0 → 75 mm. **[TBD: measure]** |
| `T_hold` | 40 ms | Dwell at full stroke |
| `T_retract` | 60 ms | Return stroke. **[TBD: measure]** |

Contact with the can is declared when `s ≥ 0.85` and the target can is inside the kick gate `|Y_can − 5 mm| ≤ 12 mm` and still on the belt. These gates are verification parameters, not CAD dimensions.

The saved CAD pose `pnemOn = −75` is the extended visual reference for mesh export. Runtime animation starts from `s = 0`.

## 8. CAD-to-web asset pipeline

```text
simulation_3dsetup.FCStd
        |
        |  export visible bodies, millimetres, Z-up
        v
assets/cad/*.glb     +     assets/cad/manifest.json
        |
        |  if missing or failed
        v
parametric fallback meshes (same transforms, §3 sizes)
```

### 8.1 Export rules

| Rule | Requirement |
|---|---|
| Bodies | `conveyor-belt`, `Aerosol_in` mesh (shared by every can instance), `mic-array`, `pneumatic_1`, `pneumatic_2` |
| `Aerosol_out` | Instance the shared can mesh at the default exit pose until CAD is updated |
| Units | Manifest stores metres; source CAD remains millimetres |
| Axes | glTF export must record the Z-up to renderer mapping; physics stays Z-up |
| Tessellation | Chord deviation ≤ 0.5 mm, enough for the demo, small enough for integrated GPUs |
| Materials | Belt green, barrel yellow, cans / baffle / rod gray, matching the FreeCAD screenshots |
| Hidden CAD | `front_baffle` (`Part__Feature006`) is hidden in the pushed file; the visible `mic-array` body is the render mesh |
| Animation | Do **not** bake the extended rod pose into a static scene. Export the rod at `pnemOn = 0` or apply the §4.4 stroke at runtime |

### 8.2 Manifest fields

`assets/cad/manifest.json` shall contain, for each node: `name`, `source_label`, `translation_m`, `quaternion_xyzw`, `scale`, and `mesh`. The loader checks every node against §2 within 0.1 mm and 0.1°.

### 8.3 Parametric fallback

If any required `.glb` is missing, Tab 1 still runs:

- Belt: rounded racetrack, 1000 mm straight, 60 mm wide, top at Z = 0.
- Can: cylinder Ø45 mm × 166 mm.
- Array: octagonal plate with 64 port markers from §5.
- Actuator: barrel cylinder plus rod, posed by §4.3 and §4.4.

Fallback mode is shown in the UI as `assets: parametric`.

## 9. Inspection plane

The array faces world `−X`. The default acoustic scan plane is the can surface facing the array:

```text
X = +22.5 mm          # can radius; matches the default +X pinhole and Tab 2 marker
Y ∈ [-20, 220] mm     # covers approach through the array station
Z ∈ [10, 180] mm      # covers the can body
```

Tab 2 heatmap axes are array-aligned:

- Horizontal axis: `V` (world `−Y`, along travel), millimetres.
- Vertical axis: `U` (world `+Z`), millimetres.

The mockup’s 0–60 tick style is a visual reference. Production ticks are labelled in millimetres on these physical axes.

## 10. Scene invariants

1. Belt top remains `Z = 0`.
2. Array facing normal remains world `−X`.
3. Rod extension remains world `+X`.
4. Can travel remains world `−Y`.
5. Array-to-kick distance remains 95 mm unless CAD placements change.
6. `Aerosol_out` Y remains flagged TBD until the CAD file contains that body.
