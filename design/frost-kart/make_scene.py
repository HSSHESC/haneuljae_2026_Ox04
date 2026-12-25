import bpy,math
from mathutils import Vector
from pathlib import Path
folder=Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(folder/'Frost.glb'))
scene=bpy.context.scene
parts=list(scene.objects)
mat=parts[0].data.materials[0]
mat.name='Frost'
for i,name in enumerate(['Scarlet','Cobalt']):
 root=bpy.data.objects.new(name,None)
 scene.collection.objects.link(root)
 for src in parts:
  if i:
   ob=src.copy()
   scene.collection.objects.link(ob)
  else:ob=src
  ob.parent=root
 root.location.x=(i-.5)*2.84
 root.rotation_euler.z=math.radians(14 if i==0 else -14)
bpy.ops.object.select_all(action='DESELECT')
for screen in bpy.data.screens:
 for area in screen.areas:
  if area.type=='VIEW_3D':
   v=area.spaces.active
   v.overlay.show_overlays=False
   v.shading.type='SOLID'
   v.shading.color_type='TEXTURE'
   v.shading.show_cavity=True
   v.region_3d.view_location=(0,0,.78)
   v.region_3d.view_rotation=Vector((0,1,-.35)).to_track_quat('-Z','Y')
   v.region_3d.view_distance=8.7
   v.region_3d.view_perspective='PERSP'
# Workbench texture mode reads UV directly so bake the offset for the blue preview.
copies={}
for ob in scene.objects:
 if ob.type!='MESH' or ob.parent.name!='Cobalt':continue
 key=ob.data.name
 if key not in copies:
  dup=ob.data.copy()
  for v in dup.uv_layers.active.data:v.uv.y-=.5
  copies[key]=dup
 ob.data=copies[key]

for o in scene.objects:
 if o.type=='MESH':print(o.name,o.location[:],o.dimensions[:])
bpy.ops.file.pack_all()
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(folder/'Frost.blend'))
