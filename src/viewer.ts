import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { VN, V, T, SD, DIM, ORG, H } from './mesh';

export type Vec3 = [number, number, number];
export type Edge = [number, number];
export interface GraphNote {
	id: string;
	name: string;
	group: number;
	color: string;
	deg: number;
	r: number;
}
type Saved = Record<string, Vec3>;
type Plane = [number, number, number, number];
interface Options {
	spin: boolean;
	labels: boolean;
	light: boolean;
	open: (path: string, e: PointerEvent) => void;
}
interface GemUniforms {
	[k: string]: THREE.IUniform<unknown>;
	P: THREE.IUniform<THREE.Vector4[]>;
	C: THREE.IUniform<THREE.Color>;
	dim: THREE.IUniform<number>;
	glow: THREE.IUniform<number>;
}
interface ShellUniforms {
	[k: string]: THREE.IUniform<unknown>;
	S: THREE.IUniform<THREE.Texture | null>;
	px: THREE.IUniform<THREE.Vector2>;
	bend: THREE.IUniform<number>;
	clear: THREE.IUniform<number>;
}
interface Shape {
	geo: THREE.BufferGeometry;
	planes: THREE.Vector4[];
}
interface Gem {
	mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	u: GemUniforms;
	c: THREE.Color;
}
interface Shell {
	mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	u: ShellUniforms;
}
interface Flight {
	p: THREE.Vector3;
	t: THREE.Vector3;
	s: number;
	p0: THREE.Vector3;
	t0: THREE.Vector3;
}
interface Tag {
	i: number;
	d: HTMLElement;
	w: number;
}

const bytes = (s: string) => {
	const b = atob(s),
		u = new Uint8Array(b.length);
	for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
	return u.buffer;
};
const rand = (seed: number) => () => {
	seed |= 0;
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const hash = (s: string) => {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
	return h >>> 0;
};
const esc = (v: Vec3) => new THREE.Vector3(v[0], v[2], -v[1]); // brain axes (z up) to screen axes (y up)

/* ---------- layout: keep every note inside the brain ---------- */
let sdf: Int8Array | null = null;
function sd(x: number, y: number, z: number) {
	if (!sdf) sdf = new Int8Array(bytes(SD));
	const c = (v: number, n: number) => Math.min(Math.max(v, 0), n - 1.001);
	const a = c((x - ORG[0]) / H, DIM[0]),
		b = c((y - ORG[1]) / H, DIM[1]),
		d = c((z - ORG[2]) / H, DIM[2]);
	const i = a | 0,
		j = b | 0,
		k = d | 0,
		u = a - i,
		v = b - j,
		w = d - k,
		g = (p: number, q: number, r: number) => sdf[(p * DIM[1] + q) * DIM[2] + r];
	const m = (p: number, q: number, t: number) => p + (q - p) * t;
	return (
		(m(
			m(m(g(i, j, k), g(i, j, k + 1), w), m(g(i, j + 1, k), g(i, j + 1, k + 1), w), v),
			m(m(g(i + 1, j, k), g(i + 1, j, k + 1), w), m(g(i + 1, j + 1, k), g(i + 1, j + 1, k + 1), w), v),
			u,
		) /
			127) *
		0.6
	);
}
const HOMES: Vec3[] = [
	[0, 0, 0.35],
	[0.45, -0.75, 0.15],
	[-0.1, -0.35, 0.5],
	[0.55, 0.1, 0.25],
	[0.45, 0.75, 0.15],
	[-0.5, -0.3, -0.05],
	[-0.35, 0.8, 0.1],
	[-0.5, 0.3, 0.25],
	[0.5, -0.3, -0.05],
	[-0.5, -0.75, 0.2],
];
export function layout(nodes: GraphNote[], edges: Edge[], saved: Saved): Vec3[] {
	const N = nodes.length,
		big = Math.min(1, Math.pow(70 / Math.max(N, 1), 0.4)),
		crowd = Math.min(1, 70 / Math.max(N, 1));
	const P = nodes.map((n): Vec3 => {
		const s = saved && saved[n.id];
		if (s) return [s[0], s[1], s[2]];
		const r = rand(hash(n.id)),
			h = HOMES[n.group % HOMES.length];
		const g = () => (r() + r() + r() - 1.5) * 0.45;
		return [h[0] + g(), h[1] + g(), h[2] + g()];
	});
	const R = nodes.map((n) => (0.024 + 0.0098 * Math.sqrt(n.deg)) * big);
	nodes.forEach((n, i) => (n.r = R[i]));
	const known = nodes.filter((n) => saved && saved[n.id]).length,
		its = N > 2500 ? 40 : N > 1200 ? 90 : N > 400 ? 260 : known === N ? 0 : known > N * 0.7 ? 200 : 700;
	const F = P.map((): Vec3 => [0, 0, 0]),
		e = 0.05;
	for (let it = 0; it < its; it++) {
		for (const f of F) f[0] = f[1] = f[2] = 0;
		for (let i = 0; i < N; i++)
			for (let j = i + 1; j < N; j++) {
				const x = P[i][0] - P[j][0],
					y = P[i][1] - P[j][1],
					z = P[i][2] - P[j][2],
					d = Math.sqrt(x * x + y * y + z * z) + 1e-4;
				let q = Math.min((0.006 * crowd * big * big) / (d * d), 0.3);
				const o = R[i] + R[j] + 0.05 * big - d;
				if (o > 0) q += o * 3;
				q /= d;
				F[i][0] += x * q;
				F[i][1] += y * q;
				F[i][2] += z * q;
				F[j][0] -= x * q;
				F[j][1] -= y * q;
				F[j][2] -= z * q;
			}
		for (const [a, b] of edges) {
			const w = 0.064 / Math.sqrt(Math.min(nodes[a].deg, nodes[b].deg) || 1);
			for (let k = 0; k < 3; k++) {
				const l = (P[b][k] - P[a][k]) * w;
				F[a][k] += l;
				F[b][k] -= l;
			}
		}
		for (let i = 0; i < N; i++) {
			const p = P[i],
				h = HOMES[nodes[i].group % HOMES.length],
				f = F[i];
			for (let k = 0; k < 3; k++) f[k] += (h[k] - p[k]) * 0.25;
			const pen = sd(...p) + 0.13 + R[i];
			if (pen > 0) {
				const g = [
					sd(p[0] + e, p[1], p[2]) - sd(p[0] - e, p[1], p[2]),
					sd(p[0], p[1] + e, p[2]) - sd(p[0], p[1] - e, p[2]),
					sd(p[0], p[1], p[2] + e) - sd(p[0], p[1], p[2] - e),
				];
				const l = Math.hypot(...g) || 1;
				for (let k = 0; k < 3; k++) f[k] -= (g[k] / l) * pen * 9;
			}
			for (let k = 0; k < 3; k++) p[k] += Math.max(-1, Math.min(1, f[k])) * 0.05;
		}
	}
	// Nothing is allowed outside the glass.
	for (let i = 0; i < N; i++) {
		for (let n = 0; n < 60 && sd(...P[i]) > -0.05 - R[i]; n++) {
			P[i][0] += (Math.sign(P[i][0] || 1) * 0.35 - P[i][0]) * 0.06;
			P[i][1] *= 0.94;
			P[i][2] += (0.12 - P[i][2]) * 0.06;
		}
	}
	return P;
}

/* ---------- light the glass sees ---------- */
const ENV = `
vec3 env(vec3 d){
  float h=d.y*.5+.5;
  vec3 c=mix(vec3(.01,.02,.05),vec3(.02,.05,.12),smoothstep(0.,.35,h));
  c=mix(c,vec3(.10,.20,.42),smoothstep(.35,.52,h));c=mix(c,vec3(.05,.09,.20),smoothstep(.52,.60,h));
  c=mix(c,vec3(.22,.36,.65),smoothstep(.60,.80,h));c=mix(c,vec3(.55,.75,1.),smoothstep(.8,1.,h));
  #define SB(x,y,z,t,s) c+=s*vec3(.93,.97,1.)*smoothstep(t-SOFT,t+SOFT,dot(d,normalize(vec3(x,y,z))));
  SB(-.6,.62,-.5,.93,3.4) SB(.75,.3,-.6,.955,2.8) SB(-.7,.3,.65,.96,2.5) SB(.2,.63,.75,.95,2.5)
  SB(.9,-.1,.4,.975,2.1) SB(-.1,-.25,-.95,.96,1.8) SB(-.95,-.2,-.1,.97,1.8) SB(.35,-.8,.5,.965,1.1)
  return c;
}`;

/* ---------- cut crystals, traced in the shader ---------- */
const NP = 20;
function gemShape(seed: number): Shape {
	const r = rand(seed),
		pl: Plane[] = [],
		j = (a: number) => (r() - 0.5) * a;
	for (let i = 0; i < 6; i++) {
		const a = (i * Math.PI) / 3 + j(0.12);
		pl.push([Math.cos(a), j(0.1), Math.sin(a), 0.7 + j(0.1)]);
	}
	for (let i = 0; i < 6; i++) {
		const a = (i * Math.PI) / 3 + j(0.16);
		pl.push([Math.cos(a) * 0.8, 0.6 + j(0.08), Math.sin(a) * 0.8, 1.02 + j(0.12)]);
	}
	for (let i = 0; i < 6; i++) {
		const a = (i * Math.PI) / 3 + 0.3 + j(0.16);
		pl.push([Math.cos(a) * 0.72, -0.69 + j(0.08), Math.sin(a) * 0.72, 0.98 + j(0.12)]);
	}
	pl.push([j(0.5), 1, j(0.5), 1.42]);
	pl.push([j(0.4), -1, j(0.4), 1.25]);
	for (const p of pl) {
		const l = Math.hypot(p[0], p[1], p[2]);
		p[0] /= l;
		p[1] /= l;
		p[2] /= l;
	}
	const pts: THREE.Vector3[] = [],
		a = new THREE.Vector3(),
		b = new THREE.Vector3(),
		c = new THREE.Vector3();
	for (let i = 0; i < NP; i++)
		for (let k = i + 1; k < NP; k++)
			for (let m = k + 1; m < NP; m++) {
				const A = pl[i],
					B = pl[k],
					C = pl[m];
				a.fromArray(A);
				b.fromArray(B);
				c.fromArray(C);
				const bc = b.clone().cross(c),
					det = a.dot(bc);
				if (Math.abs(det) < 1e-5) continue;
				const p = bc
					.multiplyScalar(A[3])
					.add(c.clone().cross(a).multiplyScalar(B[3]))
					.add(a.clone().cross(b).multiplyScalar(C[3]))
					.divideScalar(det);
				if (
					pl.every((q) => q[0] * p.x + q[1] * p.y + q[2] * p.z <= q[3] + 1e-5) &&
					!pts.some((q) => q.distanceToSquared(p) < 1e-8)
				)
					pts.push(p);
			}
	return { geo: new ConvexGeometry(pts), planes: pl.map((p) => new THREE.Vector4(...p)) };
}
const SG = '#define SOFT .008\n',
	SS = '#define SOFT .045\n';
const gemMat = (u: GemUniforms) =>
	new THREE.ShaderMaterial({
		uniforms: u,
		vertexShader: `varying vec3 lp,lc,ln;void main(){lp=position;ln=normal;lc=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
		fragmentShader:
			SG +
			`uniform vec4 P[${NP}];uniform vec3 C;uniform float dim,glow;uniform mat4 modelMatrix;varying vec3 lp,lc,ln;${ENV}
  vec3 W(vec3 d){return normalize(mat3(modelMatrix)*d);}
  float fr(float c,float r0){return r0+(1.-r0)*pow(1.-clamp(c,0.,1.),5.);}
  void main(){
    vec3 v=normalize(lp-lc),n=normalize(ln);if(dot(v,n)>0.)n=-n;
    float f=fr(-dot(v,n),.085);
    vec3 col=min(env(W(reflect(v,n))),vec3(3.))*f*1.5,d=refract(v,n,1./1.7),o=lp,ab=1.-pow(C,vec3(.75)),sum=vec3(0.);float e=1.,core=0.;
    vec3 thr=vec3(1.-f);
    for(int b=0;b<4;b++){
      float t=1e3;vec3 m=n;
      for(int i=0;i<${NP};i++){float q=dot(P[i].xyz,d);if(q>1e-4){float s=(P[i].w-dot(P[i].xyz,o))/q;if(s<t&&s>-1e-3){t=s;m=P[i].xyz;}}}
      t=max(t,0.);float k=clamp(-dot(o,d),0.,t);vec3 c=o+d*k;core+=e*exp(-dot(c,c)*22.);
      thr*=exp(-ab*t*1.15);o+=d*t;
      vec3 x=refract(d,-m,1.7);float r=dot(x,x)<.01?1.:fr(dot(d,m),.067);
      if(r<1.)sum+=thr*(1.-r)*(min(env(W(x)),vec3(3.))*1.25+.035);
      thr*=r;e*=.55;d=reflect(d,m);
    }
    sum+=thr*vec3(.25,.4,.7);
    // colored light living inside the stone
    float key=pow(max(dot(W(n),normalize(vec3(-.5,.8,.35))),0.),5.)*.38+pow(max(dot(W(n),normalize(vec3(.9,.1,.2))),0.),8.)*.28;
    col+=sum*mix(vec3(1.),C*1.6,.72)+C*(.16+key+core*(.55+glow))+mix(C,vec3(1.),.6)*pow(core*.62,4.)*.7+C*glow*.5;
    gl_FragColor=vec4(col*dim,1.);
  }`,
	});

/* ---------- glass shell, drawn over what is inside ---------- */
const shellMat = (back: boolean, u: ShellUniforms) =>
	new THREE.ShaderMaterial({
		side: back ? THREE.BackSide : THREE.FrontSide,
		transparent: back,
		depthWrite: !back,
		blending: back ? THREE.AdditiveBlending : THREE.NoBlending,
		uniforms: u,
		vertexShader: `varying vec3 wp,wn;varying vec2 vn;void main(){vec4 w=modelMatrix*vec4(position,1.);wp=w.xyz;wn=normal;vn=(viewMatrix*vec4(normal,0.)).xy;gl_Position=projectionMatrix*viewMatrix*w;}`,
		fragmentShader:
			SS +
			`uniform sampler2D S;uniform vec2 px;uniform float bend,clear;varying vec3 wp,wn;varying vec2 vn;${ENV}
  float ramp(float x){float a=mix(.045,.09,smoothstep(0.,.45,x));a=mix(a,.28,smoothstep(.45,.72,x));a=mix(a,.62,smoothstep(.72,.88,x));return mix(a,.95,smoothstep(.88,1.,x));}
  vec3 pearl(float x){vec3 c=mix(vec3(1.),vec3(.80,.92,1.),smoothstep(0.,.35,x));c=mix(c,vec3(.97,.88,1.),smoothstep(.35,.55,x));c=mix(c,vec3(1.,.97,.88),smoothstep(.55,.72,x));c=mix(c,vec3(.74,1.,.93),smoothstep(.72,.86,x));return mix(c,vec3(.75,.95,1.),smoothstep(.86,1.,x));}
  void main(){
    vec3 v=normalize(wp-cameraPosition),n=normalize(wn);float c=abs(dot(v,n)),x=1.-c;
    ${
			back
				? `vec3 r=min(env(reflect(v,-n)),vec3(2.5));gl_FragColor=vec4((r*pearl(x)*ramp(x)*.40+vec3(.30,.55,1.)*pow(x,4.)*.16)*clear,1.);`
				: `vec3 r=min(env(reflect(v,n)),vec3(3.4))*pearl(x);
    vec2 uv=gl_FragCoord.xy*px,o=-normalize(vn+1e-5)*bend*(.15*length(vn)+pow(x,2.)*1.2);
    vec3 b=vec3(texture2D(S,uv+o*.90).r,texture2D(S,uv+o).g,texture2D(S,uv+o*1.10).b);
    vec3 thru=min(env(refract(v,n,1./1.10)),vec3(1.6));
    float k=ramp(x)*clear;
    vec3 rim=vec3(.50,.74,1.)*(pow(x,3.)*.50+pow(x,9.)*1.1)*(.55+.45*n.y);
    gl_FragColor=vec4(b*mix(vec3(1.),vec3(.88,.95,1.),x)*(1.-k*.8)+thru*(.05+.22*x*x)*clear+(r*k+rim)*clear,1.);`
		}
  }`,
	});

class CrystalPass extends Pass {
	v: CrystalView;
	src: THREE.IUniform<THREE.Texture | null>;
	qm: THREE.ShaderMaterial;
	bm: THREE.ShaderMaterial;
	q: FullScreenQuad;
	bg: FullScreenQuad;
	a: THREE.WebGLRenderTarget;
	constructor(v: CrystalView) {
		super();
		this.v = v;
		this.needsSwap = true;
		this.src = { value: null };
		this.qm = new THREE.ShaderMaterial({
			uniforms: { S: this.src },
			depthTest: false,
			depthWrite: false,
			vertexShader: `varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}`,
			fragmentShader: `uniform sampler2D S;varying vec2 u;void main(){gl_FragColor=texture2D(S,u);}`,
		});
		this.q = new FullScreenQuad(this.qm);
		this.bm = new THREE.ShaderMaterial({
			depthTest: false,
			depthWrite: false,
			vertexShader: `varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}`,
			fragmentShader: `varying vec2 u;void main(){float d=length((u-.5)*vec2(1.25,1.));vec3 c=mix(vec3(.010,.022,.052),vec3(.0012,.002,.006),smoothstep(.05,.75,d));c+=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)*.0009;gl_FragColor=vec4(c,1.);}`,
		});
		this.bg = new FullScreenQuad(this.bm);
		this.a = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
	}
	setSize(w: number, h: number) {
		this.a.setSize(w, h);
		this.v.front.u.px.value.set(1 / w, 1 / h);
	}
	render(r: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget) {
		const v = this.v,
			ac = r.autoClear;
		r.autoClear = false;
		r.setRenderTarget(this.a);
		r.clear();
		this.bg.render(r);
		r.render(v.inside, v.cam);
		v.front.mesh.visible = false;
		v.rear.mesh.visible = true;
		r.clearDepth();
		r.render(v.glass, v.cam);
		r.setRenderTarget(write);
		r.clear();
		this.src.value = this.a.texture;
		this.q.render(r);
		v.front.mesh.visible = true;
		v.rear.mesh.visible = false;
		v.front.u.S.value = this.a.texture;
		r.render(v.glass, v.cam);
		r.autoClear = ac;
	}
	dispose() {
		this.a.dispose();
		this.q.dispose();
		this.qm.dispose();
		this.bg.dispose();
		this.bm.dispose();
	}
}

const shell = (geo: THREE.BufferGeometry, back: boolean): Shell => {
	const u: ShellUniforms = {
		S: { value: null },
		px: { value: new THREE.Vector2(1, 1) },
		bend: { value: 0.03 },
		clear: { value: 1 },
	};
	return { mesh: new THREE.Mesh(geo, shellMat(back, u)), u };
};

export class CrystalView {
	el: HTMLElement;
	opt: Options;
	r: THREE.WebGLRenderer;
	lab: HTMLElement;
	inside: THREE.Scene;
	glass: THREE.Scene;
	cam: THREE.PerspectiveCamera;
	home: THREE.Vector3;
	shellGeo: THREE.BufferGeometry;
	front: Shell;
	rear: Shell;
	shapes: Shape[];
	gems: Gem[];
	notes: GraphNote[];
	edges: Edge[];
	pos: Vec3[];
	v: THREE.Vector3[];
	near: Set<number>[];
	lines: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null;
	LV: number;
	top: number[];
	sel: number;
	found: Set<number> | null;
	tags: Tag[];
	ctl: OrbitControls;
	comp: EffectComposer;
	crystal: CrystalPass;
	bloom: UnrealBloomPass;
	ray: THREE.Raycaster;
	m: THREE.Vector2;
	ro: ResizeObserver;
	win: Window;
	raf: number;
	fly: Flight | null;
	dirty: boolean;
	pick: boolean;
	rest: number;
	last: number;
	scale: number;
	barH: number;
	w: number;
	h: number;
	t: number;
	n: number;
	constructor(el: HTMLElement, opt: Options) {
		this.el = el;
		this.opt = { ...opt };
		const r = (this.r = new THREE.WebGLRenderer({
			antialias: false,
			powerPreference: 'high-performance',
			alpha: false,
		}));
		r.toneMapping = THREE.NeutralToneMapping;
		r.toneMappingExposure = 1.05;
		r.domElement.className = 'crystal-brain-canvas';
		el.appendChild(r.domElement);
		this.lab = el.ownerDocument.createElement('div');
		this.lab.className = 'crystal-brain-labels';
		el.appendChild(this.lab);
		this.inside = new THREE.Scene();
		this.glass = new THREE.Scene();
		this.cam = new THREE.PerspectiveCamera(28, 1, 0.05, 40);
		this.home = new THREE.Vector3(3.55, 1.45, 3.15).multiplyScalar(0.94);
		this.cam.position.copy(this.home);
		const g = new THREE.BufferGeometry(),
			q = new Int16Array(bytes(V)),
			p = new Float32Array(VN * 3);
		for (let i = 0; i < p.length; i++) p[i] = (q[i] / 32767) * 1.6;
		g.setAttribute('position', new THREE.BufferAttribute(p, 3));
		g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(T)), 1));
		g.computeVertexNormals();
		{
			const n = g.attributes.normal.array,
				ix = g.index.array;
			for (let k = 0; k < 2; k++) {
				const a = new Float32Array(n.length);
				for (let i = 0; i < ix.length; i += 3)
					for (let c = 0; c < 3; c++) {
						const x = n[ix[i] * 3 + c] + n[ix[i + 1] * 3 + c] + n[ix[i + 2] * 3 + c];
						a[ix[i] * 3 + c] += x;
						a[ix[i + 1] * 3 + c] += x;
						a[ix[i + 2] * 3 + c] += x;
					}
				for (let i = 0; i < n.length; i += 3) {
					const l = Math.hypot(a[i], a[i + 1], a[i + 2]) || 1;
					n[i] = a[i] / l;
					n[i + 1] = a[i + 1] / l;
					n[i + 2] = a[i + 2] / l;
				}
			}
		}
		this.shellGeo = g;
		this.front = shell(g, false);
		this.rear = shell(g, true);
		this.glass.add(this.front.mesh, this.rear.mesh);
		this.shapes = Array.from({ length: 8 }, (_, i) => gemShape(101 + i * 37));
		this.gems = [];
		this.notes = [];
		this.edges = [];
		const o = (this.ctl = new OrbitControls(this.cam, r.domElement));
		o.enableDamping = true;
		o.dampingFactor = 0.06;
		o.target.set(0, -0.12, 0);
		o.minDistance = 0.5;
		o.maxDistance = 12;
		o.autoRotate = this.opt.spin;
		o.autoRotateSpeed = 0.45;
		o.addEventListener('change', () => (this.dirty = true));
		o.addEventListener('start', () => {
			this.rest = performance.now() + 1e9;
			this.fly = null;
		});
		o.addEventListener('end', () => (this.rest = performance.now() + 6000));
		this.comp = new EffectComposer(
			r,
			new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }),
		);
		this.crystal = new CrystalPass(this);
		this.comp.addPass(this.crystal);
		this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.34, 0.65, 0.92);
		this.comp.addPass(this.bloom);
		this.comp.addPass(new OutputPass());
		this.ray = new THREE.Raycaster();
		this.m = new THREE.Vector2(9, 9);
		this.scale = 1;
		const c = r.domElement;
		let dn: [number, number] | null = null;
		c.addEventListener('pointermove', (e) => {
			const b = c.getBoundingClientRect();
			this.m.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
			if (!e.buttons) this.pick = true;
		});
		c.addEventListener('pointerleave', () => {
			this.m.set(9, 9);
			this.pick = true;
		});
		c.addEventListener('pointerdown', (e) => (dn = [e.clientX, e.clientY]));
		c.addEventListener('pointerup', (e) => {
			if (dn && e.button === 0 && Math.hypot(e.clientX - dn[0], e.clientY - dn[1]) < 5) {
				const b = c.getBoundingClientRect();
				this.m.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
				const h = this.hit();
				if (h >= 0) this.opt.open(this.notes[h].id, e);
			}
			dn = null;
		});
		this.ro = new ResizeObserver(() => this.size());
		this.ro.observe(el);
		this.size();
		this.t = 0;
		this.n = 0;
		this.last = performance.now();
		this.tick();
	}
	tick() {
		this.win = this.el.ownerDocument.defaultView || window;
		this.raf = this.win.requestAnimationFrame((now) => this.loop(now));
	}
	size() {
		const w = this.el.clientWidth,
			h = this.el.clientHeight;
		if (!w || !h) return;
		this.w = w;
		this.h = h;
		const dpr = Math.min(window.devicePixelRatio || 1, 2) * (this.opt.light ? 0.7 : 1) * this.scale;
		this.r.setPixelRatio(dpr);
		this.r.setSize(w, h);
		this.comp.setPixelRatio(dpr);
		this.comp.setSize(w, h);
		this.cam.aspect = w / h;
		this.cam.fov = w / h < 1.25 ? (28 * 1.25) / (w / h) : 28;
		this.cam.updateProjectionMatrix();
		this.dirty = true;
	}
	setOption(k: 'spin' | 'labels' | 'light', v: boolean) {
		this.opt[k] = v;
		if (k === 'spin') this.ctl.autoRotate = v;
		if (k === 'light') {
			this.scale = 1;
			this.size();
		}
		if (k === 'labels') this.mark();
		this.dirty = true;
	}
	setGraph(notes: GraphNote[], edges: Edge[], saved: Saved) {
		this.clear();
		this.notes = notes;
		this.edges = edges;
		const P = layout(notes, edges, saved);
		this.pos = P;
		this.v = P.map(esc);
		this.near = notes.map(() => new Set<number>());
		for (const [a, b] of edges) {
			this.near[a].add(b);
			this.near[b].add(a);
		}
		notes.forEach((n, i) => {
			const r = rand(hash(n.id) ^ 77),
				s = this.shapes[(r() * 8) | 0],
				c = new THREE.Color(n.color),
				hsl = { h: 0, s: 0, l: 0 };
			c.getHSL(hsl);
			c.setHSL(
				hsl.h > 0.09 && hsl.h < 0.16 ? hsl.h + 0.018 : hsl.h,
				hsl.s < 0.2 ? hsl.s : Math.max(hsl.s, 0.88),
				Math.min(Math.max(hsl.l, 0.48), 0.6),
			);
			const u: GemUniforms = {
				P: { value: s.planes },
				C: { value: c },
				dim: { value: 1 },
				glow: { value: 0 },
			};
			const m = new THREE.Mesh(s.geo, gemMat(u));
			m.position.copy(this.v[i]);
			m.scale.setScalar(n.r * 1.02);
			m.rotation.set((r() - 0.5) * 1.3, r() * 6.3, (r() - 0.5) * 1.3);
			this.inside.add(m);
			this.gems.push({ mesh: m, u, c });
		});
		// one mesh holds every thread of light
		const SEG = 14,
			SID = 5,
			vN = edges.length * (SEG + 1) * SID,
			p = new Float32Array(vN * 3),
			col = new Float32Array(vN * 3),
			ix = new Uint32Array(edges.length * SEG * SID * 6);
		let vi = 0,
			ii = 0;
		const a = new THREE.Vector3(),
			t = new THREE.Vector3(),
			u = new THREE.Vector3(),
			w = new THREE.Vector3(),
			mid = new THREE.Vector3();
		edges.forEach(([A, B], e) => {
			const x = this.v[A],
				y = this.v[B],
				r = (Math.min(notes[A].deg, notes[B].deg) > 4 ? 0.0013 : 0.0018) * (edges.length > 900 ? 0.6 : 1);
			mid.copy(x).add(y).multiplyScalar(0.5);
			const off = new THREE.Vector3(-mid.x, 0.1 - mid.y, -mid.z).multiplyScalar(0.22);
			const cv = new THREE.CubicBezierCurve3(
					x,
					x.clone().lerp(y, 0.33).add(off),
					x.clone().lerp(y, 0.67).add(off),
					y,
				),
				b0 = vi / 3;
			for (let s = 0; s <= SEG; s++) {
				cv.getPoint(s / SEG, a);
				cv.getTangent(s / SEG, t);
				u.set(0, 1, 0);
				if (Math.abs(t.y) > 0.9) u.set(1, 0, 0);
				u.cross(t).normalize();
				w.crossVectors(t, u);
				for (let k = 0; k < SID; k++) {
					const q = (k / SID) * 6.2832,
						C = Math.cos(q) * r,
						D = Math.sin(q) * r;
					p[vi++] = a.x + u.x * C + w.x * D;
					p[vi++] = a.y + u.y * C + w.y * D;
					p[vi++] = a.z + u.z * C + w.z * D;
				}
			}
			for (let s = 0; s < SEG; s++)
				for (let k = 0; k < SID; k++) {
					const q = b0 + s * SID + k,
						z = b0 + s * SID + ((k + 1) % SID);
					ix[ii++] = q;
					ix[ii++] = z;
					ix[ii++] = q + SID;
					ix[ii++] = z;
					ix[ii++] = z + SID;
					ix[ii++] = q + SID;
				}
		});
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.BufferAttribute(p, 3));
		g.setAttribute('color', new THREE.BufferAttribute(col, 3));
		g.setIndex(new THREE.BufferAttribute(ix, 1));
		this.lines = new THREE.Mesh(
			g,
			new THREE.MeshBasicMaterial({
				vertexColors: true,
				side: THREE.DoubleSide,
				toneMapped: false,
				blending: THREE.AdditiveBlending,
				transparent: true,
				depthWrite: false,
			}),
		);
		this.lines.frustumCulled = false;
		this.inside.add(this.lines);
		this.LV = (SEG + 1) * SID;
		this.top = notes
			.map((n, i) => i)
			.sort((a, b) => notes[b].deg - notes[a].deg)
			.slice(0, 14);
		this.sel = -1;
		this.found = null;
		this.mark();
	}
	clear() {
		for (const m of this.gems) {
			this.inside.remove(m.mesh);
			m.mesh.material.dispose();
		}
		this.gems = [];
		if (this.lines) {
			this.inside.remove(this.lines);
			this.lines.geometry.dispose();
			this.lines.material.dispose();
			this.lines = null;
		}
		this.lab.replaceChildren();
		this.tags = [];
	}
	hit() {
		if (Math.abs(this.m.x) > 1) return -1;
		this.ray.setFromCamera(this.m, this.cam);
		const h = this.ray.intersectObjects(
			this.gems.map((g) => g.mesh),
			false,
		);
		return h.length ? this.gems.findIndex((g) => g.mesh === h[0].object) : -1;
	}
	mark() {
		const s = this.sel,
			on = s < 0 ? null : new Set([s, ...this.near[s]]),
			L = this.lines;
		if (!L) return;
		this.gems.forEach((m, i) => {
			const f = this.found && this.found.has(i),
				u = m.u;
			u.dim.value = on ? (on.has(i) ? 1.05 : 0.2) : this.found && !f ? 0.2 : 1;
			u.glow.value = i === s || f ? 0.7 : 0;
		});
		const c = L.geometry.attributes.color,
			q = new THREE.Color(),
			w = new THREE.Color(1, 1, 1);
		this.edges.forEach(([a, b], e) => {
			const lo = this.notes[a].deg < this.notes[b].deg ? a : b,
				hot = a === s || b === s;
			q.copy(this.gems[lo].c)
				.lerp(w, hot ? 0.35 : 0.22)
				.multiplyScalar(
					hot
						? 0.95
						: s >= 0 || this.found
							? 0.06
							: 0.27 * Math.min(1, Math.pow(450 / this.edges.length, 1.1)),
				);
			for (let k = 0; k < this.LV; k++) c.setXYZ(e * this.LV + k, q.r, q.g, q.b);
		});
		c.needsUpdate = true;
		const ids =
			s >= 0
				? [s, ...[...this.near[s]].sort((a, b) => this.notes[b].deg - this.notes[a].deg).slice(0, 18)]
				: this.found
					? [...this.found].slice(0, 20)
					: this.opt.labels
						? this.top
						: [];
		this.lab.replaceChildren();
		this.tags = ids.map((i, k) => {
			const d = this.lab.ownerDocument.createElement('div');
			d.className = 'crystal-brain-label' + (i === s ? ' is-main' : '');
			d.textContent = this.notes[i].name;
			d.style.borderColor = this.notes[i].color;
			this.lab.appendChild(d);
			return { i, d, w: 0 };
		});
		this.r.domElement.style.cursor = s >= 0 ? 'pointer' : 'grab';
		this.dirty = true;
	}
	search(q: string) {
		q = q.trim().toLowerCase();
		if (!q) {
			this.found = null;
			this.mark();
			return 0;
		}
		const f = this.notes.map((n, i) => i).filter((i) => this.notes[i].name.toLowerCase().includes(q));
		this.found = new Set(f);
		this.sel = -1;
		this.mark();
		if (f.length === 1) this.goto(f[0]);
		return f.length;
	}
	goto(i: number) {
		const v = this.v[i],
			d = this.cam.position.clone().sub(this.ctl.target).normalize().multiplyScalar(2.1);
		this.fly = {
			p: v.clone().add(d),
			t: v.clone(),
			s: performance.now(),
			p0: this.cam.position.clone(),
			t0: this.ctl.target.clone(),
		};
		this.rest = performance.now() + 9000;
	}
	reset() {
		this.found = null;
		this.mark();
		this.fly = {
			p: this.home.clone(),
			t: new THREE.Vector3(0, -0.12, 0),
			s: performance.now(),
			p0: this.cam.position.clone(),
			t0: this.ctl.target.clone(),
		};
	}
	draw() {
		const z = this.cam.position.distanceTo(this.ctl.target),
			q = Math.min(1, Math.max(0, (z - 0.9) / 1.7)),
			k = (0.42 + 0.58 * q * q * (3 - 2 * q)) * (this.sel >= 0 || this.found ? 0.6 : 1);
		this.front.u.clear.value = this.rear.u.clear.value = k;
		const bar = this.el.querySelector<HTMLElement>('.crystal-brain-bar');
		this.barH = bar ? bar.offsetHeight + 12 : 0;
		this.comp.render();
		const v = new THREE.Vector3(),
			used: Vec3[] = [];
		for (const tag of this.tags || []) {
			const { i, d } = tag;
			v.copy(this.v[i]);
			v.y += this.notes[i].r * 1.7;
			v.project(this.cam);
			const x = (v.x * 0.5 + 0.5) * this.w;
			let y = (0.5 - v.y * 0.5) * this.h;
			const wd = tag.w || (tag.w = d.offsetWidth),
				ok = v.z < 1 && x > 0 && x < this.w && y > this.barH + 20 && y < this.h;
			let n = 0;
			while (n < 5 && used.some((b) => Math.abs(b[0] - x) < (b[2] + wd) / 2 + 4 && Math.abs(b[1] - y) < 21)) {
				y -= 21;
				n++;
			}
			const show = ok && n < 5;
			d.style.display = show ? '' : 'none';
			if (show) {
				used.push([x, y, wd]);
				d.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
			}
		}
	}
	loop(now: number) {
		this.tick();
		const dt = now - this.last;
		this.last = now;
		if (this.el.ownerDocument.hidden || !this.el.isConnected || !this.el.offsetParent || !this.w) return;
		if (this.fly) {
			const f = this.fly,
				k = Math.min(1, (now - f.s) / 900),
				e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
			this.cam.position.lerpVectors(f.p0, f.p, e);
			this.ctl.target.lerpVectors(f.t0, f.t, e);
			if (k >= 1) this.fly = null;
			this.dirty = true;
		}
		this.ctl.autoRotate =
			this.opt.spin &&
			this.sel < 0 &&
			!this.fly &&
			now > (this.rest || 0) &&
			this.el.ownerDocument.hasFocus();
		this.ctl.update(Math.min(dt, 100) / 1000);
		if (this.pick || (this.dirty && Math.abs(this.m.x) <= 1 && this.ctl.autoRotate)) {
			this.pick = false;
			const h = this.hit();
			if (h !== this.sel) {
				this.sel = h;
				this.mark();
			}
		}
		if (!this.dirty) return;
		this.dirty = false;
		this.draw();
		if (dt < 250) {
			this.t += dt;
			if (++this.n === 45) {
				const m = this.t / 45;
				this.t = this.n = 0;
				if (m > 30 && this.scale > 0.5) {
					this.scale *= 0.82;
					this.size();
				}
			}
		}
	}
	destroy() {
		this.win.cancelAnimationFrame(this.raf);
		this.ro.disconnect();
		this.clear();
		this.ctl.dispose();
		this.shapes.forEach((s) => s.geo.dispose());
		this.shellGeo.dispose();
		this.front.mesh.material.dispose();
		this.rear.mesh.material.dispose();
		this.crystal.dispose();
		this.bloom.dispose();
		this.comp.dispose();
		this.r.dispose();
		this.r.forceContextLoss();
		this.r.domElement.remove();
		this.lab.remove();
	}
}
