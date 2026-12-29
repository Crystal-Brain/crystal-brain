import bpy,numpy as np,base64,json
bpy.ops.wm.read_factory_settings(use_empty=True)
Z=np.load('brain.npz')
def dec(v,f,n):
    m=bpy.data.meshes.new('m');m.from_pydata(v.tolist(),[],f.tolist());o=bpy.data.objects.new('o',m);bpy.context.scene.collection.objects.link(o)
    d=o.modifiers.new('d','DECIMATE');d.ratio=n/len(f);g=o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh();g.calc_loop_triangles()
    V=np.empty(len(g.vertices)*3,'f4');g.vertices.foreach_get('co',V);T=np.empty(len(g.loop_triangles)*3,'i4');g.loop_triangles.foreach_get('vertices',T);return V.reshape(-1,3),T.reshape(-1,3)
Vs=[];Ts=[];k=0
for a,b,n in(('cv','cf',84000),('bv','bf',16000),('sv','sf',2500)):
    v,t=dec(Z[a],Z[b],n);Vs.append(v);Ts.append(t+k);k+=len(v)
V=np.concatenate(Vs);T=np.concatenate(Ts);print(len(V),len(T))
# blender (x,y,z up) -> three (x,z,-y)
W=np.stack([V[:,0],V[:,2],-V[:,1]],1);q=np.round(W/1.6*32767).astype('<i2')
S=Z['sdf'][::4,::4,::4];print(S.shape,S.min(),S.max());s=np.clip(np.round(S/.6*127),-127,127).astype('i1')
b=lambda a:base64.b64encode(a.tobytes()).decode()
open('../src/mesh.js','w').write('export const VN=%d,V="%s",T="%s",SD="%s",DIM=%s,ORG=%s,H=%g;\n'%(len(V),b(q),b(T.astype('<u2') if len(V)<65536 else T.astype('<u4')),b(s),json.dumps(list(S.shape)),json.dumps(Z['org'].tolist()),float(Z['h'])*4))
