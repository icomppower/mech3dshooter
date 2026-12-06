"""Player mobile suit "KESTREL" (original design). Run:
   blender -b -P tools/blender/build_suit.py
Height 3.6 u, root origin at the body centre (matches the physics capsule)."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import kit
from kit import Part

kit.reset()
kit.material("armor", (0.82, 0.8, 0.74), 0.15, 0.45)
kit.material("slate", (0.16, 0.22, 0.3), 0.35, 0.5)
kit.material("frame", (0.07, 0.075, 0.085), 0.6, 0.55)
kit.material("accent", (0.9, 0.36, 0.08), 0.2, 0.45)
kit.material("sensor", (0.1, 0.9, 0.75), 0.0, 0.3, emit=(0.15, 1.0, 0.8), strength=6.0)
kit.material("nozzle", (1.0, 0.55, 0.2), 0.0, 0.4, emit=(1.0, 0.5, 0.15), strength=4.0)

R = math.radians
parts = []


def part(name, pivot, parent=None):
    p = Part(name, pivot, parent)
    parts.append(p)
    return p


root = part("suit", (0, 0, 1.8))

# ---- hips ----
hips = part("hips", (0, 0, 1.74), root)
hips.box("frame", (0.62, 0.36, 0.34), (0, 0, 1.72))
hips.box("armor", (0.3, 0.16, 0.42), (0, -0.2, 1.66), taper=(0.7, 1))      # front crotch plate
hips.box("accent", (0.12, 0.05, 0.16), (0, -0.29, 1.74), bevel=0.015)
for s in (-1, 1):
    hips.box("armor", (0.3, 0.12, 0.5), (s * 0.3, -0.24, 1.56), rot=(R(-12), 0, 0), taper=(0.85, 1))  # front skirts
    hips.box("slate", (0.14, 0.44, 0.52), (s * 0.5, 0, 1.56), rot=(0, R(s * 10), 0), taper=(0.8, 0.9))  # side skirts
    hips.box("armor", (0.3, 0.1, 0.42), (s * 0.24, 0.24, 1.6), rot=(R(12), 0, 0))  # rear skirts

# ---- torso ----
torso = part("torso", (0, 0, 1.94), hips)
torso.box("frame", (0.44, 0.34, 0.32), (0, 0, 2.06))                         # waist
torso.box("slate", (1.0, 0.6, 0.5), (0, 0, 2.44), taper=(1.08, 1.05))        # chest block
torso.box("armor", (0.74, 0.2, 0.36), (0, -0.33, 2.5), rot=(R(-14), 0, 0), taper=(1.1, 1))  # chest plate
torso.box("accent", (0.2, 0.08, 0.2), (0, -0.4, 2.3), bevel=0.02)            # cockpit hatch
for s in (-1, 1):
    torso.box("frame", (0.22, 0.1, 0.16), (s * 0.28, -0.42, 2.58), bevel=0.015)  # intakes
    torso.box("armor", (0.3, 0.5, 0.14), (s * 0.4, 0, 2.74), rot=(0, R(s * 8), 0))  # collar
torso.box("frame", (0.3, 0.3, 0.14), (0, 0, 2.76))                           # neck

# ---- head: single visor band and one swept fin ----
head = part("head", (0, 0, 2.84), torso)
head.box("armor", (0.34, 0.4, 0.3), (0, 0, 3.02), taper=(0.86, 0.9))
head.box("slate", (0.2, 0.12, 0.14), (0, -0.2, 2.92), bevel=0.02)             # chin guard
head.box("sensor", (0.3, 0.06, 0.07), (0, -0.2, 3.05), bevel=0.012)           # visor
head.box("slate", (0.1, 0.34, 0.1), (0, 0.02, 3.2), taper=(0.6, 0.8))         # crest
head.box("accent", (0.035, 0.5, 0.26), (0.0, 0.16, 3.38), rot=(R(-38), 0, 0), taper=(1, 0.35), bevel=0.01)  # fin
for s in (-1, 1):
    head.cyl("frame", 0.07, 0.07, 0.06, (s * 0.19, 0.02, 3.02), rot=(0, R(90), 0), segments=8)

# ---- backpack ----
pack = part("backpack", (0, 0.3, 2.44), torso)
pack.box("frame", (0.66, 0.32, 0.62), (0, 0.42, 2.44))
pack.box("slate", (0.5, 0.12, 0.4), (0, 0.6, 2.5))
for s in (-1, 1):
    pack.box("armor", (0.2, 0.3, 0.74), (s * 0.44, 0.46, 2.52), rot=(R(14), R(s * -8), 0), taper=(0.8, 0.8))  # binders
    pack.cyl("frame", 0.15, 0.1, 0.3, (s * 0.2, 0.52, 2.06), segments=10)
    pack.cyl("nozzle", 0.11, 0.07, 0.06, (s * 0.2, 0.52, 1.92), segments=10)

# ---- arms ----
def arm(side, tag):
    s = side
    sh = part(f"shoulder_{tag}", (s * 0.66, 0, 2.62), torso)
    sh.box("armor", (0.5, 0.56, 0.44), (s * 0.82, 0, 2.7), rot=(0, R(s * 12), 0), taper=(0.82, 0.9))
    sh.box("accent", (0.08, 0.3, 0.1), (s * 1.02, 0, 2.6), bevel=0.02)
    sh.cyl("frame", 0.15, 0.15, 0.3, (s * 0.7, 0, 2.6), rot=(0, R(90), 0), segments=10)
    sh.box("frame", (0.24, 0.26, 0.5), (s * 0.84, 0, 2.3))                  # upper arm
    fo = part(f"forearm_{tag}", (s * 0.84, 0, 2.06), sh)
    fo.cyl("frame", 0.13, 0.13, 0.3, (s * 0.84, 0, 2.06), rot=(0, R(90), 0), segments=10)
    fo.box("armor", (0.3, 0.34, 0.6), (s * 0.84, 0, 1.76), taper=(0.9, 0.9))
    fo.box("slate", (0.1, 0.26, 0.4), (s * 1.0, 0, 1.78), bevel=0.02)
    fo.box("frame", (0.22, 0.24, 0.2), (s * 0.84, 0, 1.4), bevel=0.04)       # fist
    return sh, fo


sh_l, fo_l = arm(1, "L")
sh_r, fo_r = arm(-1, "R")

# rifle in the right hand, pointing forward (-Y)
rifle = part("rifle", (-0.84, 0, 1.4), fo_r)
rifle.box("frame", (0.14, 1.0, 0.22), (-0.84, -0.3, 1.4))
rifle.box("slate", (0.18, 0.5, 0.3), (-0.84, -0.12, 1.42))
rifle.cyl("frame", 0.05, 0.05, 0.7, (-0.84, -1.1, 1.42), rot=(R(90), 0, 0), segments=8)
rifle.cyl("accent", 0.075, 0.075, 0.12, (-0.84, -1.42, 1.42), rot=(R(90), 0, 0), segments=8)
rifle.box("frame", (0.1, 0.3, 0.12), (-0.84, -0.3, 1.6))                     # scope
rifle.box("sensor", (0.07, 0.03, 0.07), (-0.84, -0.46, 1.6), bevel=0.01)
rifle.box("frame", (0.1, 0.16, 0.34), (-0.84, 0.16, 1.26), rot=(R(-15), 0, 0))  # magazine

# shield on the left forearm
shield = part("shield", (1.04, 0, 1.8), fo_l)
shield.box("armor", (0.1, 0.8, 1.5), (1.12, -0.04, 1.72), taper=(1, 0.55), bevel=0.04)
shield.box("slate", (0.06, 0.5, 1.0), (1.18, -0.04, 1.7), taper=(1, 0.5), bevel=0.02)
shield.box("accent", (0.05, 0.16, 0.5), (1.21, -0.04, 1.86), bevel=0.02)
shield.box("frame", (0.1, 0.2, 0.3), (1.04, 0, 1.8))

# ---- legs ----
def leg(side, tag):
    s = side
    th = part(f"thigh_{tag}", (s * 0.27, 0, 1.6), hips)
    th.cyl("frame", 0.16, 0.16, 0.24, (s * 0.27, 0, 1.6), rot=(0, R(90), 0), segments=10)
    th.box("armor", (0.34, 0.4, 0.66), (s * 0.28, -0.01, 1.24), taper=(1.12, 1.05))
    th.box("slate", (0.1, 0.3, 0.4), (s * 0.44, 0, 1.26), bevel=0.02)
    sn = part(f"shin_{tag}", (s * 0.28, 0, 0.9), th)
    sn.box("accent", (0.3, 0.16, 0.26), (s * 0.28, -0.2, 0.9), rot=(R(-10), 0, 0), bevel=0.04)  # knee cap
    sn.cyl("frame", 0.14, 0.14, 0.36, (s * 0.28, 0, 0.9), rot=(0, R(90), 0), segments=10)
    sn.box("armor", (0.36, 0.44, 0.72), (s * 0.28, 0.01, 0.52), taper=(0.8, 0.85))
    sn.box("slate", (0.3, 0.2, 0.5), (s * 0.28, 0.22, 0.5), taper=(0.7, 1))    # calf thruster housing
    sn.cyl("nozzle", 0.07, 0.05, 0.05, (s * 0.28, 0.3, 0.27), segments=8)
    ft = part(f"foot_{tag}", (s * 0.28, 0, 0.16), sn)
    ft.box("frame", (0.26, 0.28, 0.16), (s * 0.28, 0, 0.16))
    ft.box("armor", (0.36, 0.56, 0.16), (s * 0.28, -0.14, 0.08), taper=(0.85, 0.8))
    ft.box("slate", (0.3, 0.24, 0.14), (s * 0.28, 0.2, 0.07), taper=(0.9, 0.7))
    return th, sn, ft


leg(1, "L")
leg(-1, "R")

out = os.path.join(os.path.dirname(__file__), "..", "..", "public", "assets", "models", "suit.glb")
kit.finish(parts, os.path.abspath(out))
