"""TYPHON, the Walking Fortress (original design). Run:
   blender -b -P tools/blender/build_typhon.py
About 54 u tall (15x the player suit). Root origin on the ground under the body.
Legs are modelled straight down from their joint pivots; the game poses them
with two-bone IK, so their rest placement here does not matter."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import kit
from kit import Part

kit.reset()
kit.material("hull", (0.13, 0.14, 0.16), 0.55, 0.5)
kit.material("plate", (0.3, 0.28, 0.24), 0.3, 0.6)
kit.material("plate_dark", (0.2, 0.19, 0.18), 0.35, 0.6)
kit.material("hazard", (0.7, 0.15, 0.06), 0.2, 0.5)
kit.material("frame", (0.05, 0.05, 0.06), 0.7, 0.5)
kit.material("core", (1.0, 0.5, 0.15), 0.0, 0.3, emit=(1.0, 0.42, 0.1), strength=9.0)
kit.material("eye", (1.0, 0.1, 0.05), 0.0, 0.3, emit=(1.0, 0.08, 0.03), strength=7.0)
kit.material("gen", (0.2, 0.7, 1.0), 0.0, 0.3, emit=(0.15, 0.6, 1.0), strength=7.0)

R = math.radians
parts = []
BODY_Z = 30.0
L1 = 16.0   # upper leg
L2 = 36.0   # lower leg


def part(name, pivot, parent=None):
    p = Part(name, pivot, parent)
    parts.append(p)
    return p


root = part("typhon", (0, 0, 0))

# ---- body: an eight-sided fortress hull ----
body = part("body", (0, 0, BODY_Z), root)
body.cyl("hull", 10.5, 14.0, 5.0, (0, 0, BODY_Z - 3.5), segments=8, bevel=0.5)      # belly
body.cyl("hull", 14.0, 14.0, 4.5, (0, 0, BODY_Z + 1.2), segments=8, bevel=0.4)      # main ring
body.cyl("plate_dark", 14.0, 12.0, 2.6, (0, 0, BODY_Z + 4.7), segments=8, bevel=0.3)  # deck
body.cyl("frame", 6.0, 6.0, 1.2, (0, 0, BODY_Z + 6.4), segments=12)                 # core pedestal
body.cyl("frame", 4.0, 7.0, 3.0, (0, 0, BODY_Z - 7.2), segments=8)                  # under-hull
body.cyl("eye", 2.0, 2.6, 0.5, (0, 0, BODY_Z - 8.9), segments=8)
for i in range(8):
    a = R(i * 45 + 22.5)
    x, y = math.cos(a) * 14.2, math.sin(a) * 14.2
    body.box("plate", (9.5, 1.0, 5.6), (x, y, BODY_Z + 0.6), rot=(R(-8), 0, a + R(90)), bevel=0.25, taper=(0.9, 1))
    body.box("hazard", (3.0, 0.5, 0.9), (math.cos(a) * 14.9, math.sin(a) * 14.9, BODY_Z - 1.6), rot=(0, 0, a + R(90)), bevel=0.1)
# front emitter (mega-beam) under the prow, front is -Y
body.box("plate_dark", (7.0, 6.0, 4.0), (0, -13.5, BODY_Z - 3.4), rot=(R(18), 0, 0), bevel=0.4, taper=(0.75, 0.8))
body.cyl("frame", 2.2, 2.6, 3.0, (0, -16.2, BODY_Z - 4.6), rot=(R(70), 0, 0), segments=10)
body.cyl("eye", 1.5, 1.8, 0.5, (0, -17.5, BODY_Z - 5.1), rot=(R(70), 0, 0), segments=10)
# masts
body.cyl("frame", 0.35, 0.2, 14.0, (-9.5, 6.5, BODY_Z + 12.5), segments=6)
body.cyl("frame", 0.3, 0.15, 10.0, (8.5, 8.0, BODY_Z + 10.5), segments=6)
body.box("eye", (0.6, 0.6, 0.6), (-9.5, 6.5, BODY_Z + 19.6), bevel=0.1)
# leg sockets
for i in range(4):
    a = R(45 + i * 90)
    body.cyl("frame", 3.2, 3.2, 4.0, (math.cos(a) * 12, math.sin(a) * 12, BODY_Z - 2.0), rot=(R(90), 0, a + R(90)), segments=10)

# ---- core: glows under the shell ----
core = part("core", (0, 0, BODY_Z + 11.0), body)
core.sphere("core", 4.4, (0, 0, BODY_Z + 11.0), subdiv=2)
for k in range(3):
    core.cyl("frame", 5.0, 5.0, 0.5, (0, 0, BODY_Z + 11.0), rot=(R(90 if k else 0), R(60 * k), 0), segments=16)

# ---- shell: two armored half-domes hinged at the sides ----
def shell(side, tag):
    s = side
    sh = part(f"shell_{tag}", (s * 11.5, 0, BODY_Z + 6.2), body)
    RAD = 11.2
    for ring, (elev, w, h) in enumerate(((18, 7.4, 6.6), (46, 6.4, 6.4), (72, 4.6, 5.8))):
        n = 5 - ring
        for j in range(n):
            # azimuth across this half: from front (-Y) round the side to the back
            az = R(-90 + (j + 0.5) * 180 / n) if s > 0 else R(90 + (j + 0.5) * 180 / n)
            el = R(elev)
            x = math.cos(el) * math.cos(az) * RAD
            y = math.cos(el) * math.sin(az) * RAD
            z = BODY_Z + 6.4 + math.sin(el) * RAD
            sh.box("plate" if (ring + j) % 2 == 0 else "plate_dark", (w, 0.9, h), (x, y, z),
                   rot=(el, 0, az - R(90)), bevel=0.22, taper=(0.72, 1))
    sh.box("hazard", (0.8, 14.0, 1.0), (s * 0.6, 0, BODY_Z + 17.6), bevel=0.15)      # seam trim
    sh.box("frame", (1.4, 16.0, 1.4), (s * 11.5, 0, BODY_Z + 6.2), bevel=0.2)        # hinge
    return sh


shell(1, "L")
shell(-1, "R")

# ---- six rim turrets (modelled facing front; aimed in code) ----
for i in range(6):
    a = R(30 + i * 60)
    x, y = math.cos(a) * 13.0, math.sin(a) * 13.0
    z = BODY_Z + 6.8
    t = part(f"turret_{i}", (x, y, z), body)
    t.cyl("frame", 2.3, 2.0, 1.4, (x, y, z), segments=10)
    t.box("plate", (3.4, 3.6, 2.4), (x, y + 0.2, z + 1.7), bevel=0.25, taper=(0.8, 0.8))
    t.box("eye", (1.2, 0.3, 0.5), (x, y - 1.6, z + 2.1), bevel=0.06)
    for s in (-1, 1):
        t.cyl("frame", 0.36, 0.36, 5.0, (x + s * 0.9, y - 3.8, z + 1.5), rot=(R(90), 0, 0), segments=8)
        t.cyl("hazard", 0.5, 0.5, 0.7, (x + s * 0.9, y - 6.0, z + 1.5), rot=(R(90), 0, 0), segments=8)

# ---- two barrier generators low on the back (+Y) ----
for i, sx in enumerate((-1, 1)):
    x, y, z = sx * 6.5, 14.6, BODY_Z - 4.2
    gp = part(f"gen_{i}", (x, y, z), body)
    gp.box("plate_dark", (4.4, 3.4, 5.4), (x, y - 0.4, z), bevel=0.3, taper=(0.85, 0.9))
    gp.cyl("gen", 1.9, 1.9, 0.7, (x, y + 1.5, z + 0.6), rot=(R(90), 0, 0), segments=12)
    gp.cyl("frame", 2.3, 2.3, 0.5, (x, y + 1.3, z + 0.6), rot=(R(90), 0, 0), segments=12)
    gp.cyl("gen", 0.35, 0.35, 5.0, (x, y + 0.6, z + 4.2), segments=6)
    gp.box("frame", (5.0, 1.0, 1.0), (x, y - 0.4, z + 3.0), bevel=0.15)

# ---- legs: straight down from the pivot, front (-Y) is the outward face ----
for i in range(4):
    up = part(f"leg_{i}_upper", (0, 0, 0), root)
    up.cyl("frame", 2.8, 2.8, 4.6, (0, 0, 0), rot=(0, R(90), 0), segments=10)        # hip drum
    up.box("hull", (3.4, 3.0, L1), (0, 0, -L1 / 2), bevel=0.35, taper=(1.25, 1.2))
    up.box("plate", (4.0, 1.0, L1 * 0.62), (0, -1.9, -L1 * 0.5), bevel=0.2)
    up.cyl("frame", 0.5, 0.5, L1 * 0.8, (1.2, 1.7, -L1 * 0.5), segments=6)            # hydraulics
    up.cyl("frame", 0.5, 0.5, L1 * 0.8, (-1.2, 1.7, -L1 * 0.5), segments=6)

    lo = part(f"leg_{i}_lower", (0, 0, 0), root)
    lo.cyl("frame", 3.4, 3.4, 5.4, (0, 0, 0), rot=(0, R(90), 0), segments=10)         # knee drum
    lo.box("hull", (4.2, 3.8, L2), (0, 0, -L2 / 2), bevel=0.4, taper=(1.35, 1.3))
    lo.box("plate_dark", (4.8, 1.2, L2 * 0.5), (0, -2.2, -L2 * 0.62), bevel=0.25, taper=(1.15, 1))
    lo.box("hazard", (4.9, 0.5, 1.4), (0, -2.75, -L2 * 0.36), bevel=0.1)
    lo.cyl("frame", 0.6, 0.6, L2 * 0.7, (0, 2.3, -L2 * 0.5), segments=6)

    kn = part(f"knee_{i}", (0, 0, 0), lo)
    kn.box("plate", (6.2, 1.6, 7.6), (0, -3.6, -0.4), rot=(R(-8), 0, 0), bevel=0.35, taper=(0.72, 1))
    kn.box("hazard", (2.2, 0.5, 2.6), (0, -4.5, 0.2), rot=(R(-8), 0, 0), bevel=0.12)

    ft = part(f"foot_{i}", (0, 0, 0), root)
    ft.cyl("frame", 2.6, 2.6, 2.4, (0, 0, 1.6), segments=10)
    ft.cyl("hull", 5.6, 4.4, 2.2, (0, 0, 1.1), segments=8, bevel=0.3)
    for k in range(4):
        a = R(k * 90)
        ft.box("plate_dark", (2.6, 4.4, 1.6), (math.sin(a) * 5.2, -math.cos(a) * 5.2, 0.8), rot=(0, 0, a), bevel=0.25, taper=(0.8, 0.7))

out = os.path.join(os.path.dirname(__file__), "..", "..", "public", "assets", "models", "typhon.glb")
kit.finish(parts, os.path.abspath(out))
