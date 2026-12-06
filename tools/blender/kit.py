"""Tiny hard-surface kit for building rigid-part mechs in Blender (headless).

Each Part is one mesh object whose origin is its joint pivot; parts are parented
into a hierarchy and animated in code (no skinning). Blender axes: +Z up,
-Y is the model's front (exports to glTF +Z forward, +Y up).
"""
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

_materials = {}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _materials.clear()


def material(name, rgb, metallic=0.3, roughness=0.5, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = roughness
    if emit is not None:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    _materials[name] = m
    return m


class Part:
    def __init__(self, name, pivot, parent=None):
        self.name = name
        self.pivot = Vector(pivot)
        self.parent = parent
        self.bm = bmesh.new()
        self.mats = []
        self.obj = None

    def _slot(self, mat):
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def _merge(self, piece, mat, loc, rot):
        m = Matrix.Translation(Vector(loc)) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
        piece.transform(m)
        slot = self._slot(mat)
        for f in piece.faces:
            f.material_index = slot
        tmp = bpy.data.meshes.new("tmp")
        piece.to_mesh(tmp)
        piece.free()
        self.bm.from_mesh(tmp)
        # from_mesh keeps material_index; faces from earlier pieces are untouched
        bpy.data.meshes.remove(tmp)

    def box(self, mat, size, loc, rot=(0, 0, 0), bevel=0.03, taper=(1, 1), shear=0.0):
        """taper scales the +Z face in (x, y); shear slides the +Z face along Y."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            top = v.co.z > 0
            v.co.x *= size[0] * (taper[0] if top else 1)
            v.co.y *= size[1] * (taper[1] if top else 1)
            v.co.z *= size[2]
            if top:
                v.co.y += shear
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1, affect='EDGES', profile=0.5)
        self._merge(bm, mat, loc, rot)
        return self

    def cyl(self, mat, r1, r2, depth, loc, rot=(0, 0, 0), segments=12, bevel=0.0):
        """Cylinder/cone along local Z (r1 at -Z, r2 at +Z)."""
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments,
                              radius1=r1, radius2=max(r2, 1e-4), depth=depth)
        if bevel > 0:
            ring = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-5]
            bmesh.ops.bevel(bm, geom=ring, offset=bevel, segments=1, affect='EDGES', profile=0.5)
        self._merge(bm, mat, loc, rot)
        return self

    def sphere(self, mat, r, loc, scale=(1, 1, 1), subdiv=2):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r)
        for v in bm.verts:
            v.co.x *= scale[0]
            v.co.y *= scale[1]
            v.co.z *= scale[2]
        self._merge(bm, mat, loc, (0, 0, 0))
        return self

    def build(self):
        for v in self.bm.verts:
            v.co -= self.pivot
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for name in self.mats:
            me.materials.append(_materials[name])
        obj = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(obj)
        self.obj = obj
        return obj


def finish(parts, path):
    """Build every part, parent them (pivots stay put) and export a .glb."""
    for p in parts:
        p.build()
    for p in parts:
        if p.parent is not None:
            p.obj.parent = p.parent.obj
            p.obj.location = p.pivot - p.parent.pivot
        else:
            p.obj.location = p.pivot
    bpy.context.view_layer.update()
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_yup=True)
    tris = sum(len(p.obj.data.polygons) for p in parts)
    print(f"exported {path}: {len(parts)} parts, {tris} faces")
