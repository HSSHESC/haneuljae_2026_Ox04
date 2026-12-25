"""Build the five-part kart and its two paint schemes without external assets."""
from pathlib import Path
from PIL import Image, ImageDraw
import numpy as np, math, json, struct, io
from math import sin,cos,pi
atlas=Image.new('RGB',(512,1024))
gold='#ffbf42'; snow='#fff6dd'; dark='#101623'
for k,(red,shade,light) in enumerate([('#ef1634','#880421','#ff5560'),('#125bff','#092490','#36baff')]):
 im=Image.new('RGB',(512,512),dark)
 d=ImageDraw.Draw(im)
 def line(p,c,w):d.line(p,fill=c,width=w,joint='curve')
 def poly(p,c):d.polygon(p,fill=c)
 def ring(x,y,r,c):d.ellipse((x-r,y-r,x+r,y+r),fill=c)
 def flake(x,y,r,c):
  for i in range(6):
   a=i*pi/3
   def pt(h,t=0):return(x+r*(h*sin(a)+t*cos(a)),y+r*(h*cos(a)-t*sin(a)))
   line([pt(0),pt(1)],c,5)
   line([pt(.8,-.24),pt(.56),pt(.8,.24)],c,4)
 # wing
 d.rectangle((0,0,511,109),fill=red)
 d.rectangle((0,88,511,109),fill=shade)
 line([(0,8),(511,8)],gold,6)
 for s in [-1,1]:
  def mirror(p):return [(256+s*x,y) for x,y in p]
  poly(mirror([(28,96),(85,18),(258,18),(258,96)]),dark)
  for i in [0,1,2]:
   x=i*36
   poly(mirror([(134+x,88),(175+x,24),(201+x,24),(160+x,88)]),snow if i==0 else gold if i==1 else red)
  line(mirror([(41,96),(92,20),(160,20)]),light,4)
 flake(256,53,38,snow)
 # rear combination lights, turbines, carbon grille
 for y in range(114,281,8):
  for x in range((y//8%2)*5,512,10):d.rectangle((x,y,x+6,y+3),fill='#293347')
 for s in [-1,1]:
  p=mirror([(18,164),(126,164),(158,130),(246,130),(246,171),(222,171)])
  line(p,shade,23);line(p,light,14);line(p,snow,6)
  for i in range(3):line(mirror([(196+i*19,186),(175+i*19,209)]),gold,8)
  x=256+s*96
  for r,c in [(61,dark),(57,'#8590a5'),(52,'#263045'),(44,light),(40,snow),(36,red),(30,shade),(23,dark),(12,light),(7,snow)]:ring(x,217,r,c)
  for i in range(12):
   a=i*pi/6
   line([(x+29*cos(a),217+29*sin(a)),(x+18*cos(a+.32),217+18*sin(a+.32))],light,3)
 for y in range(189,265,16):line([(233,y),(256,y+10),(279,y)],gold,5)
 # side pods
 d.rectangle((0,288,314,405),fill=red)
 poly([(0,400),(0,376),(230,289),(314,289),(314,405)],shade)
 poly([(0,402),(0,394),(254,299),(314,299),(314,325),(97,402)],snow)
 poly([(132,406),(314,336),(314,345),(167,406)],gold)
 for x in range(18,119,28):line([(x,347),(x+23,302)],dark,12)
 # nose
 d.rectangle((0,414,314,511),fill=red)
 for y in (433,492):line([(0,y),(314,y)],gold,6)
 line([(0,462),(314,462)],snow,14)
 for x in (220,244,268):line([(x,425),(x+18,462),(x,499)],dark,8)
 # rim
 for r,c in [(70,'#343e4e'),(64,dark),(59,red),(55,gold),(51,'#212939'),(44,dark)]:ring(414,360,r,c)
 for i in range(6):
  a=i*pi/3
  line([(414,360),(414+48*cos(a),360+48*sin(a))],'#8794a8',10)
 ring(414,360,20,dark);ring(414,360,12,gold)
 for i,c in enumerate([red,shade,light,dark,'#282e3b',gold,snow,'#11131b','#444e60','#91f4ff','#040b19','#164661']):
  x=322+i%6*31;y=438+i//6*36
  d.rectangle((x,y,x+29,y+33),fill=c)
 atlas.paste(im,(0,512*k))
atlas.save('paint.png')
uv={'wing':(4,3,507,102),'rear':(3,115,508,278),'side':(4,291,310,401),'nose':(4,418,310,506)}
for i,name in enumerate('paint shade light black carbon gold white tire gray ice glass visor'.split()):
 x=337+i%6*31;y=454+i//6*36
 uv[name]=(x-1,y-1,x+1,y+1)
# Model coordinates: X lateral, Y up, Z aft. Per-face normals, shared atlas.
parts=[]
def begin():
 global pos,nrm,tex,idx
 pos=[];nrm=[];tex=[];idx=[];parts.append((pos,nrm,tex,idx))
def face(points,mat,out,coords=None):
 a=np.array(points,float)
 normal=np.cross(a[1]-a[0],a[2]-a[0])
 normal/=np.linalg.norm(normal)
 if coords is None:
  l,t,r,b=uv[mat];coords=[(l,t),(r,t),(r,b),(l,b)][:len(points)]
 flip=normal@out<0
 if flip:normal=-normal
 base=len(pos)
 for p,(u,v) in zip(points,coords):
  pos.append(p);nrm.append(normal);tex.append((u/512,v/1024))
 for i in range(1,len(points)-1):idx.extend([base,base+i+1,base+i] if flip else [base,base+i,base+i+1])
def hull(x,front,rear,top='paint',side='shade',back='black',nose='black'):
 # cross sections z, half-width at floor and roof, bottom and top
 def section(z,w,a,l,h):
  return [(x-a,h,z),(x+a,h,z),(x+w,l,z),(x-w,l,z)]
 f=section(*front);r=section(*rear)
 face(f,nose,[0,0,-1]);face(r,back,[0,0,1])
 for j,m,n in [(0,top,[0,1,0]),(1,side,[1,0,0]),(2,'black',[0,-1,0]),(3,side,[-1,0,0])]:
  a,b=(j,(j+1)%4) if j!=3 else (0,3)
  if j==0 and top=='wing':face([f[0],f[1],r[1],r[0]],m,n)
  elif j==0:face([f[0],r[0],r[1],f[1]],m,n)
  else:face([f[a],r[a],r[b],f[b]],m,n)
begin()
hull(0,(-1.48,.39,.32,.15,.28),(1.43,.83,.75,.15,.29),'carbon','black','carbon')
hull(0,(-1.5,.2,.14,.26,.44),(-.36,.49,.35,.27,.81),'nose','paint','black','gold')
hull(0,(-1.56,1.02,1.0,.18,.24),(-1.28,.95,.92,.23,.34),'wing','gold','carbon','black')
hull(0,(-.41,.46,.43,.24,.72),(.69,.57,.49,.23,.85),'black','shade')
hull(0,(.46,.55,.4,.24,.89),(1.39,.67,.66,.24,.72),'nose','shade','rear')
for s in (-1,1):
 hull(s*.73,(-.54,.25,.18,.22,.53),(.51,.31,.22,.22,.76),'side','side','carbon','black')

 hull(s*.44,(.95,.07,.055,.62,.69),(1.21,.057,.044,.62,1.07),'carbon','carbon','gold')
 hull(s*.98,(-1.54,.04,.045,.18,.37),(-1.24,.04,.04,.19,.46),'gold','paint','paint')
 hull(s*.98,(1.02,.04,.032,.91,1.1),(1.53,.042,.05,.97,1.34),'gold','side','paint')
 for i in range(3):
  hull(s*(.15+.21*i),(1.16,.021,.021,.12,.16),(1.48,.024,.024,.12,.29),'black','carbon','gray')
# rear wing and angled face
hull(0,(1.02,.96,.96,.94,1.01),(1.47,.98,.98,1.,1.265),'wing','paint','wing')
# compact driver, striped racing helmet
hull(0,(-.25,.34,.26,.56,.92),(.39,.38,.34,.58,.995),'carbon','paint','paint')
def helmet():
 rings=[(.935,.235),(1.035,.345),(1.14,.395),(1.33,.386),(1.43,.346),(1.54,.24),(1.585,.112)]
 def pt(j,i):
  y,r=rings[j];a=i*pi/8
  return (r*sin(a),y,.03+r*cos(a)*1.05)
 for i in range(16):
  a=(i+.5)*pi/8
  for j,m in enumerate(['black','paint','white','paint','white','white']):
   if j==2 and cos(a)<.35:m='glass' if cos(a)<-.35 else 'visor'
   elif j>=2 and abs(sin(a))<.2:m='paint'
   elif j==3:m='gold'
   face([pt(j+1,i),pt(j+1,i+1),pt(j,i+1),pt(j,i)],m,[sin(a),0,cos(a)])
  face([pt(6,i),pt(6,i+1),(0,1.59,.03)],'paint',[0,1,0])
helmet()
begin()
for i in range(12):
 a=i*pi/6;b=(i+1)*pi/6
 def w(x,r,t):return(x,r*cos(t),r*sin(t))
 for x,y,r,h,m in [(-.195,-.15,.386,.44,'carbon'),(-.15,.15,.44,.44,'tire'),(.15,.195,.44,.386,'carbon')]:
  face([w(x,r,a),w(y,h,a),w(y,h,b),w(x,r,b)],m,[0,cos((a+b)/2),sin((a+b)/2)])
 for s in [-1,1]:
  face([w(.195*s,.386,a),w(.195*s,.386,b),(.195*s,0,0)],None,[s,0,0],[(414+70*sin(t),360-70*cos(t)) for t in (a,b)]+[(414,360)])
doc=dict(asset={'version':'2.0','generator':'Frost Formula'},scene=0,scenes=[dict(nodes=list(range(5)))],nodes=[dict(name='Chassis',mesh=0)],meshes=[],bufferViews=[],accessors=[],textures=[dict(source=0)],materials=[dict(name='Frost',pbrMetallicRoughness=dict(baseColorTexture=dict(index=0),metallicFactor=0,roughnessFactor=.62))])
for z,end in [(-.88,'front'),(.94,'back')]:
 for s,side in [(-1,'left'),(1,'right')]:
  doc['nodes'].append(dict(name='wheel-'+end+'-'+side,mesh=1,translation=[.9*s,.44,z]))
buf=bytearray()
def view(data):
 doc['bufferViews'].append(dict(buffer=0,byteOffset=len(buf),byteLength=len(data)))
 buf.extend(data);buf.extend(bytes(-len(buf)%4));return len(doc['bufferViews'])-1
def acc(data,t):
 ind=t=='SCALAR'
 arr=np.array(data,dtype='<u2' if ind else '<f4')
 a=dict(bufferView=view(arr.tobytes()),componentType=5123 if ind else 5126,count=len(data),type=t)
 if not ind:a.update(min=arr.min(0).tolist(),max=arr.max(0).tolist())
 doc['accessors'].append(a)
 return len(doc['accessors'])-1
for p,n,u,i in parts:
 attrs=dict(POSITION=acc(p,'VEC3'),NORMAL=acc(n,'VEC3'),TEXCOORD_0=acc(u,'VEC2'))
 doc['meshes'].append(dict(primitives=[dict(attributes=attrs,indices=acc(i,'SCALAR'),material=0)]))
doc['images']=[dict(bufferView=view(Path('paint.png').read_bytes()),mimeType='image/png')]
doc['buffers']=[dict(byteLength=len(buf))]
j=json.dumps(doc).encode();j+=b' '*(-len(j)%4)
Path('Frost.glb').write_bytes(struct.pack('<4sIII4s',b'glTF',2,28+len(j)+len(buf),len(j),b'JSON')+j+struct.pack('<I4s',len(buf),b'BIN')+buf)
print('Triangles',sum(len(part[3])//3*n for part,n in zip(parts,[1,4])))
