// All the "look" lives here: water colour, sunlight, caustics, light shafts, motion blur.
import * as THREE from 'three';
import { Rays } from './rays.js';

export const SURF = 40; // height of the water surface
// Phones get their own lighter build: simpler shapes, cheaper shading, soft blob shadows and
// fewer full-screen effects. Everything marked PHONE is off on computers.
export const PHONE = matchMedia('(pointer: coarse)').matches;

// Uniforms shared by every material
export const U = {
  uTaps: { value: 6 }, // shadow samples per pixel
  uTime: { value: 0 },
  uSun: { value: new THREE.Vector3(0.36, 0.78, -0.52).normalize() },
  uCaus: { value: null },
  uLodB: { value: 0 }, // bigger ripple pictures on higher graphics levels need a softer read
  uPlayer: { value: new THREE.Vector3() }, uEye: { value: new THREE.Vector3() }, // the fish, and the camera watching it
  uWake: { value: null }, uWakeY: { value: null }, uWakeO: { value: new THREE.Vector3(0, 0, 90) }, // plants pushed by swimmers (see Post.wake)
  uNoise: { value: null }, uSlope: { value: null },                       // tiling detail texture, made once
  uSh: { value: null }, uShM: { value: new THREE.Matrix4() }, uShOn: { value: PHONE ? 0 : 1 }, uCast: { value: 0 }, uLook: { value: 1 }, // uLook: 1 = full sunlight model, 0 = the flatter light the sketch look is drawn from
  // sun shadows
  uFog: { value: PHONE ? .0181 : .0145 }, // phones see a little less far
  uBlob: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, // phones: swimmers that darken the sand (x, y, z, size)
};

export const WATER = /* glsl */`${PHONE ? '\n#define PHONE' : ''}
uniform float uFog;
uniform float uTime; uniform vec3 uSun; uniform sampler2D uCaus; uniform vec3 uPlayer, uEye;
#define SURF ${SURF.toFixed(1)}
vec3 water(vec3 d){
  vec3 hor=vec3(.010,.215,.56), up=vec3(.05,.55,.82), dn=vec3(.018,.085,.34);
  vec3 c = d.y>0. ? mix(hor,up,pow(d.y,.75)) : mix(hor,dn,pow(-d.y,.6));
  float s=max(dot(d,uSun),0.);
  return c + vec3(.75,.95,.75)*(pow(s,6.)*.22+pow(s,40.)*.5);
}
float fogAmt(float dist){ return 1.-exp(-pow(dist*uFog,1.7)); }
float caustic(vec3 p){
  vec2 q=p.xz+uSun.xz/uSun.y*(SURF-p.y);
  return texture2D(uCaus,q*.045).r;
}`;

// Sun shadows and fine surface detail
const DETAIL = /* glsl */`
uniform sampler2D uSh, uNoise, uSlope; uniform mat4 uShM; uniform float uShOn;
float lit1(vec3 w,vec2 o){ vec3 s=(uShM*vec4(w,1.)).xyz*.5+.5; vec2 e=abs(s.xy-.5); if(max(e.x,e.y)>.495||s.z>1.) return 1.;
  float l=step(s.z-.0009,texture2D(uSh,s.xy+o).r); return mix(l,1.,smoothstep(.4,.495,max(e.x,e.y))); }
uniform int uTaps;
#ifdef PHONE
uniform vec4 uBlob[8];
// no shadow map: drifting pools of shade from the canopy, and a soft round shadow under each swimmer
float lit(vec3 w){ vec2 q=w.xz+uSun.xz/uSun.y*(SURF-w.y); float s=.06+.94*smoothstep(.43,.62,texture2D(uNoise,q*.012+uTime*.0006).r);
  #ifdef SAND
    for(int i=0;i<8;i++){ vec4 b=uBlob[i]; if(b.w<=0.) continue; vec3 d=b.xyz-w; float a=dot(d,uSun), r=b.w*(1.+a*.05); s*=1.-.75*smoothstep(r,r*.25,length(d-uSun*a))*step(0.,a)*exp(-a*.05); }
  #endif
  return s; }
#else
float lit(vec3 w){ if(uShOn<.5) return 1.; float a=6.2832*fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))), r=0.;
  for(int i=0;i<uTaps;i++){ float k=uTaps>8?float((i*7)%uTaps):float(i), f=(k+.5)/float(uTaps), b=a+k*2.4; r+=lit1(w,vec2(cos(b),sin(b))*sqrt(f)*.0011);
    if(i==13&&uTaps>14&&(r<.01||r>13.99)) return r/14.; } // all in sun or all in shade: only shadow edges need the rest
  return r/float(uTaps); }
#endif
vec4 tri(vec3 p,vec3 n){ vec3 b=pow(abs(n),vec3(4.)); b/=b.x+b.y+b.z; return texture2D(uNoise,p.zy)*b.x+texture2D(uNoise,p.xz)*b.y+texture2D(uNoise,p.xy)*b.z; }
// slope of the detail texture as a 3D direction; k mixes smooth lumps with pits
vec3 slope(vec3 p,vec3 n,vec2 k){ vec3 b=pow(abs(n),vec3(4.)); b/=b.x+b.y+b.z;
  vec4 x=texture2D(uSlope,p.zy),y=texture2D(uSlope,p.xz),z=texture2D(uSlope,p.xy); vec2 X=x.rg*k.x+x.ba*k.y,Y=y.rg*k.x+y.ba*k.y,Z=z.rg*k.x+z.ba*k.y;
  return vec3(0.,X.y,X.x)*b.x+vec3(Y.x,0.,Y.y)*b.y+vec3(Z,0.)*b.z; }
vec3 bump(vec3 n,vec3 g){ return normalize(n-(g-dot(g,n)*n)); }`;

const VERT = /* glsl */`
${WATER}
varying vec3 vW, vN, vC; varying vec3 vL;
uniform float uWag, uH;
#ifdef WAG
varying float vBag; attribute float aPart; uniform mat3 uFinL, uFinR; uniform float uWink, uThumb, uHold; uniform vec3 uBend; // gestures, see pose.js
#endif
uniform sampler2D uWake, uWakeY; uniform vec3 uWakeO;
// How far a bit of plant at p is being pushed right now: xy = offset, zw = how fast it's moving
vec4 pushed(vec3 p){
  vec2 q=(p.xz-uWakeO.xy)/uWakeO.z+.5, e=abs(q-.5); float m=smoothstep(.5,.42,max(e.x,e.y)); if(m<=0.) return vec4(0.);
  return textureLod(uWake,q,0.)*m*smoothstep(11.,2.5,abs(p.y-textureLod(uWakeY,q,0.).r));
}
void main(){
  vec3 p=position, n=normal; vec3 c=vec3(1.);
  #ifdef USE_COLOR
    c=color;
  #endif
  #ifdef USE_INSTANCING_COLOR
    c*=instanceColor;
  #endif
  vL=position;
  mat4 m=modelMatrix;
  #ifdef USE_INSTANCING
    m=modelMatrix*instanceMatrix;
  #endif
  #ifdef WAG
    float ph=m[3].x*.7+m[3].z*.4;
    float k=smoothstep(-.7,1.6,p.z);
    p.y+=sin(uTime*uWag*.55+ph)*max(abs(p.x)-.5,0.)*.45*(1.-uHold); // paddling side fins
    vBag=step(5.5,aPart);
    if(aPart>.5&&aPart<5.5){
      if(aPart<1.5){ vec3 o=vec3(-.47,-.2,-.05); p=o+uFinL*(p-o); n=uFinL*n; }
      else if(aPart<2.5){ vec3 o=vec3(.47,-.2,-.05); vec3 q=p-o; p=o+uFinR*q+uBend*dot(q,q); n=uFinR*n; }
      else if(aPart<3.5){ vec3 o=vec3(.36,.2,-.72); p=o+(p-o)*mix(1.,.72,uWink); } // the winking eye tucks in …
      else if(aPart<4.5){ vec3 o=vec3(.36,.2,-.72); p=o+(p-o)*vec3(step(.01,uWink),uWink,step(.01,uWink)); } // … behind its lid
      else { vec3 o=vec3(1.,-.1,-.66); p=o+(p-o)*uThumb; }
    }
    p.x+=sin(uTime*uWag-p.z*2.2+ph)*.38*k*k;
  #endif
  #ifdef JELLY
    float pu=sin(uTime*2.4+p.y*1.6+m[3].x);
    p.xz*=1.+.12*pu;
    p.x+=sin(uTime*1.7+p.y*1.3)*.16*max(-p.y,0.);
    p.z+=cos(uTime*1.3+p.y*1.1)*.16*max(-p.y,0.);
  #endif
  #ifdef ANEM
    float ay=p.y*p.y*.07; // every tentacle drifts a little differently
    p.x+=ay*(sin(uTime*1.1+p.x*1.3+p.z*.7+m[3].x)+.5*sin(uTime*2.3+p.z*3.)); p.z+=ay*(cos(uTime*.9+p.z*1.4-p.x*.6+m[3].z)+.5*sin(uTime*1.9+p.x*3.));
  #endif
  vec4 w=m*vec4(p,1.);
  #ifdef ANEM
    { vec4 pu=pushed(w.xyz); vec2 of=(pu.xy-pu.zw*.05)*.45*smoothstep(.3,2.4,p.y); w.xz+=of; w.y-=min(dot(of,of)*.15,p.y*.3); }
  #endif
  vec3 wn=mat3(m)*n; wn=dot(wn,wn)>1e-12?normalize(wn):vec3(0.,1.,0.); // pinched points have no direction of their own
  #ifdef GRASS
    // One strap-like leaf: grows up, arches over, twists, drifts in the swell
    // and parts around the player. Instance scale is (half width, length, droop).
    float t=position.y, hgt=length(m[1].xyz), wid=length(m[0].xyz), bend=length(m[2].xyz);
    vec3 b=m[3].xyz, ax=m[0].xyz/wid, az=m[2].xyz/bend;
    float r1=fract(sin(dot(b.xz,vec2(12.99,78.23)))*43758.5), tw=(r1-.5)*2.6*t;
    float wv=sin(uTime*.9+b.x*.11+b.z*.15-t*1.6)+.45*sin(uTime*1.9+b.x*.4+r1*6.-t*4.);
    float droop=bend*(1.+.12*wv), ht=hgt*t;
    vec3 side=ax*cos(tw)+az*sin(tw);
    w.xyz=b+vec3(0.,ht*(1.-.3*droop*t),0.)+az*(hgt*.85*droop*t*t)+ax*(hgt*.07*wv*t*t+hgt*.085*sin(t*4.2+r1*6.)*t);
    vec3 tang=normalize(vec3(0.,1.-.6*droop*t,0.)+az*1.7*droop*t+ax*.14*wv*t);
    // pushed aside by swimmers: rooted at the base, tip trailing a little behind
    vec4 pu=pushed(w.xyz); float give=smoothstep(0.,min(hgt*.8,5.5),ht);
    vec2 off=(pu.xy-pu.zw*.07*t)*give; w.xz+=off; w.y-=min(dot(off,off)*.5/max(ht,2.5),ht*.45);
    tang=normalize(tang+vec3(off.x,-length(off)*.3,off.y)/max(ht,3.));
    // and never between the camera and the fish
    vec3 ce=uEye-uPlayer, cp=uPlayer+ce*clamp(dot(w.xyz-uPlayer,ce)/max(dot(ce,ce),.01),0.,1.);
    vec2 away=w.xz-cp.xz; float dd=length(vec3(away,(w.y-cp.y)*.8)); w.xz+=normalize(away+.001)*max(smoothstep(2.8,0.,dd)*1.7,1.25+wid*.9-dd)*smoothstep(0.,2.,ht); // solid: a leaf never enters the fish
    #ifdef PHONE
      { // plants in the way get thinner until they're gone. Cutting holes instead is slow on phone chips.
        vec3 tf=uPlayer-uEye, tp=w.xyz-uEye; float L=length(tf), D=length(tp);
        if(L>1.) wid*=1.-smoothstep(.15,.7,max(smoothstep(4.6,2.4,D), smoothstep(.92,.97,dot(tp,tf)/(L*D+1e-4))*smoothstep(L-.6,L-1.6,D))); }
    #endif
    w.xyz+=side*position.x*wid; w.y-=step(t,.001)*min(1.6,hgt*.3); // roots go well into the sand
    // thick and slightly cupped, like a real strap of seagrass
    vec3 face=cross(side,tang); w.xyz-=face*position.x*position.x*wid*.35; wn=normalize(face+side*position.x*.95);
    c*=mix(.34,1.15,smoothstep(0.,14.,ht)*.7+t*.3);
  #endif
  #ifdef SWAY
    float st=position.y/uH; vec2 sw=vec2(.8,.45)*(sin(uTime*.8+m[3].x*.12+m[3].z*.16+st*2.)+.4*sin(uTime*1.7+m[3].z+position.x))*st*st*uH*.05;
    vec4 pu=pushed(w.xyz); vec2 of=(pu.xy-pu.zw*.06)*.7*smoothstep(0.,min(uH*.8,5.),position.y); sw+=of; w.y-=min(dot(of,of)*.12,position.y*.35); w.xz+=sw;
    c*=mix(.45,1.1,smoothstep(0.,10.,position.y+uH*.1));
  #endif
  vW=w.xyz; vN=wn; vC=c;
  gl_Position=projectionMatrix*viewMatrix*w;
}`;

const FRAG = /* glsl */`
${WATER}
varying vec3 vW, vN, vC; varying vec3 vL;
${DETAIL}
#ifdef WAG
varying float vBag; // schoolbags are cloth: no scales or fin rays
#endif
uniform float uBump, uSoft, uSpec, uGlow, uRim, uAlpha, uTrans, uCast, uInk, uLook;
// how a shiny surface throws the sun back: small rough -> tight glint, large -> broad sheen
float glint(float nh,float nv,float nl,float rough){ float a=rough*rough,a2=a*a,d=nh*nh*(a2-1.)+1.; return a2/(3.1416*d*d)/(4.*mix(nl*nv*2.,nl+nv,.5)+.05); }
void main(){
  #if defined(GRASS) && !defined(PHONE) // nibbled edges
    if(abs(vL.x)>.62+.9*texture2D(uNoise,vec2(vL.x*.05+vC.g,vL.y*1.7+vC.r*3.)).r*smoothstep(1.25,.3,vL.y)) discard;
  #endif
  if(uCast>.5&&uCast<1.5){ gl_FragColor=vec4(1.); return; } // shadow pass only needs the outline
  #if defined(SWAY) || defined(GRASS) && !defined(PHONE)
  { // third person: plants in the lens, or between the camera and the fish, melt away
    vec3 tf=uPlayer-uEye, tp=vW-uEye; float L=length(tf), D=length(tp);
    if(L>1.){ float k=max(smoothstep(4.2,2.2,D), smoothstep(.935,.975,dot(tp,tf)/(L*D+1e-4))*smoothstep(L-.6,L-1.6,D));
      if(k>mix(.5,.06+.9*fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))),uLook)) discard; }
  }
  #endif
  if(uCast>1.5){ gl_FragColor=vec4(1.); return; } // depth-only pass, see Post.render
  vec3 n=normalize(vN); if(!gl_FrontFacing) n=-n;
  vec3 v=vW-cameraPosition; float dist=length(v); v/=dist;
  vec3 alb=vC;
  float caMul=1.;
  #ifdef SAND
    vec4 s1=texture2D(uNoise,vW.xz*.021), s2=texture2D(uNoise,vW.xz*.16), s3=texture2D(uNoise,vW.zx*.9);
    float w1=vW.x*1.1+vW.z*3.4+s1.r*15.;
    float rp=pow(.5+.5*sin(w1),1.6)*smoothstep(.25,.55,texture2D(uNoise,vW.zx*.009).r);
    vec2 g2=texture2D(uSlope,vW.xz*.16).rg*.045+texture2D(uSlope,vW.xz*.9).ba*.012;
    n=bump(n,(vec3(g2.x,0.,g2.y)+vec3(1.1,0.,3.4)*cos(w1)*.085*smoothstep(.25,.55,s1.g+.25))*exp(-dist*.025));
    alb*=.62+.5*s1.r+.16*s2.r; alb*=.78+.36*s3.b; alb*=.76+.3*rp;
    alb=mix(alb,alb*vec3(.42,.38,.36),smoothstep(.66,.78,s3.b*.5+s2.b*.5)*exp(-dist*.05)); // grit and broken shell
    caMul=1.1;
  #endif
  #ifdef SHELL
    if(!gl_FrontFacing){ // pearly inside
      float ir=dot(n,-v)*3.+vW.z*.09+vW.y*.12;
      alb=mix(vec3(1.,.5,.58),.72+.28*cos(ir*2.+vec3(0.,1.9,3.9)),.5)*(.5+.5*alb);
      alb+=.12; caMul=.5;
    }
  #endif
  #ifndef SAND
    #if defined(WAG) || defined(JELLY)
      vec3 tp=vL;
    #else
      vec3 tp=vW;
    #endif
    #ifdef GRASS
      float vein=(.5+.5*sin(vL.x*19.))*exp(-dist*.07); vec4 g1=texture2D(uNoise,vec2(vL.x*.09+vW.x*.05,vW.y*.1+vW.z*.05)); float ty=vL.y;
      alb*=.84+.09*vein+.32*g1.r; alb*=1.-.22*smoothstep(.13,.0,abs(vL.x))*exp(-dist*.06); alb*=mix(1.12,.82,smoothstep(.45,1.,abs(vL.x))); // plump middle, darker rim
      alb*=mix(vec3(.62,.56,.42),vec3(1.),smoothstep(.0,.09,ty)); // brownish sheath at the root
      alb=mix(alb,vec3(.20,.20,.07),smoothstep(.60,.85,g1.r+ty*.16)*.45);            // aged tips and algae
      alb=mix(alb,vec3(.55,.56,.42),smoothstep(.6,.8,g1.b)*.12*smoothstep(.25,.9,ty));
    #else
    #ifdef PHONE // two reads instead of twelve
      vec2 pu=tp.xz+tp.y*vec2(.8,.55); vec4 d1=texture2D(uNoise,pu*.42), d2=d1.brga; vec2 ps=texture2D(uSlope,pu*.42).rg;
      alb*=mix(1.,(.62+.5*d1.r)*(1.10-.30*d1.g),min(uBump*1.6,1.)); n=bump(n,vec3(ps.x,(ps.x+ps.y)*.4,ps.y)*.12*uBump*exp(-dist*.03));
    #else
      vec4 d1=tri(tp*.55,n), d2=tri(tp*.13,n);
      alb*=mix(1.,(.62+.5*d2.r)*(.72+.5*d1.r)*(1.08-.35*d1.g),min(uBump*1.6,1.));
      n=bump(n,(slope(tp*.55,n,vec2(.10,-.055))+slope(tp*.13,n,vec2(.06,0.)))*uBump*exp(-dist*.03));
    #endif
    #endif
    #ifdef WAG
      if(vBag<.5){ // overlapping scales on the body, fading out toward the face
      vec2 q=vL.zy*vec2(11.,13.); q.x+=step(1.,mod(q.y,2.))*.5; vec2 f=fract(q)-vec2(.35,.5);
      float sc=smoothstep(.62,.38,length(f)), body=step(length(vL/vec3(.68,.92,1.22)),1.03)*smoothstep(-.42,-.1,vL.z)*exp(-dist*.06);
      alb*=mix(1.,.72+.36*sc,body);
      alb+=body*sc*.10*pow(1.-abs(dot(n,-v)),1.5)*(.5+.5*cos(6.3*(dot(n,-v)+vec3(0.,.33,.67))));
      alb*=mix(.82+.18*sin(atan(vL.y,vL.z-.6)*46.),1.,step(length(vL/vec3(.68,.92,1.22)),1.08)); } // fin rays
    #endif
  #endif
  alb=max(alb,0.);
  float up=n.y*.5+.5;
  float ndl=dot(n,uSun);
  float dif=smoothstep(-.35,.9,ndl);
  #ifdef GRASS
    // leaves are thin: lit from behind they glow yellow-green
    dif=ndl>0.?ndl*.85:-ndl*.8; if(ndl<0.) alb*=vec3(.98,1.28,.50);
  #endif
  float sh=lit(vW+vN*.12), deep=SURF-vW.y;
  float ca=caustic(vW)*caMul*sh;
  vec3 amb=mix(vec3(.07,.14,.22),vec3(.25,.41,.50),up);
  // water swallows red first, so things turn bluer with depth
  vec3 sun=vec3(2.05,1.80,1.38)*exp(-deep*vec3(.0125,.0035,.002));
  vec3 col=alb*(amb+sun*(dif*.8*(.04+.96*sh)+ca*(.2+.8*up)*1.3));
  if(uLook>.5){
    // DIFFUSE. Ripples overhead focus sunlight into bright threads and split it very
    // slightly into colours; blue light fills from above, warm light bounces off the sand.
    #ifdef PHONE
    vec3 thr=vec3(ca/max(caMul*sh,.001));
    #else
    vec3 thr=vec3(caustic(vW+vec3(.16,0.,.07)),ca/max(caMul*sh,.001)*step(.001,sh),caustic(vW-vec3(.16,0.,.07)));
    #endif
    vec3 foc=pow(thr,vec3(1.35))*1.9*caMul*sh; // crisper threads, darker gaps
    vec3 bounce=vec3(.24,.17,.095)*(1.-up)*(.35+.65*sh)*exp(-max(deep-8.,0.)*.004);
    float lam=mix(dif,max(ndl,0.),.35), sheen=1.;
    #if defined(GRASS) || defined(SWAY)
      lam=dif*1.12; sheen=.16; // leaves keep the glow of light passing through them
    #endif
    col=alb*(amb*vec3(.92,1.,1.08)+bounce+sun*(lam*.80*(.04+.96*sh)*(.66+.95*foc)+foc*(.12+.88*up)*1.15));
    // SPECULAR. Sun glints that flicker with the same ripples, plus a wet sheen of sky.
    float gloss=clamp(uSpec,0.,1.), rough=mix(.62,.24,gloss), str=.25+gloss*.9;
    #ifdef GRASS
      rough=.27; str=.55;
    #endif
    #ifdef SAND
      rough=.55; str=.22;
    #endif
    #if defined(SWAY) || defined(ANEM)
      rough=.33; str=.5;
    #endif
    vec3 hv=normalize(uSun-v); float nv=max(dot(n,-v),.02), nl=max(ndl,0.), F=.045+.955*pow(1.-max(dot(hv,-v),0.),5.);
    float g=min(glint(max(dot(n,hv),0.),nv,nl,rough)*nl*F,6.);
    col+=sun*vec3(1.,.96,.84)*g*str*sh*(.5+3.2*foc.g);
    vec3 rv=reflect(v,n); float win=smoothstep(.45,.9,rv.y), Fs=(.03+.42*pow(1.-nv,5.))*str*sheen;
    col+=mix(water(rv),vec3(.62,1.02,1.12),win)*Fs*(.35+.65*sh)*(.7+.3*up);
    #if defined(SAND) && !defined(PHONE)
      // stray grains that catch the sun as you swim past
      vec2 gc=floor(vW.xz*11.), gf=fract(vW.xz*11.)-.5; float gh=fract(sin(dot(gc,vec2(12.99,78.23)))*43758.5);
      col+=vec3(1.,.95,.8)*step(.955,gh)*smoothstep(.34,.0,length(gf))*pow(.5+.5*sin(gh*900.+dot(v,vec3(23.,11.,19.))*3.+uTime*.6),10.)*sh*(.5+2.5*foc.g)*exp(-dist*.10)*2.2;
    #endif
  }
  // light glowing through thin things such as grass and fins
  col+=alb*uTrans*(.25+.75*sh)*pow(max(dot(v,uSun),0.),3.)*vec3(1.1,1.2,.5);
  // soft living tissue: light soaks in, bleeds past the shadow edge and glows at the rim
  float wrap=smoothstep(-.9,.7,ndl)-dif*.6, vel=pow(1.-max(dot(n,-v),0.),2.);
  col+=uSoft*sqrt(alb)*alb*(max(wrap,0.)*vec3(1.1,.72,.66)*(.45+.55*sh)+vel*vec3(.75,.7,.85));
  float fr=pow(1.-max(dot(n,-v),0.),3.);
  col+=fr*uRim*vec3(.35,.8,.95);
  vec3 h=normalize(uSun-v);
  col+=uSpec*sh*pow(max(dot(n,h),0.),48.)*vec3(1.,.97,.85)*(1.-.6*uLook);
  #ifdef GOLD
    vec3 rf=reflect(v,n); float rl=dot(water(rf),vec3(.2,.5,.3)); col=alb*(.35+rl*.9+1.1*smoothstep(.0,.9,rf.y))*vec3(1.25,.95,.7)+uSpec*sh*pow(max(dot(n,h),0.),48.);
  #endif
  col+=alb*uGlow;
  col*=exp(-dist*vec3(.017,.003,.001));
  col=mix(col,water(v),fogAmt(dist)); if(!(col.r+col.g+col.b<1e3)) col=water(v); col=clamp(col,0.,9.);
  gl_FragColor=vec4(col,clamp(uAlpha+fr*.5*(1.-uAlpha),0.,1.)*(1.-.5*uInk)); // solid things marked "ink" keep their colour in the sketch look
  if(uLook>.5&&uAlpha>.99){ // normal look: alpha says how much of a mirror this is, for the traced reflections
    float fz=pow(1.-max(dot(n,-v),0.),4.), m=clamp(uSpec,0.,1.)*(.05+.55*fz);
    #ifdef GRASS
      m=.10*fz; // leaves are waxy, not mirrors
    #endif
    #ifdef SAND
      m=.20*fz;
    #endif
    #ifdef SHELL
      m=gl_FrontFacing?.10+.4*fz:.10+.40*fz; // mother-of-pearl inside
    #endif
    #ifdef GOLD
      m=.55+.3*fz;
    #endif
    gl_FragColor.a=1.-m;
  }
}`;

export function mat(o = {}) {
  const d = {};
  for (const k of ['GRASS', 'SAND', 'SHELL', 'WAG', 'JELLY', 'GOLD', 'SWAY', 'ANEM']) if (o[k]) d[k] = 1;
  return new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, defines: d, vertexColors: true,
    side: o.double ? THREE.DoubleSide : THREE.FrontSide,
    transparent: (o.alpha ?? 1) < 1, depthWrite: !o.glass,
    uniforms: {
      ...U, uSpec: { value: o.spec ?? 0 }, uGlow: { value: o.glow ?? 0 }, uRim: { value: o.rim ?? .25 },
      uAlpha: { value: o.alpha ?? 1 }, uTrans: { value: o.trans ?? 0 }, uWag: { value: o.wag ?? 8 }, uBump: { value: o.bump ?? 0 }, uH: { value: o.h ?? 1 }, uSoft: { value: o.soft ?? 0 }, uInk: { value: o.ink ?? 0 },
      ...(o.WAG && { uFinL: { value: new THREE.Matrix3() }, uFinR: { value: new THREE.Matrix3() }, uWink: { value: 0 }, uThumb: { value: 0 }, uHold: { value: 0 }, uBend: { value: new THREE.Vector3() } }),
    },
  });
}

// Open water behind everything
export const domeMat = () => new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: { ...U },
  vertexShader: `varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); }`,
  fragmentShader: `${WATER} varying vec3 vD; void main(){ gl_FragColor=vec4(water(normalize(vD)),1.); }`,
});

// Where broad sun shafts enter the sea: shared by the beams and the surface, so they line up.
// blur softens the edge of the shaft
const SHAFT = `uniform float uLodB; float shaft(vec2 q,float blur){ return smoothstep(.235-blur*.03,.36+blur*.05,textureLod(uCaus,q*.0068+vec2(.31,.07)+uTime*.0011,3.6+blur+uLodB).r); }`;
// The rippling surface, seen from below
export const surfaceMat = () => new THREE.ShaderMaterial({
  side: THREE.DoubleSide, uniforms: { ...U },
  vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `${WATER} varying vec3 vW; uniform sampler2D uNoise; uniform float uLook; ${SHAFT}
  float hg(vec2 p){ return texture2D(uNoise,p*.011+uTime*.006).r*1.5+texture2D(uNoise,p.yx*.034-uTime*.011).r*.5+texture2D(uNoise,p*.1+uTime*.02).r*.1; }
  void main(){
    vec3 v=vW-cameraPosition; float d=length(v); v/=d;
    float h0=hg(vW.xz), e=.5; vec3 n=normalize(vec3((h0-hg(vW.xz+vec2(e,0.)))/e*3.2,1.,(h0-hg(vW.xz+vec2(0.,e)))/e*3.2));
    float k=dot(v,n); vec3 rv=normalize(v+vec3(n.x,0.,n.z)*.9);
    // straight up you see the sky; at an angle the surface mirrors the deep
    float win=smoothstep(.50,.74,k);
    vec3 mir=water(reflect(v,-n))*1.25+vec3(.0,.05,.07);
    vec3 c=mix(mir,vec3(.42,.86,1.02),win);
    c+=pow(max(dot(rv,uSun),0.),24.)*vec3(.9,.95,.8)+pow(max(dot(rv,uSun),0.),160.)*vec3(5.,4.6,3.6);
    c+=vec3(1.,.97,.82)*shaft(vW.xz,2.2)*(.25+.75*win)*(.4+.6*smoothstep(.9,1.25,h0))*.30*exp(-d*.018)*uLook; // brighter ripples where the beams come in
    gl_FragColor=vec4(mix(c,water(v),fogAmt(d*${PHONE ? '1.' : '.75'})),1.-.9*(1.-win)*uLook);
  }`,
});

// Shimmering disc in the finish gate
export const portalMat = () => new THREE.ShaderMaterial({
  side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...U },
  vertexShader: `varying vec2 vU; void main(){ vU=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform float uTime; varying vec2 vU; void main(){ float r=length(vU), a=atan(vU.y,vU.x);
    float s=.5+.5*sin(a*5.+r*9.-uTime*2.5); s*=.6+.4*sin(a*3.-uTime*1.3);
    vec3 c=mix(vec3(1.,.75,.3),vec3(1.,.35,.6),s); gl_FragColor=vec4(c*(.18+s*.3+pow(r,6.)*.9),1.)*smoothstep(1.,.94,r); }`,
});

// Bubbles (burst particles) and drifting specks
export const bubbleMat = (scale) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, uniforms: { ...U, uPx: scale },
  vertexShader: `attribute vec2 aInfo; uniform float uPx; varying float vA; void main(){ vA=aInfo.y; vec4 m=viewMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*m; gl_PointSize=min(aInfo.x*uPx/max(-m.z,.3),max(140.,uPx*.2)); if(vA<=0.) gl_Position=vec4(2.,2.,2.,1.); }`,
  fragmentShader: `varying float vA; void main(){ vec2 p=gl_PointCoord*2.-1.; float r=length(p); if(r>1.) discard;
    float ring=smoothstep(.62,.95,r)*smoothstep(1.,.95,r); float hi=smoothstep(.3,.0,length(p-vec2(-.38,-.4)));
    gl_FragColor=vec4(vec3(.8,1.,1.05)*(1.+hi*.6),(ring*.75+hi+.08)*min(vA*2.,1.)); }`,
});
export const speckMat = (scale) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...U, uPx: scale },
  vertexShader: `uniform float uTime,uPx; varying float vA; void main(){ vec3 b=vec3(44.);
    vec3 q=position+vec3(sin(uTime*.3+position.y),uTime*.25,cos(uTime*.25+position.x));
    vec3 w=cameraPosition+mod(q-cameraPosition,b)-b*.5; vec4 m=viewMatrix*vec4(w,1.); gl_Position=projectionMatrix*m;
    vA=smoothstep(22.,8.,-m.z)*smoothstep(.6,2.5,-m.z); gl_PointSize=uPx*.075/max(-m.z,.3); }`,
  fragmentShader: `varying float vA; void main(){ float r=length(gl_PointCoord*2.-1.); gl_FragColor=vec4(vec3(.7,1.,.95)*smoothstep(1.,0.,r)*vA*.45,1.); }`,
});

// ---------- full-screen passes ----------
const QV = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;
const pass = (uniforms, fragmentShader) => new THREE.ShaderMaterial({ uniforms, vertexShader: QV, fragmentShader, depthTest: false, depthWrite: false });

export class Post {
  constructor(renderer) {
    this.r = renderer;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.sc = new THREE.Scene(); this.sc.add(this.quad);
    this.caus = new THREE.WebGLRenderTarget(512, 512, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false });
    this.caus.texture.anisotropy = 4;
    U.uCaus.value = this.caus.texture;
    const H = { type: THREE.HalfFloatType };
    this.noise = new THREE.WebGLRenderTarget(512, 512, { ...H, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false });
    this.noise.texture.anisotropy = 4; U.uNoise.value = this.noise.texture;
    this.shadow = new THREE.WebGLRenderTarget(2048, 2048); this.shadow.depthTexture = new THREE.DepthTexture(2048, 2048, THREE.UnsignedIntType);
    this.blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); this.blank.needsUpdate = true; U.uSh.value = this.shadow.depthTexture;
    this.sun = new THREE.OrthographicCamera(-60, 60, 60, -60, 1, 220); this.sun.layers.enable(2); /* layer 2: things that only cast shadows */ this.sun.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(U.uSun.value, new THREE.Vector3(), new THREE.Vector3(0, 0, 1)));
    this.main = new THREE.WebGLRenderTarget(4, 4, { ...H, samples: 4 });
    this.main.depthTexture = new THREE.DepthTexture(4, 4);
    this.rays = new THREE.WebGLRenderTarget(4, 4, { ...H, depthBuffer: false });
    this.rays2 = this.rays.clone();
    this.ao = new THREE.WebGLRenderTarget(4, 4, { ...H, depthBuffer: false }); this.ao2 = this.ao.clone();
    this.b1 = new THREE.WebGLRenderTarget(4, 4, { ...H, depthBuffer: false });
    this.b2 = new THREE.WebGLRenderTarget(4, 4, { ...H, depthBuffer: false });

    this.mCaus = pass({ uTime: U.uTime }, `varying vec2 vUv; uniform float uTime; void main(){
      float t=uTime*.55+23.; vec2 p=mod(vUv*12.56637,6.2831853)-250.; vec2 i=p; float c=1.;
      for(int n=0;n<5;n++){ float k=t*(1.-3.5/float(n+1)); i=p+vec2(cos(k-i.x)+sin(k+i.y),sin(k-i.y)+cos(k+i.x));
        c+=1./length(vec2(p.x/(sin(i.x+k)/.005),p.y/(cos(i.y+k)/.005))); }
      c/=5.; c=1.17-pow(c,1.4); gl_FragColor=vec4(vec3(clamp(pow(abs(c),8.),0.,1.)),1.); }`);

    const mNoise = pass({}, `varying vec2 vUv;
      vec2 h2(vec2 p){ return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453); }
      float vn(vec2 p,float P){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); 
        float a=h2(mod(i,P)).x,b=h2(mod(i+vec2(1,0),P)).x,c=h2(mod(i+vec2(0,1),P)).x,d=h2(mod(i+1.,P)).x; return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
      void main(){ float s=0.,a=.5,P=6.; for(int i=0;i<6;i++){ s+=a*vn(vUv*P,P); P*=2.; a*=.52; }
        vec2 q=vUv*26.,i=floor(q); float m=1.; for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++){ vec2 o=vec2(x,y); m=min(m,length(o+h2(mod(i+o,26.))-fract(q))); }
        gl_FragColor=vec4(s,m,vn(vUv*128.,128.)*.55+vn(vUv*256.,256.)*.45,1.); }`);
    this.go(mNoise, this.noise);
    this.slope = this.noise.clone(); U.uSlope.value = this.slope.texture;
    this.go(pass({ tA: U.uNoise }, `varying vec2 vUv; uniform sampler2D tA; void main(){ float e=1./512.; vec2 x=vec2(e,0.),y=vec2(0.,e);
      vec2 a=textureLod(tA,vUv+x,0.).rg-textureLod(tA,vUv-x,0.).rg, b=textureLod(tA,vUv+y,0.).rg-textureLod(tA,vUv-y,0.).rg; gl_FragColor=vec4(a.r,b.r,a.g,b.g)/(2.*e); }`), this.slope);

    const V = this.view = { tD: { value: this.main.depthTexture }, uInv: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() } };
    const WORLD = `uniform sampler2D tD; uniform mat4 uInv; uniform vec3 uCam;
      vec3 world(vec2 uv,float z){ vec4 p=uInv*vec4(vec3(uv,z)*2.-1.,1.); return p.xyz/p.w; }`;

    this.WORLD = WORLD;
    // Sunlight diffusing through the water: march along each view ray and
    // gather light that came down through the rippling surface.
    this.mRays = pass({ ...U, ...V, uShade: { value: 1 }, uFine: { value: 1 }, uSteps: { value: 22 }, uAoN: { value: 9 } }, `varying vec2 vUv; ${WATER} ${WORLD} uniform float uShade, uFine; ${SHAFT} uniform int uSteps, uAoN; uniform sampler2D uSh; uniform mat4 uShM; uniform float uShOn;
      float lit1(vec3 w){ if(uShOn<.5) return ${PHONE ? '.42' : '1.'}; vec3 s=(uShM*vec4(w,1.)).xyz*.5+.5; vec2 e=abs(s.xy-.5); float far=smoothstep(.30,.47,max(e.x,e.y)); if(far>=1.) return .42; // past the shadow map: assume average shade, and ease into it, or beams would switch on in mid-water
        float a=fract(52.9829*fract(dot(gl_FragCoord.xy+w.y*3.7,vec2(.06711,.00584))))*6.28318; vec2 r=vec2(cos(a),sin(a))*.011; // leaves only dim a beam softly, they don't cut it
        return mix(.5*(step(s.z-.0015,texture2D(uSh,s.xy+r).r)+step(s.z-.0015,texture2D(uSh,s.xy-r*.55).r)),.42,far); }
      void main(){
        vec3 e=world(vUv,texture2D(tD,vUv).r), d=e-uCam; float L=length(d); d/=L; L=min(L,85.);
        if(d.y>0.) L=min(L,(SURF-uCam.y)/max(d.y,.001));
        float j=fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
        float st=L/float(uSteps); vec3 a=vec3(0.);
        for(int i=0;i<uSteps;i++){ float t=(float(i)+j)*st; vec3 p=uCam+d*t;
          vec2 q=p.xz+uSun.xz/uSun.y*(SURF-p.y);
          float deep=SURF-p.y, wide=1.-exp(-deep*.055); // 0 at the surface … 1 far down: beams spread out and lose their edges
          float c=textureLod(uCaus,q*.0105+.13,3.+wide*1.5+uLodB).r;
          c=smoothstep(.20,.56,c);
          // god rays: a few broad, sharp-edged shafts with dark water between them, drifting slowly
          float g=mix(shaft(q,.45+wide*.9),.26,wide*.25)*smoothstep(-1.,7.,deep); // gathers just under the surface, so there's no hard lid
          // thin bright rays inside the broad beams
          if(uFine>.5) c=c*c*1.05+smoothstep(.24,.62,textureLod(uCaus,q*.027+.41,2.+uLodB).r)*(.12+c)*.95*(1.-wide*.8);
          c=c*.14+g*(.55+c)*1.5;
          a+=c*(.38+.62*lit1(p))*exp(-deep*.024)*exp(-t*.017)*smoothstep(0.,9.,t)*mix(vec3(.34,.80,1.),vec3(1.,.98,.82),exp(-(SURF-p.y)*.055)); // golden near the surface, blue below
        }
        a*=st; float mu=max(dot(d,uSun),0.), ph=.40+.75*pow(mu,3.)+.45*pow(mu,12.); // water scatters light mostly forward, so beams blaze toward the sun
        
        // simple contact shade for the sketch look only (stored in alpha); the normal look uses mAO
        float ao=0.; vec3 n=normalize(cross(dFdx(e),dFdy(e))); if(dot(n,d)>0.) n=-n; float D=length(e-uCam);
        if(D<60.&&D>2.5){ float r=.55/D; for(int i=0;i<uAoN;i++){ float k=(float(i)+j)/float(uAoN), t=j*6.283+float(i)*2.4; vec2 s=vUv+vec2(cos(t)*.62,sin(t))*r*(.15+k)*1.6;
          vec3 q=world(s,texture2D(tD,s).r)-e; float l=length(q); ao+=max(0.,dot(n,q)/(l+.01)-.12)*smoothstep(3.2,.4,l); } ao=min(ao/max(float(uAoN),1.)*1.9,.75)*exp(-D*.03); }
        gl_FragColor=vec4(a*ph*.118*uShade,1.-ao); }`);
    // Water scatters light sideways, so the beams are blurred, but never across the edge of something nearer
    this.mHaze = pass({ tA: { value: null }, tD: V.tD, uD: { value: new THREE.Vector2() } }, `varying vec2 vUv; uniform sampler2D tA,tD; uniform vec2 uD; float lin(vec2 u){ return 1./max(1.-texture2D(tD,u).r,1e-5); }
      void main(){ vec4 c=texture2D(tA,vUv); float z=log(lin(vUv)), w=1.; vec3 s=c.rgb; for(int i=-6;i<=6;i++){ if(i==0) continue; vec2 u=vUv+uD*float(i); float k=exp(-float(i*i)*.055-abs(log(lin(u))-z)*1.6); s+=texture2D(tA,u).rgb*k; w+=k; } gl_FragColor=vec4(s/w,c.a); }`);

    // HBAO: from each point, look along the surface in several directions and find how high
    // the surroundings rise above it. Deep creases and the feet of things see less of the
    // sea's light. Output: r = light left, g = distance (so the blur can respect edges).
    this.mAO = pass({ ...V, uSun: U.uSun, uSh: U.uSh, uShM: U.uShM, uShOn: U.uShOn, uVP: { value: new THREE.Matrix4() }, uCon: { value: 10 }, uPx: { value: new THREE.Vector2() }, uProj: { value: 1 }, uAsp: { value: 1 }, uDirs: { value: 4 }, uStep: { value: 4 } }, `varying vec2 vUv; ${WORLD} uniform vec2 uPx; uniform float uProj,uAsp; uniform int uDirs,uStep,uCon; uniform vec3 uSun; uniform sampler2D uSh; uniform mat4 uShM,uVP; uniform float uShOn;
      vec3 at(vec2 uv);
      // Contact shadow: walk a short way from p toward the sun; if something on screen is just
      // in front of the ray, the sun is blocked. 1 = open, 0 = blocked.
      float contact(vec3 p,vec3 n,float D,float j){ if(uCon==0||D>45.) return 1.; float nl=dot(n,uSun), str=1.; if(nl<.02) return 1.; // facing away from the sun: nothing to block
        vec3 s=(uShM*vec4(p+uCam+n*.12,1.)).xyz*.5+.5; vec2 e=abs(s.xy-.5); if(uShOn>.5&&max(e.x,e.y)<.49&&s.z-.0012>texture2D(uSh,s.xy).r) str=.6; // already in the big shadow: only the bright water overhead is left to block
        float len=clamp(D*.24,1.1,3.6), bias=.012+D*.0035, thick=.30+D*.03; str*=smoothstep(.02,.25,nl); vec3 o=p+n*(.015+D*.003);
        for(int i=0;i<uCon;i++){ float f=(float(i)+j)/float(uCon); f*=mix(f,1.,.35); vec3 q=o+uSun*len*f; vec4 c=uVP*vec4(q+uCam,1.); vec2 uv=c.xy/c.w*.5+.5; if(c.w<=0.||uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) break;
          float g=length(q)-length(at(uv)); if(g>bias&&g<thick) return 1.-str*(1.-smoothstep(.45,1.,f)); }
        return 1.; }
      vec3 at(vec2 uv){ uv=(floor(uv/uPx)+.5)*uPx; return world(uv,texture2D(tD,uv).r)-uCam; }
      void main(){ vec3 p=at(vUv); float D=length(p); gl_FragColor=vec4(1.,D,1.,1.); if(D<2.5||D>85.) return;
        // surface direction from whichever neighbours lie on the same surface
        vec3 r=at(vUv+vec2(uPx.x,0.))-p,l=p-at(vUv-vec2(uPx.x,0.)),u=at(vUv+vec2(0.,uPx.y))-p,d=p-at(vUv-vec2(0.,uPx.y));
        vec3 n=cross(dot(r,r)<dot(l,l)?r:l,dot(u,u)<dot(d,d)?u:d); float nl=length(n); if(nl<1e-9) return; n/=nl; if(dot(n,p)>0.) n=-n;
        const float R=5.5; float reach=min(R*uProj/D,.30), j=fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))), j2=fract(j*7.31+.37*gl_FragCoord.y), ao=0.;
        for(int i=0;i<uDirs;i++){ float a=(float(i)+j)*6.28318/float(uDirs), top=.10; vec2 dir=vec2(cos(a)/uAsp,sin(a));
          for(int k=0;k<uStep;k++){ float f=(float(k)+.35+.65*j2)/float(uStep); f*=f;
            vec2 s=vUv+dir*(reach*f+uPx.y*1.5); if(s.x<0.||s.y<0.||s.x>1.||s.y>1.) break;
            vec3 v=at(s)-p; float q=dot(v,v), e=dot(n,v)*inversesqrt(q+1e-6);
            if(e>top){ float w=max(0.,1.-q/(R*R)); ao+=(e-top)*w; top=mix(top,e,w); } } }
        ao=clamp(ao/float(uDirs)*1.25,0.,1.); gl_FragColor=vec4(pow(1.-ao,2.3),D,mix(1.,contact(p,n,D,j),smoothstep(45.,25.,D)),1.); }`);
    this.mAOBlur = pass({ tA: { value: null }, uD: { value: new THREE.Vector2() } }, `varying vec2 vUv; uniform sampler2D tA; uniform vec2 uD; void main(){ vec3 c=texture2D(tA,vUv).rgb; float s=c.r,w=1.,cs=c.b,cw=1.;
      for(int i=-4;i<=4;i++){ if(i==0) continue; vec3 t=texture2D(tA,vUv+uD*float(i)).rgb; float z=abs(t.g-c.g)/(.05+c.g*.012), k=exp(-float(i*i)*.10-z), h=exp(-float(i*i)*.28-z); s+=t.r*k; w+=k; cs+=t.b*h; cw+=h; } gl_FragColor=vec4(s/w,c.g,cs/cw,1.); /* contact shadows stay crisper than the soft shade */ }`);

    // Fisheye lens: equal steps across the picture are equal angles of view, corner to corner.
    this.ldr = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.mFish = pass({ tA: { value: this.ldr.texture }, uT: { value: 1 }, uAsp: { value: 1 }, uPx: { value: 1 } }, `varying vec2 vUv; uniform sampler2D tA; uniform float uT,uAsp,uPx;
      void main(){ vec2 p=(vUv-.5)*2.*vec2(uAsp,1.); float R=length(p), C=length(vec2(uAsp,1.)), A=atan(C*uT); vec2 dir=p/max(R,1e-4);
        vec3 c=vec3(0.), w=vec3(0.); float e=R/C, wide=uPx*1.1+.012*e*e*e; // far edges squeeze many pixels into one, so average them, with a hint of colour fringe like real glass
        for(int i=-4;i<=4;i++){ float f=float(i)/4., r=max(R+f*wide,0.), s=tan(min(r/C,1.)*A)/uT; vec2 uv=dir*s/vec2(uAsp,1.)*.5+.5;
          vec3 k=max(vec3(0.),1.-abs(vec3(f-.35*e,f,f+.35*e))); c+=texture2D(tA,uv).rgb*k; w+=k; }
        gl_FragColor=vec4(c/w*(1.-.55*smoothstep(.72,1.02,e)),1.); }`);

    this.mBright = pass({ tA: { value: this.main.texture } }, `varying vec2 vUv; uniform sampler2D tA; void main(){ vec3 c=min(texture2D(tA,vUv).rgb,6.);
      float l=max(c.r,max(c.g,c.b)); gl_FragColor=vec4(c*smoothstep(1.05,1.9,l),1.); }`);
    this.mBlur = pass({ tA: { value: null }, uD: { value: new THREE.Vector2() } }, `varying vec2 vUv; uniform sampler2D tA; uniform vec2 uD; void main(){ vec3 c=vec3(0.); float w=0.;
      for(int i=-6;i<=6;i++){ float k=exp(-float(i*i)*.07); c+=texture2D(tA,vUv+uD*float(i)*1.4).rgb*k; w+=k; } gl_FragColor=vec4(c/w,1.); }`);

    // Final image: motion blur + shafts + bloom + colour
    this.mOut = pass({
      ...V, tA: { value: this.main.texture }, tR: { value: this.rays.texture }, tB: { value: this.b1.texture }, uTime: U.uTime,
      uPrev: { value: new THREE.Matrix4() }, uBlur: { value: 0 }, uBlurN: { value: 18 }, uKeep: { value: 3 }, tAO: { value: this.ao.texture }, uAOn: { value: 1 }, uAOpx: { value: new THREE.Vector2() }, uLines: { value: 0 }, uTexel: { value: new THREE.Vector2() }, uFade: { value: 1 }, uAsp: { value: 1 }, uSketch: { value: 0 }, uBoil: { value: 0 }, uH: { value: 720 }, uNoise: U.uNoise, uRT: { value: 0 }, tGI: { value: null }, tRF: { value: null }, uGIpx: { value: new THREE.Vector2() },
    }, `varying vec2 vUv; ${WORLD} uniform sampler2D tA,tR,tB; uniform mat4 uPrev; uniform float uBlur,uLines,uFade,uAsp,uTime; uniform vec2 uTexel;
      uniform float uSketch,uBoil,uH,uAOn,uKeep; uniform int uBlurN; uniform sampler2D tAO; uniform vec2 uAOpx;
      // Shade from HBAO, tinted by the surface itself: light bouncing in a red crease is red, not grey
      vec3 shade(vec3 c,float d){ float s=0.,w=1e-4,q=0.; for(int i=0;i<5;i++){ vec2 o=i==0?vec2(0.):vec2(i<3?-.5:.5,(i==1||i==3)?-.5:.5); vec3 t=texture2D(tAO,vUv+o*uAOpx).rgb; float k=exp(-abs(t.g-d)/(.06+d*.015))+1e-4; s+=t.r*k; q+=t.b*k; w+=k; }
        c*=mix(vec3(.34,.43,.54),vec3(1.),min(q/w,1.)); // sun blocked: only the sea's blue light is left
        float v=min(s/w,1.); v=mix(1.,v,exp(-max(d-8.,0.)*.020)); float l=max(c.r,max(c.g,c.b)); v=mix(v,1.,smoothstep(.9,3.,l)*.25); // direct sun fills some of it in
        vec3 b=clamp(c/(l+.25)*.75,0.,.62); return c*max(vec3(v),((v*(2.0404*b-.3324)-4.7951*b+.6417)*v+2.7552*b+.6903)*v); } uniform sampler2D uNoise;
      // ray-traced reflections, then light bounced in from nearby things, tinted by the surface it lands on
      uniform float uRT; uniform sampler2D tGI,tRF; uniform vec2 uGIpx;
      vec3 traced(vec3 c,float d){ vec3 g=vec3(0.); float w=1e-4; for(int i=0;i<4;i++){ vec4 t=texture2D(tGI,vUv+(vec2(i&1,i>>1)-.5)*uGIpx); float k=exp(-abs(t.a-d)/(.06+d*.015))+1e-4; g+=t.rgb*k; w+=k; } g/=w;
        float l=max(c.r,max(c.g,c.b)); vec3 b=c/(l+.16); c=max(c+b*g*uRT*(1.-smoothstep(.25,1.3,l)*.85),c*.5); vec4 f=texture2D(tRF,vUv); vec3 hue=c/max(max(c.r,max(c.g,c.b)),.02); return c*(1.-f.a)+f.rgb*mix(vec3(1.),hue*hue,.8); } // gold gives golden reflections
      // ---- pencil on paper ----
      float dist(vec2 uv){ return min(length(world(uv,texture2D(tD,uv).r)-uCam),110.); }
      float lum(vec2 uv){ float l=dot(texture2D(tA,uv).rgb,vec3(.3,.55,.15)); return l/(l+.35); }
      // outline strength: sudden steps in depth, plus strong changes in tone
      float outline(vec2 uv,float w){ vec2 x=vec2(w/uH/uAsp,0.),y=vec2(0.,w/uH); float d=dist(uv);
        float e=(abs(dist(uv+x)+dist(uv-x)-2.*d)+abs(dist(uv+y)+dist(uv-y)-2.*d))/d;
        float l=abs(lum(uv+x)-lum(uv-x))+abs(lum(uv+y)-lum(uv-y));
        return max(smoothstep(.05,.22,e),smoothstep(.17,.42,l)*.75)*(1.-smoothstep(22.,80.,d)*.85); }
      // one layer of pencil strokes at an angle; more strokes appear as it gets darker
      float hatch(vec2 p,float a,float gap,float dark){ float c=cos(a),s=sin(a); p=mat2(c,-s,s,c)*p; p.y+=(texture2D(uNoise,p*.0011+uBoil*.37).r-.5)*9.;
        float row=floor(p.y/gap), f=abs(fract(p.y/gap)-.5); float len=texture2D(uNoise,vec2(p.x*.0016+row*.173,row*.071+uBoil*.19)).r;
        return smoothstep(.34*dark+.06,.34*dark-.10,f)*smoothstep(.72-dark*.62,.84-dark*.62,len+.12)*step(.02,dark); }
      vec3 sketch(vec3 c,float d){
        vec2 P=vUv*vec2(uAsp,1.)*720.;                       // same stroke size on every screen
        vec4 g=texture2D(uNoise,P*.0068), g2=texture2D(uNoise,P*.0019+.3);
        vec3 paper=vec3(.985,.980,.965)-.045*(g.b-.5)-.02*(g2.r-.5);
        float near=1.-smoothstep(8.,55.,d), l=dot(c,vec3(.3,.55,.15)); l=l/(l+.30);
        float dark=(1.-smoothstep(.06,.56,l))*near*.92;
        float h=hatch(P,.72,7.,min(dark*1.25,1.))*.50;
        h=max(h,hatch(P+31.,-.62,7.5,clamp(dark*1.7-.75,0.,1.))*.62);
        h=max(h,hatch(P+77.,1.45,6.,clamp(dark*2.4-1.55,0.,1.))*.75);
        h+=smoothstep(.35,1.,dark)*.08;                      // smudged soft lead
        // two slightly different wobbly passes, as when you go over a line twice
        vec2 w1=(texture2D(uNoise,P*.0016+uBoil*.31).rg-.5)*vec2(1./uAsp,1.)*.0075, w2=(texture2D(uNoise,P*.0021-uBoil*.23+.5).gr-.5)*vec2(1./uAsp,1.)*.0095;
        float o=max(outline(vUv+w1,1.5),outline(vUv+w2,1.1)*.6);
        float grain=.62+.75*smoothstep(.28,.62,g.b);          // lead skips over the paper's tooth
        vec3 ink=vec3(.13,.13,.17), col=mix(paper,ink,clamp(h*grain,0.,.86));
        // coins and pickups stay in coloured pencil
        float m=smoothstep(.85,.6,texture2D(tA,vUv).a)*(1.-smoothstep(60.,100.,d)*.6);
        if(m>.01){ vec3 k=c/(max(c.r,max(c.g,c.b))+.05); k=pow(clamp(mix(vec3(dot(k,vec3(.33))),k,1.1),0.,1.),vec3(.55)); float s=.62+.38*hatch(P,.9,5.,.85); col=mix(col,mix(paper,clamp(k,0.,1.),s*min(grain,1.)),m); }
        return mix(col,ink,clamp(o*grain,0.,.94)); }
      float hash(float n){ return fract(sin(n)*43758.5453); }
      void main(){
        vec3 c; float z=texture2D(tD,vUv).r; vec3 w=world(vUv,z); float d=length(w-uCam);
        if(uBlur>.001 && d>uKeep){
          // where was this bit of sea a moment ago? smear between then and now
          w=uCam+(w-uCam)/d*min(d,42.);
          vec4 q=uPrev*vec4(w,1.); vec2 v=(vUv-(q.xy/q.w*.5+.5))*uBlur;
          float l=length(v); v*=min(l,.16)/max(l,1e-5);
          float j=fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
          vec3 a=vec3(0.); float n=0.;
          for(int i=0;i<uBlurN;i++){ vec2 s=vUv-v*((float(i)+j)/float(uBlurN)-.35); float sd=texture2D(tD,s).r; float ok=step(1.-.165/uKeep,sd);
            a+=min(texture2D(tA,s).rgb,4.)*ok; n+=ok; }
          c=n>0.?a/n:texture2D(tA,vUv).rgb;
        } else c=texture2D(tA,vUv).rgb;
        vec4 r=vec4(0.); for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) r+=texture2D(tR,vUv+vec2(x,y)*uTexel*1.2);
        if(d>2.5){ c*=r.a/9.; if(uAOn>.5) c=shade(c,length(world(vUv,z)-uCam)); } if(uRT>0.) c=traced(c,length(world(vUv,z)-uCam));
        vec2 p=(vUv-.5)*vec2(uAsp,1.); float R=length(p), streak=0.;
        if(uLines>.001){ float a=atan(p.y,p.x)*26.; float id=floor(a); float f=fract(a)-.5;
          float h=hash(id+floor(uTime*14.)*7.); streak=smoothstep(.5*(h-.55),0.,abs(f))*step(.72,h)*smoothstep(.3,.85,R)*uLines; }
        if(uSketch>.5){ vec3 k=sketch(c,d); gl_FragColor=vec4(mix(k,vec3(.13,.13,.17),min(streak,1.)*.8)*uFade,1.); return; }
        c+=r.rgb/9.; c+=texture2D(tB,vUv).rgb*.75;
        c+=streak*.7*vec3(.55,.8,.85);
        c*=1.-.28*smoothstep(.45,1.05,R);
        c*=.82; c=c*(2.51*c+.10)/(c*(2.43*c+.59)+.14); // filmic curve, like a camera
        float g=dot(c,vec3(.3,.59,.11)); c=mix(vec3(g),c,1.2); c+=vec3(.012,.004,.030)*(1.-g); c*=mix(vec3(.97,.99,1.05),vec3(1.05,1.01,.95),smoothstep(.1,.8,g)); // cool shade, warm light
        c=clamp(c,0.,1.);
        gl_FragColor=vec4(pow(c,vec3(1./2.2))*uFade,1.); }`);
  }
  // Ray tracing needs extra buffers, so it's only built the first time it's switched on
  set rt(v) { if (!!v === !!this._rt) return; this._rt = !!v; if (v) { this.tr ??= new Rays(this, pass, this.WORLD); this.sizeRT(); } else if (this.tr) this.tr.size(8, 8, 0); }
  get rt() { return !!this._rt; }
  sizeRT() { if (!this._rt || !this.W) return; this.tr.size(this.W, this.H, this.level || 0); this.mOut.uniforms.uGIpx.value.set(1 / this.tr.gi.width, 1 / this.tr.gi.height); }
  // 0 = light enough for anything, 1 = Ultra, 2 = Max. Call size() afterwards.
  quality(l) {
    const max = this.r.capabilities.maxTextureSize, sh = Math.min(max, [2048, 4096, 4096][l]), ca = [512, 1024, 1024][l], an = Math.min([4, 16, 16][l], this.r.capabilities.getMaxAnisotropy());
    this.aoN = [9, 18, 32][l]; this.aoK = [2, 2, 2.5][l]; this.mAO.uniforms.uDirs.value = [4, 6, 8][l]; this.mAO.uniforms.uStep.value = [4, 6, 10][l]; this.conN = [10, 20, 40][l];
    this.level = l; this.raysK = [2.5, 2, 2][l]; this.fineK = [2.5, 1.5, 1][l]; // god rays are blurred anyway; fineK is for the sketch look's shading
    U.uTaps.value = [6, 16, 32][l];
    const m = this.mRays.uniforms; this.steps = [22, 40, 56][l]; m.uLodB.value = Math.min(l, 1); this.mOut.uniforms.uBlurN.value = [18, 32, 64][l];
    if (this.shadow.width !== sh) { this.shadow.setSize(sh, sh); this.seen = null; }
    if (this.caus.width !== ca) this.caus.setSize(ca, ca);
    for (const t of [this.caus.texture, this.noise.texture, this.slope.texture]) if (t.anisotropy !== an) { // sharper texture at a shallow angle
      t.anisotropy = an; const h = this.r.properties.get(t).__webglTexture, gl = this.r.getContext(), x = gl.getExtension('EXT_texture_filter_anisotropic'); if (h && x) { this.r.state.bindTexture(gl.TEXTURE_2D, h); gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, an); this.r.state.unbindTexture(); }
    }
    if (PHONE) { this.raysK = this.fineK = 4; this.steps = 10; this.noAO = true; this.mOut.uniforms.uBlurN.value = 8; this.caus.setSize(256, 256); }
    // Max already draws four pixels for each one on screen
    const ms = PHONE ? 2 : 4; if (this.main.samples !== ms) { this.main.samples = ms; this.main.dispose(); }
  }
  size(w, h) {
    this.main.setSize(w, h); this.ldr.setSize(this.fish ? w : 4, this.fish ? h : 4); this.W = w; this.H = h;
    const q = (t, k) => t.setSize(Math.max(2, w / k | 0), Math.max(2, h / k | 0));
    const rk = (this.fineRays ? this.fineK : this.raysK) || 2.5; q(this.rays, rk); q(this.rays2, rk); q(this.b1, 4); q(this.b2, 4);
    const ak = this.lite ? 2.5 : this.aoK || 2; q(this.ao, ak); q(this.ao2, ak); this.mAO.uniforms.uPx.value.set(1 / w, 1 / h); this.mAO.uniforms.uAsp.value = w / h; this.mOut.uniforms.uAOpx.value.set(1 / this.ao.width, 1 / this.ao.height);
    this.mOut.uniforms.uTexel.value.set(rk / w, rk / h); this.mOut.uniforms.uAsp.value = w / h; this.sizeRT();
  }
  // The plants' memory. A square map follows the player; each texel is a little
  // spring that swimmers push on. It leans away, lags, overshoots slightly and settles.
  wake(dt, cx, cz, movers) {
    const R = this.lite ? 128 : 180, size = 90, N = 64;
    if (!this.wk) {
      const rt = () => new THREE.WebGLRenderTarget(R, R, { type: THREE.HalfFloatType, depthBuffer: false });
      this.wk = { a: rt(), b: rt(), ya: rt(), yb: rt(), x: cx, z: cz, mv: Array.from({ length: N }, () => new THREE.Vector4()), vl: Array.from({ length: N }, () => new THREE.Vector4()) };
      for (const k of ['a', 'b', 'ya', 'yb']) { this.r.setRenderTarget(this.wk[k]); this.r.setClearColor(0, 0); this.r.clear(); }
      const u = this.wkU = { tP: { value: null }, tY: { value: null }, uMv: { value: this.wk.mv }, uVl: { value: this.wk.vl }, uN: { value: 0 }, uO: { value: new THREE.Vector3() }, uSh: { value: new THREE.Vector2() }, uDt: { value: 0 } };
      const head = `varying vec2 vUv; uniform sampler2D tP,tY; uniform vec4 uMv[${N}],uVl[${N}]; uniform int uN; uniform vec3 uO; uniform vec2 uSh; uniform float uDt;
        vec4 old(sampler2D t,vec2 q){ return q.x<0.||q.y<0.||q.x>1.||q.y>1.?vec4(0.):texture2D(t,q); }`;
      this.mWake = pass(u, head + `void main(){
        vec2 p=(vUv-.5)*uO.z+uO.xy; vec4 s=old(tP,vUv+uSh); vec2 x=s.xy,v=s.zw,want=vec2(0.),drag=vec2(0.); float grip=0.;
        for(int i=0;i<${N};i++){ if(i>=uN) break; vec4 m=uMv[i]; vec2 d=p-m.xy; float l=length(d),f=1.-l/m.z; if(f<=0.) continue;
          f=f*f*(3.-2.*f); want+=d/(l+.15)*m.z*.85*f*m.w; drag+=uVl[i].xy*.035*f*m.w; grip=max(grip,f); }
        want+=drag; float wl=length(want); want*=min(1.,6./max(wl,.001));
        // firm while being touched, loose and swaying once let go
        vec2 a=(want-x)*190.*grip-v*22.*grip-x*13.*(1.-grip)-v*3.0;
        v+=a*uDt; x+=v*uDt; gl_FragColor=vec4(clamp(x,-7.,7.),clamp(v,-60.,60.)); }`);
      this.mWakeY = pass(u, head + `void main(){ vec2 p=(vUv-.5)*uO.z+uO.xy; float y=old(tY,vUv+uSh).r,b=0.,h=y;
        for(int i=0;i<${N};i++){ if(i>=uN) break; float f=1.-length(p-uMv[i].xy)/(uMv[i].z*1.25); if(f>b){ b=f; h=uVl[i].z; } }
        gl_FragColor=vec4(mix(y,h,smoothstep(0.,.25,b)*min(1.,uDt*30.)),0.,0.,1.); }`);
    }
    const w = this.wk, u = this.wkU, tx = size / w.a.width; cx = Math.round(cx / tx) * tx; cz = Math.round(cz / tx) * tx;
    u.uO.value.set(cx, cz, size); u.uSh.value.set((cx - w.x) / size, (cz - w.z) / size); w.x = cx; w.z = cz;
    const n = u.uN.value = Math.min(movers.length, this.lite ? 36 : N);
    for (let i = 0; i < n; i++) { const m = movers[i]; w.mv[i].set(m.x, m.z, m.r, m.s); w.vl[i].set(m.vx, m.vz, m.y, 0); }
    const steps = PHONE && dt < .05 ? 1 : Math.max(1, Math.ceil(dt / .017)); u.uDt.value = dt / steps;
    for (let k = 0; k < steps; k++) {
      u.tP.value = w.a.texture; u.tY.value = w.ya.texture; this.go(this.mWake, w.b); this.go(this.mWakeY, w.yb); [w.a, w.b] = [w.b, w.a]; [w.ya, w.yb] = [w.yb, w.ya]; u.uSh.value.set(0, 0);
    }
    U.uWake.value = w.a.texture; U.uWakeY.value = w.ya.texture; U.uWakeO.value.set(cx, cz, size);
  }
  go(m, target) { this.quad.material = m; this.r.setRenderTarget(target); this.r.render(this.sc, this.cam); }
  render(scene, cam, { keep = 3, fisheye, blur, lines, shade, back, sketch, still }) {
    const o = this.mOut.uniforms; o.uKeep.value = keep; o.uSketch.value = sketch ? 1 : 0; U.uLook.value = sketch ? 0 : 1; this.mRays.uniforms.uFine.value = this.lite ? 0 : 1; o.uH.value = Math.min(this.main.height, 1100); o.uBoil.value = still ? 0 : Math.floor(U.uTime.value * 7) % 64; // redrawn 7 times a second, like a flipbook
    if (!PHONE || !((this.tick || 0) & 1)) this.go(this.mCaus, this.caus);
    // refreshed every second frame, or at once after a jump
    this.tick = (this.tick || 0) + 1; const jump = !this.seen || this.seen.distanceTo(cam.position) > 8;
    if (U.uShOn.value && (jump || this.tick % (this.level ? 1 : this.lite ? 3 : 2) === 0)) {
      (this.seen ??= new THREE.Vector3()).copy(cam.position);
      // the sun's view of the area ahead, snapped to whole texels so shadows don't shimmer
      const s = this.sun, c = new THREE.Vector3(0, 0, -38).applyQuaternion(cam.quaternion).add(cam.position).applyQuaternion(s.quaternion.clone().invert()), k = 120 / this.shadow.width;
      c.x = Math.round(c.x / k) * k; c.y = Math.round(c.y / k) * k; c.applyQuaternion(s.quaternion); s.position.copy(c).addScaledVector(U.uSun.value, 110); s.updateMatrixWorld();
      U.uCast.value = 1; U.uSh.value = this.blank; this.r.setRenderTarget(this.shadow); this.cast?.(true); this.r.render(scene, s); this.cast?.(false); U.uSh.value = this.shadow.depthTexture; U.uCast.value = 0;
      U.uShM.value.multiplyMatrices(s.projectionMatrix, s.matrixWorldInverse);
    }
    this.r.setRenderTarget(this.main);
    if (!this.level || this.noPre) this.r.render(scene, cam); // Auto and phones: cheap shading, not worth it
    else {
      // First only the depth of the plants and reef, then the real picture: the costly shading
      // (shadows, ripples, glints) then runs once per pixel instead of once per overlapping leaf.
      const r = this.r, col = r.state.buffers.color, mask = cam.layers.mask, ms = this.main.samples; r.clear(); r.autoClear = false;
      col.setMask(false); col.setLocked(true); cam.layers.set(3); U.uCast.value = 2; this.main.samples = 0; this.pre = true; // samples 0: don't resolve the half-made picture
      r.render(scene, cam);
      this.pre = false; this.main.samples = ms; U.uCast.value = 0; cam.layers.mask = mask; col.setLocked(false); col.setMask(true);
      r.render(scene, cam); r.autoClear = true;
    }
    const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.view.uInv.value.copy(vp).invert(); this.view.uCam.value.setFromMatrixPosition(cam.matrixWorld);
    // Only forward motion is blurred, never turning, so looking around stays crisp
    this.mOut.uniforms.uPrev.value.copy(vp).multiply(new THREE.Matrix4().makeTranslation(back.x, back.y, back.z));
    this.mOut.uniforms.uBlur.value = blur; this.mOut.uniforms.uLines.value = lines; this.mRays.uniforms.uShade.value = shade;
    const hb = !sketch && !this.noAO; this.mRays.uniforms.uAoN.value = sketch ? this.aoN || 9 : 0; this.mOut.uniforms.uAOn.value = hb ? 1 : 0;
    if (!sketch !== !this.fineRays) { this.fineRays = !!sketch; if (this.raysK !== this.fineK) this.size(this.W, this.H); }
    this.mRays.uniforms.uSteps.value = sketch ? 1 : this.steps; // the sketch look only uses the shading stored with the rays
    this.go(this.mRays, this.rays);
    if (!sketch) { const h = this.mHaze.uniforms, e = .0042; h.tA.value = this.rays.texture; h.uD.value.set(e * this.H / this.W, 0); this.go(this.mHaze, this.rays2); h.tA.value = this.rays2.texture; h.uD.value.set(0, e); this.go(this.mHaze, this.rays); }
    if (hb) {
      this.mAO.uniforms.uVP.value.copy(vp); this.mAO.uniforms.uCon.value = this.noCon ? 0 : this.lite ? 6 : this.conN || 10; this.mAO.uniforms.uProj.value = cam.projectionMatrix.elements[5] * .5; this.go(this.mAO, this.ao);
      const b = this.mAOBlur.uniforms; b.tA.value = this.ao.texture; b.uD.value.set(1 / this.ao.width, 0); this.go(this.mAOBlur, this.ao2); b.tA.value = this.ao2.texture; b.uD.value.set(0, 1 / this.ao.height); this.go(this.mAOBlur, this.ao);
    }
    o.uRT.value = 0; if (this._rt && !sketch) { const t = this.tr.render(vp); o.uRT.value = 1.6; o.tGI.value = t.gi; o.tRF.value = t.rf; }
    if (!sketch) this.go(this.mBright, this.b1);
    for (let i = 0; i < (sketch ? 0 : PHONE ? 1 : 2); i++) {
      this.mBlur.uniforms.tA.value = this.b1.texture; this.mBlur.uniforms.uD.value.set((1 + i) / this.b1.width, 0); this.go(this.mBlur, this.b2);
      this.mBlur.uniforms.tA.value = this.b2.texture; this.mBlur.uniforms.uD.value.set(0, (1 + i) / this.b1.height); this.go(this.mBlur, this.b1);
    }
    if (!fisheye !== !this.fish) { this.fish = !!fisheye; this.ldr.setSize(fisheye ? this.W : 4, fisheye ? this.H : 4); }
    if (!fisheye) return this.go(this.mOut, null);
    const f = this.mFish.uniforms; f.uT.value = 1 / cam.projectionMatrix.elements[5]; f.uAsp.value = this.W / this.H; f.uPx.value = 2 / this.H; this.go(this.mOut, this.ldr); this.go(this.mFish, null);
  }
}
