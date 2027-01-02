// Ray tracing. Every frame, rays leave each pixel's surface and walk through the scene the camera sees.
//  - bounce light: rays scatter in all directions and bring back the colour of whatever they hit
//  - reflections:  one mirror ray from shiny things (coins, shells, wet leaves, the water surface)
// A few noisy rays per frame are blended with earlier frames, then smoothed along surfaces.
import * as THREE from 'three';
import { U, SURF } from './shaders.js';

const H = { type: THREE.HalfFloatType, depthBuffer: false };
const TRACE = `uniform sampler2D tA,tZ; uniform mat4 uVP; uniform vec2 uPx; uniform float uFrame;
  vec3 at(vec2 uv){ uv=(floor(uv/uPx)+.5)*uPx; return world(uv,texture2D(tD,uv).r)-uCam; }
  float ign(vec2 p){ return fract(52.9829*fract(dot(p,vec2(.06711,.00584)))); }
  vec3 normalAt(vec3 p){ vec3 r=at(vUv+vec2(uPx.x,0.))-p,l=p-at(vUv-vec2(uPx.x,0.)),u=at(vUv+vec2(0.,uPx.y))-p,d=p-at(vUv-vec2(0.,uPx.y));
    vec3 n=cross(dot(r,r)<dot(l,l)?r:l,dot(u,u)<dot(d,d)?u:d); float k=length(n); if(k<1e-9) return vec3(0.); n/=k; return dot(n,p)>0.?-n:n; }
  // Walk from o along d. Returns where on screen it lands, and how sure we are (0 = missed).
  vec3 trace(vec3 o,vec3 d,float len,int N,float j){ float t0=0.;
    for(int i=0;i<N;i++){ float f=(float(i)+j+.15)/float(N), t=len*f*f; vec3 q=o+d*t; vec4 c=uVP*vec4(q+uCam,1.); vec2 uv=c.xy/c.w*.5+.5;
      if(c.w<=.1||uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) return vec3(0.);
      float Q=length(q), g=Q-texture2D(tZ,uv).r;
      if(g>.012+Q*.004&&g<.35+(t-t0)*1.3+Q*.015){ float a=t0,b=t;
        for(int k=0;k<5;k++){ float m=(a+b)*.5; q=o+d*m; c=uVP*vec4(q+uCam,1.); uv=c.xy/c.w*.5+.5; if(length(q)>texture2D(tZ,uv).r) b=m; else a=m; }
        vec2 e=smoothstep(vec2(0.),vec2(.08),uv)*smoothstep(vec2(0.),vec2(.08),1.-uv); return vec3(uv,e.x*e.y*(1.-smoothstep(.75,1.,f))+1e-4); }
      t0=t; }
    return vec3(0.); }`;

export class Rays {
  constructor(post, pass, WORLD) {
    this.p = post; const t = () => new THREE.WebGLRenderTarget(4, 4, H);
    // How far away everything is, in a small picture of its own. Rays read this thousands of millions
    // of times a second, and it's far quicker to read than the full-size depth.
    this.z = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.gi = t(); this.giH = [t(), t()]; this.giOut = [t(), t()]; this.rf = t(); this.rfH = [t(), t()];
    const u = this.u = { ...post.view, tZ: { value: this.z.texture }, tA: { value: post.main.texture }, uVP: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() }, uFrame: { value: 0 }, uRays: { value: 4 }, uSteps: { value: 14 }, uMir: { value: 28 }, uTime: U.uTime, uNoise: U.uNoise };
    this.mZ = pass({ ...post.view, uPx: u.uPx }, `varying vec2 vUv; ${WORLD} uniform vec2 uPx; void main(){ vec2 uv=(floor(vUv/uPx)+.5)*uPx; gl_FragColor=vec4(length(world(uv,texture2D(tD,uv).r)-uCam),0.,0.,1.); }`);
    this.mGI = pass(u, `varying vec2 vUv; ${WORLD} ${TRACE} uniform int uRays,uSteps;
      void main(){ vec3 p=at(vUv); float D=length(p); gl_FragColor=vec4(0.,0.,0.,D); if(D<1.2||D>70.) return; vec3 n=normalAt(p); if(dot(n,n)<.5) return;
        vec3 s=vec3(0.), T=normalize(abs(n.y)<.9?cross(n,vec3(0.,1.,0.)):cross(n,vec3(1.,0.,0.))), B=cross(n,T), o=p+n*(.03+D*.004);
        float a=ign(gl_FragCoord.xy+5.588238*uFrame), b=ign(gl_FragCoord.yx*1.37+17.+3.2461*uFrame);
        // each hit's light replaces the open sea's blue that it blocks
        for(int i=0;i<uRays;i++){ float x=fract(a+float(i)*.618034), y=fract((float(i)+b)/float(uRays)), r=sqrt(y); vec3 d=T*cos(x*6.28318)*r+B*sin(x*6.28318)*r+n*sqrt(1.-y);
          vec3 h=trace(o,d,14.+D*.25,uSteps,fract(a*7.3+float(i)*.37)); if(h.z>0.){ vec3 c=textureLod(tA,h.xy,0.).rgb; float l=max(c.r,max(c.g,c.b)); c*=min(1.,.75/max(l,.01)); c=max(mix(vec3(dot(c,vec3(.3,.55,.15))),c,1.35),0.); s+=(c*1.25-vec3(.13,.21,.27))*h.z; } }
        gl_FragColor=vec4(s/float(uRays)*smoothstep(70.,45.,D),D); }`);
    this.mRF = pass(u, `varying vec2 vUv; ${WORLD} ${TRACE} uniform int uMir; uniform float uTime; uniform sampler2D uNoise;
      float hg(vec2 p){ return texture2D(uNoise,p*.011+uTime*.006).r*1.5+texture2D(uNoise,p.yx*.034-uTime*.011).r*.5; }
      void main(){ gl_FragColor=vec4(0.); float k=clamp(1.-texture2D(tA,(floor(vUv/uPx)+.5)*uPx).a,0.,1.); if(k<.02) return; // not shiny
        vec3 p=at(vUv); float D=length(p); if(D<1.2||D>150.) return; vec3 n, w=p+uCam, v=p/D; bool top=abs(w.y-${SURF.toFixed(2)})<.35;
        if(top){ float h=hg(w.xz),e=.5; n=normalize(vec3((hg(w.xz+vec2(e,0.))-h)/e*.55,-1.,(hg(w.xz+vec2(0.,e))-h)/e*.55)); } else n=normalAt(p); if(dot(n,n)<.5) return;
        float j=ign(gl_FragCoord.xy+5.588238*uFrame), j2=ign(gl_FragCoord.yx+2.77*uFrame); vec3 d=reflect(v,n);
        if(!top) d=normalize(d+(vec3(j,j2,fract(j+j2*3.1))-.5)*.10); if(dot(d,n)<.01) return; // a touch of roughness
        vec3 h=trace(p+n*(.03+D*.004),d,top?95.:26.+D*.5,uMir,j); if(h.z<=0.) return;
        float f=k*h.z*exp(-D*.012); gl_FragColor=vec4(min(textureLod(tA,h.xy,0.).rgb,vec3(4.))*f,f); }`);
    // Blend with what the same spot looked like in earlier frames
    this.uA = { ...post.view, tC: { value: null }, tH: { value: null }, uPV: { value: new THREE.Matrix4() }, uPC: { value: new THREE.Vector3() }, uT: { value: new THREE.Vector2() }, uNew: { value: 1 }, uDist: { value: 1 } };
    this.mAcc = pass(this.uA, `varying vec2 vUv; ${WORLD} uniform sampler2D tC,tH; uniform mat4 uPV; uniform vec3 uPC; uniform vec2 uT; uniform float uNew,uDist;
      void main(){ vec4 c=texture2D(tC,vUv), m=vec4(0.), q=vec4(0.); for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++){ vec4 t=texture2D(tC,vUv+vec2(x,y)*uT); m+=t; q+=t*t; } m/=9.; q=sqrt(max(q/9.-m*m,0.))*1.6+.02;
        vec3 w=world(vUv,texture2D(tD,vUv).r); vec4 o=uPV*vec4(w,1.); vec2 uv=o.xy/o.w*.5+.5; float k=uNew;
        if(o.w<=0.||uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) k=1.; vec4 h=texture2D(tH,uv); float D=length(w-uPC);
        if(uDist>.5&&abs(h.a-D)>.25+D*.06) k=1.; vec4 r=mix(clamp(h,m-q,m+q),mix(c,m,k>.9?1.:.35),k); if(uDist>.5) r.a=c.a; if(!(dot(r,r)<1e7)) r=vec4(0.); gl_FragColor=r; }`);
    this.uB = { tA: { value: null }, uD: { value: new THREE.Vector2() } };
    this.mBlur = pass(this.uB, `varying vec2 vUv; uniform sampler2D tA; uniform vec2 uD; void main(){ vec4 c=texture2D(tA,vUv); vec3 s=c.rgb; float w=1.;
      for(int i=-4;i<=4;i++){ if(i==0) continue; vec4 t=texture2D(tA,vUv+uD*float(i)); float k=exp(-float(i*i)*.09-abs(t.a-c.a)/(.06+c.a*.014)); s+=t.rgb*k; w+=k; } gl_FragColor=vec4(s/w,c.a); }`);
    // Reflections: average nearby rays that agree, and drop lone sparks
    this.mSoft = pass({ tA: { value: null }, uD: { value: new THREE.Vector2() } }, `varying vec2 vUv; uniform sampler2D tA; uniform vec2 uD; void main(){ vec4 c=texture2D(tA,vUv), s=vec4(0.), hi=vec4(0.); float w=0.;
      for(int x=-2;x<=2;x++) for(int y=-2;y<=2;y++){ vec2 o=vec2(x,y); vec4 t=texture2D(tA,vUv+o*uD); float k=exp(-dot(o,o)*.3); s+=t*k; w+=k; if(x!=0||y!=0) hi=max(hi,t*step(dot(o,o),2.5)); } s/=w; gl_FragColor=mix(min(c,hi),s,.7); }`); this.rfOut = t();
    this.pv = new THREE.Matrix4(); this.pc = new THREE.Vector3(); this.fresh = true;
  }
  size(w, h, level) {
    // Ultra and Max draw extra pixels that are averaged away, so trace for the pixels you see: reflections
    // one ray per screen pixel, the softer bounce light a bit coarser
    const g = [2.5, 2.25, 3][level], r = [2.5, 1.5, 2][level], f = (t, k) => t.setSize(Math.max(2, w / k | 0), Math.max(2, h / k | 0));
    f(this.z, [2, 1.5, 2][level]); for (const t of [this.gi, ...this.giH, ...this.giOut]) f(t, g); for (const t of [this.rf, this.rfOut, ...this.rfH]) f(t, r);
    this.u.uPx.value.set(1 / w, 1 / h); this.u.uRays.value = [2, 3, 4][level]; this.u.uSteps.value = [10, 14, 16][level]; this.u.uMir.value = [18, 32, 40][level]; this.fresh = true;
  }
  render(vp) {
    const p = this.p, u = this.u, a = this.uA, b = this.uB; u.uVP.value.copy(vp); u.uFrame.value = (u.uFrame.value + 1) % 64;
    if (this.pc.distanceTo(p.view.uCam.value) > 8) this.fresh = true; // jumped somewhere else
    a.uPV.value.copy(this.pv); a.uPC.value.copy(this.pc);
    const acc = (cur, H, k, dist) => { a.tC.value = cur.texture; a.tH.value = H[0].texture; a.uT.value.set(1 / cur.width, 1 / cur.height); a.uNew.value = this.fresh ? 1 : k; a.uDist.value = dist; p.go(this.mAcc, H[1]); H.reverse(); };
    p.go(this.mZ, this.z); p.go(this.mGI, this.gi); acc(this.gi, this.giH, .09, 1); p.go(this.mRF, this.rf); acc(this.rf, this.rfH, .22, 0);
    const [x, y] = this.giOut; let src = this.giH[0]; for (const s of [1, 2.3]) { b.tA.value = src.texture; b.uD.value.set(s / x.width, 0); p.go(this.mBlur, x); b.tA.value = x.texture; b.uD.value.set(0, s / x.height); p.go(this.mBlur, y); src = y; }
    const q = this.mSoft.uniforms; q.tA.value = this.rfH[0].texture; q.uD.value.set(1 / this.rf.width, 1 / this.rf.height); p.go(this.mSoft, this.rfOut);
    this.pv.copy(vp); this.pc.copy(p.view.uCam.value); this.fresh = false; return { gi: y.texture, rf: this.rfOut.texture };
  }
}
