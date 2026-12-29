import numpy as np
from scipy.ndimage import map_coordinates,gaussian_filter
from skimage.measure import marching_cubes
rng=np.random.default_rng(7)
# grid : x left/right, y front(-)/back(+), z up
h=0.016
xs=np.arange(-1.15,1.15,h);ys=np.arange(-1.5,1.5,h);zs=np.arange(-1.25,1.05,h)
X,Y,Z=np.meshgrid(xs,ys,zs,indexing='ij')
def ell(x,y,z,c,r):
    q=np.sqrt(((x-c[0])/r[0])**2+((y-c[1])/r[1])**2+((z-c[2])/r[2])**2)
    return (q-1)*min(r)
def smin(a,b,k):
    t=np.clip(.5+.5*(b-a)/k,0,1); return b*(1-t)+a*t-k*t*(1-t)
def smax(a,b,k): return -smin(-a,-b,k)
A=np.abs(X)
c=ell(A,Y,Z,(.36,.03,.12),(.58,1.22,.72))
c=smin(c,ell(A,Y,Z,(.36,-.62,.05),(.46,.62,.55)),.18)
c=smin(c,ell(A,Y,Z,(.40,.72,.05),(.44,.55,.50)),.18)
c=smax(c,-(Z+.36+.10*np.cos(Y*2.2)),.14)            # flat underside
t=ell(A,Y,Z,(.62,-.12,-.34),(.27,.72,.27))           # temporal lobe
groove=np.abs((Z+.13)-.28*(Y+.45))                    # sylvian fissure
c=smin(c,t,.07)
side=np.clip((A-.55)/.3,0,1)*np.clip((.45-Y)/.4,0,1)*np.clip((Y+.75)/.2,0,1)
c=c+.075*side*np.exp(-(groove/.05)**2)
c=smax(c,.028-A,.05)                                  # split of the halves
cb=smin(ell(A,Y,Z,(.33,.80,-.62),(.42,.40,.27)),ell(X,Y,Z,(0,.78,-.62),(.3,.33,.24)),.12)
yb=.32+.18*(-Z-.4)
rs=.15-.05*np.clip((-Z-.5)/.6,0,1)
st=np.maximum(np.sqrt(X**2+((Y-yb)/1.05)**2)-rs,np.maximum(Z+.25,-Z-1.12))
st=smin(st,ell(X,Y,Z,(0,.27,-.52),(.20,.20,.21)),.08)
def band(shape,lam,h,bw=.16):
    n=rng.standard_normal(shape); F=np.fft.rfftn(n)
    k=np.sqrt(sum(a**2 for a in np.meshgrid(np.fft.fftfreq(shape[0],h),np.fft.fftfreq(shape[1],h),np.fft.rfftfreq(shape[2],h),indexing='ij')))
    F*=np.exp(-((k-1/lam)/(bw/lam))**2); f=np.fft.irfftn(F,shape); return f/f.std()
fl=band(X.shape,.27,h,.14); fs=band(X.shape,.14,h)
def mesh(f):
    v,fa,n,_=marching_cubes(f,0,spacing=(h,)*3); v+=np.array([xs[0],ys[0],zs[0]]); return v,fa[:,::-1]
def samp(F,v): return map_coordinates(F,((v-np.array([xs[0],ys[0],zs[0]]))/h).T,order=3,mode='nearest')
def grad(F,v):
    g=np.array([samp(a,v) for a in np.gradient(F,h)]).T; return g/np.linalg.norm(g,axis=1)[:,None]
out={}
c=gaussian_filter(c,.8)
v,f=mesh(c); n=grad(c,v)
a=samp(fl,v)+.25*samp(fs,v)
g=np.exp(-(a/.45)**2)
bulge=np.tanh(np.abs(a)*1.1)
med=np.clip((np.abs(v[:,0])-.05)/.12,.15,1)
d=(-.052*g+.024*bulge)*med
out['cv'],out['cf']=v+n*d[:,None],f
v,f=mesh(cb); n=grad(cb,v)
fol=np.sin((v[:,2]+.10*np.abs(v[:,0])+.12*(v[:,1]-.8)**2)*2*np.pi/.062+.5*samp(fl,v))
out['bv'],out['bf']=v+n*(.014*np.abs(fol)-.01)[:,None],f
v,f=mesh(gaussian_filter(st,1)); out['sv'],out['sf']=v,f
out['sdf']=np.minimum(np.minimum(c,cb),st).astype('f4'); out['org']=np.array([xs[0],ys[0],zs[0]]); out['h']=h
np.savez('brain.npz',**out); print({k:getattr(x,'shape',x) for k,x in out.items()})
