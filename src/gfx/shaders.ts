/** All GLSL lives here. The scene is drawn into a small G-buffer; the composite pass turns it into a pencil drawing. */

const COMMON = /* glsl */`
precision highp float; precision highp int; precision highp sampler2DArray;
`;

export const MRT_OUT = /* glsl */`
layout(location=0) out vec4 o0;  // albedo, light tone
layout(location=1) out vec4 o1;  // oct normal, packed id + line weight, view depth
layout(location=2) out vec4 o2;  // stroke A, stroke B, solidity, glow
vec2 octEnc(vec3 n){ n/=abs(n.x)+abs(n.y)+abs(n.z); vec2 e=n.z>=0.?n.xy:(1.-abs(n.yx))*vec2(n.x>=0.?1.:-1.,n.y>=0.?1.:-1.); return e; }
void emitG(vec3 albedo,float tone,vec3 n,float id,float line,float depth,vec2 h,float solid,float glow){
  o0=vec4(clamp(albedo,0.,1.),clamp(tone,0.,1.));
  o1=vec4(octEnc(n),floor(mod(id,250.)+1.)*4.+floor(clamp(line,0.,1.)*3.+.5),depth);
  o2=vec4(h,solid,glow);
}
`;

/** Surface-anchored strokes whose on-screen size stays constant, plus sun shadows. */
export const SURFACE_LIB = /* glsl */`
uniform sampler2DArray uHatch; uniform sampler2D uPaper;
uniform float uPx;            // world size of one reference pixel at distance 1
uniform vec3 uSunDir; uniform float uSun; uniform float uAmb; uniform float uAmbSky;
uniform highp sampler2D uSh0; uniform highp sampler2D uSh1; uniform mat4 uShM0; uniform mat4 uShM1; uniform vec2 uShTexel; uniform float uShOn;
const float TILE=470.;
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
vec2 planar(vec3 p,vec3 n){ vec3 a=abs(n); return a.y>=a.x&&a.y>=a.z*.98 ? p.xz : (a.x>a.z? vec2(p.z,p.y) : vec2(p.x,p.y)); }
vec2 strokes2(vec2 uv,float dist,float layer,float ang,float off){
  float lv=log2(max(dist*uPx*TILE,.02)); float lo=floor(lv); float f=smoothstep(.25,.75,lv-lo);
  float s0=exp2(-lo),s1=s0*.5;
  vec2 a=rot(ang)*uv,b=rot(ang+1.18)*uv; vec2 ax=dFdx(a),ay=dFdy(a),bx=dFdx(b),by=dFdy(b);
  float A=mix(textureGrad(uHatch,vec3(a*s0+off,layer),ax*s0,ay*s0).r,textureGrad(uHatch,vec3(a*s1+off,layer),ax*s1,ay*s1).r,f);
  float B=mix(textureGrad(uHatch,vec3(b*s0+off,layer),bx*s0,by*s0).g,textureGrad(uHatch,vec3(b*s1+off,layer),bx*s1,by*s1).g,f);
  return vec2(A,B);
}
float shTap(highp sampler2D t,vec3 c){ return step(c.z,texture(t,c.xy).r); }
float sunShadow(vec3 p,vec3 n,float depth){
  if(uShOn<.5) return 1.;
  vec2 w=texture(uPaper,(p.xz+p.y*vec2(.6,.8))*.085).ba-.5;
  float ndl=dot(n,uSunDir);
  if(ndl<=0.) return 0.;
  vec3 q=p+vec3(w.x,0.,w.y)*.34;
  vec4 c=uShM0*vec4(q+n*(.10+.16*(1.-ndl)),1.); c.xyz=c.xyz*.5+.5;
  vec2 e=min(c.xy,1.-c.xy);
  if(min(e.x,e.y)>.02&&c.z<1.){
    c.z-=.0006; float o=uShTexel.x;
    return (shTap(uSh0,c.xyz)*2.+shTap(uSh0,c.xyz+vec3(o,o*.4,0.))+shTap(uSh0,c.xyz+vec3(-o*.4,o,0.))+shTap(uSh0,c.xyz+vec3(-o,-o*.4,0.))+shTap(uSh0,c.xyz+vec3(o*.4,-o,0.)))/6.;
  }
  c=uShM1*vec4(q+n*(.5+.7*(1.-ndl)),1.); c.xyz=c.xyz*.5+.5; e=min(c.xy,1.-c.xy);
  if(min(e.x,e.y)<.005||c.z>1.) return 1.;
  c.z-=.0012; float o=uShTexel.y;
  return (shTap(uSh1,c.xyz)+shTap(uSh1,c.xyz+vec3(o,o*.5,0.))+shTap(uSh1,c.xyz+vec3(-o*.5,o,0.))+shTap(uSh1,c.xyz-vec3(o*.6,o*.6,0.)))*.25;
}
float lightTone(vec3 p,vec3 n,float depth){
  float s=sunShadow(p,n,depth);
  return uAmb+uAmbSky*(n.y*.5+.5)+uSun*max(dot(n,uSunDir),0.)*s;
}
float h11(float n){return fract(sin(n*127.1)*43758.5453);}
float h21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
`;

const ROTQ = /* glsl */`vec3 rotq(vec4 q,vec3 v){return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);}`;

/* ------------------------------------------------------------------ standard objects */
export const stdVert = COMMON + /* glsl */`
in vec3 position; in vec3 normal; in vec4 color; in vec2 info; in vec2 uv;
uniform mat4 modelMatrix,viewMatrix,projectionMatrix; uniform float uTime; uniform vec4 uPeek; uniform float uPeekR;
#ifdef INST
in vec4 iA; in vec4 iQ; in vec4 iS; in vec4 iT;
${ROTQ}
#endif
out vec3 vW; out vec3 vN; out vec3 vHP; out vec3 vHN; out vec4 vC; out vec2 vUv; out float vD; flat out vec2 vI; flat out float vSeed;
void main(){
  vec3 p=position,n=normal; vC=color; vI=info; vSeed=0.;
#ifdef INST
  p*=iS.xyz; vHP=p; vHN=n;
  #ifdef SWAY
  // A tree between the camera and the player's mech ducks out of the picture.
  if(uPeekR>0.){ vec2 pa=iA.xz-uPeek.xy,ba=uPeek.zw-uPeek.xy; float t=clamp(dot(pa,ba)/max(dot(ba,ba),.01),0.,1.); p*=smoothstep(uPeekR*.75,uPeekR*1.15,length(pa-ba*t)); }
  float sw=sin(uTime*1.3+iA.w*40.+iA.x*.05)*.012*position.y*iS.y; 
  #endif
  p=rotq(iQ,p); n=normalize(rotq(iQ,n/max(iS.xyz,vec3(1e-3))));
  #ifdef SWAY
  p.x+=sw*iS.w; p.z+=sw*.6*iS.w;
  #endif
  p+=iA.xyz; vSeed=iA.w; vI.x=mod(info.x+floor(iA.w*197.),239.);
  // Vertices painted pure magenta take the instance tint.
  if(color.r>.98&&color.g<.02&&color.b>.98) vC.rgb=iT.rgb; else vC.rgb*=mix(vec3(1.),iT.rgb,iT.a);
#else
  vHP=p; vHN=n;
#endif
  vec4 w=modelMatrix*vec4(p,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*n); vUv=uv;
  vec4 v=viewMatrix*w; vD=-v.z; gl_Position=projectionMatrix*v;
#ifdef DECALBIAS
  gl_Position.z-=.00025*gl_Position.w;
#endif
}`;

export const stdFrag = COMMON + MRT_OUT + SURFACE_LIB + /* glsl */`
in vec3 vW; in vec3 vN; in vec3 vHP; in vec3 vHN; in vec4 vC; in vec2 vUv; in float vD; flat in vec2 vI; flat in float vSeed;
uniform sampler2D uAtlas; uniform float uDamage; uniform float uFlash; uniform float uSolid; uniform float uLayer; uniform float uLine; uniform float uNight; uniform float uTime;
void main(){
  if(vUv.x<-1.5) discard;
  vec3 N=normalize(vN); vec3 fn=normalize(cross(dFdx(vW),dFdy(vW)));
  if(dot(fn,cameraDir(vW))<0.) fn=-fn;
  if(dot(N,fn)<0.) N=-N;
  vec3 col=vC.rgb; float glow=vC.a;
#ifdef NIGHTGLOW
  glow*=uNight;
#endif
  float id=vI.x, line=vI.y*uLine;
  if(vUv.x>=0.){ vec4 t=texture(uAtlas,vUv); if(t.a<.35) discard; col=mix(col,t.rgb,t.a); line=0.; }
  vec2 uv=planar(vHP,vHN);
  vec2 h=strokes2(uv,vD,uLayer,.62+h11(vI.x)*.5-.25,h11(vI.x+vSeed*31.));
  float tone=lightTone(vW,N,vD);
  if(uDamage>0.){
    vec4 q=texture(uPaper,uv*.13+vI.x*.13); vec4 q2=texture(uPaper,uv*.41+.3);
    float s=smoothstep(1.02-uDamage*.95,1.12-uDamage*.95,q.g*.65+q2.b*.35);
    col=mix(col,vec3(.17,.15,.17),s*.82); tone*=1.-s*.35;
    float scr=step(.93-uDamage*.12,texture(uPaper,uv*vec2(.06,.6)+.7).b); col=mix(col,vec3(.72,.7,.68),scr*(1.-s)*step(.15,uDamage));
  }
  col=mix(col,vec3(1.,.96,.85),uFlash); tone=mix(tone,1.,uFlash);
  emitG(col,tone,N,id,line,vD,h,uSolid,glow);
}`.replace('void main(){', `uniform vec3 cameraPosition; vec3 cameraDir(vec3 p){return cameraPosition-p;}
void main(){`);

export const stdDepthVert = COMMON + /* glsl */`
in vec3 position; in vec2 uv; uniform mat4 modelMatrix,viewMatrix,projectionMatrix;
#ifdef INST
in vec4 iA; in vec4 iQ; in vec4 iS;
${ROTQ}
#endif
void main(){ vec3 p=position;
#ifdef INST
  p=rotq(iQ,p*iS.xyz)+iA.xyz;
#endif
  gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(p,1.); }`;
export const depthFrag = COMMON + /* glsl */`layout(location=0) out vec4 o; void main(){ o=vec4(1.); }`;

/* ------------------------------------------------------------------ terrain */
export const terrainVert = COMMON + /* glsl */`
in vec3 position; in vec3 normal; uniform mat4 modelMatrix,viewMatrix,projectionMatrix;
out vec3 vW; out vec3 vN; out float vD;
void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normal; vec4 v=viewMatrix*w; vD=-v.z; gl_Position=projectionMatrix*v; }`;
export const terrainFrag = COMMON + MRT_OUT + SURFACE_LIB + /* glsl */`
in vec3 vW; in vec3 vN; in float vD;
uniform sampler2D uGround; uniform float uSize; uniform vec3 uRoad; uniform vec3 uRock; uniform float uRockAt; uniform float uLayer; uniform float uSolid; uniform float uStrata; uniform float uDash;
void main(){
  vec3 N=normalize(vN);
  vec2 guv=vW.xz/uSize+.5;
  vec4 wob=texture(uPaper,vW.xz*.045);
  vec4 g=texture(uGround,guv);
  vec3 col=g.rgb; float id=3.; float layer=uLayer,solid=uSolid,line=.67;
  vec4 bl=texture(uPaper,vW.xz*.0061); vec4 b2=texture(uPaper,vW.xz*.0217+.37);
  col*=.86+.2*bl.g+.12*b2.g;
  col=mix(col,col*vec3(1.08,1.02,.8),smoothstep(.62,.8,b2.b)*.5*step(col.b,col.g*.86));
  float sd=(g.a*255.-128.)/8.+(wob.b-.5)*.55;   // metres from the road edge, negative inside
  bool inside=all(greaterThan(guv,vec2(0.)))&&all(lessThan(guv,vec2(1.)));
  if(inside&&sd<0.){ col=uRoad*(.93+.14*bl.g); id=9.; layer=3.; solid=.8; line=1.;
    if(uDash>0.){ float w=-sd; col=mix(col,uRoad*1.12,smoothstep(.35,.2,abs(w-1.1))*uDash); } }
  float rock=smoothstep(uRockAt+.06,uRockAt-.06,N.y+(wob.g-.5)*.12);
  if(rock>.5){ float y=vW.y+(bl.b-.5)*9.+(b2.b-.5)*3.; float band=y*uStrata; float fb=floor(band);
    col=uRock*(.82+.3*h11(fb*3.7)); id=20.+mod(fb,8.)*3.; layer=0.; solid=.95; line=.67; 
    }
  vec2 uv=planar(vW,rock>.5?N:vec3(0.,1.,0.));
  vec2 h=strokes2(uv,vD,layer,layer>2.5?.35:(layer>1.5?0.:.5),0.);
  float tone=lightTone(vW,N,vD);
  emitG(col,tone,N,id,line,vD,h,solid,0.);
}`;

/* ------------------------------------------------------------------ water */
export const waterFrag = COMMON + MRT_OUT + SURFACE_LIB + /* glsl */`
in vec3 vW; in vec3 vN; in float vD; uniform float uTime; uniform vec3 uWater; uniform float uIce;
void main(){
  vec2 w=vW.xz; float t=uTime*.35*(1.-uIce);
  float a=texture(uPaper,w*.012+vec2(t*.013,t*.02)).b, b=texture(uPaper,w*.031*vec2(1.,2.)-vec2(t*.03,0.)).a;
  float wave=a*.6+b*.4;
  vec3 col=mix(uWater,uWater*1.35+.06,smoothstep(.55,.75,wave)); col=mix(col,vec3(.93,.95,.93),smoothstep(.8,.86,wave)*(1.-uIce*.6));
  vec3 N=normalize(vec3((a-.5)*.25*(1.-uIce),1.,(b-.5)*.25*(1.-uIce)));
  vec2 h=strokes2(vW.xz*vec2(.8,1.7)+vec2(t*.4,0.),vD,3.,0.05,0.);
  emitG(col,lightTone(vW,N,vD)*.95+.05,vec3(0.,1.,0.),77.,.67,vD,h,.72,0.);
}`;

/* ------------------------------------------------------------------ building cells */
export const cellVert = COMMON + /* glsl */`
in vec3 position; in vec3 normal; in float face;
in vec4 iA;  // centre, seed
in vec4 iQ;  // rotation
in vec4 iS;  // size, style
in vec4 iT;  // wall colour, damage
in vec4 iU;  // trim colour, storey (0 = ground)
in vec4 iM;  // exterior face mask, door flag, column index parity, lit chance
uniform mat4 viewMatrix,projectionMatrix;
${ROTQ}
out vec3 vW; out vec3 vL; out vec3 vN; out vec3 vLN; out float vD; flat out vec4 vA; flat out vec4 vS; flat out vec4 vT; flat out vec4 vU; flat out vec4 vM; flat out float vExt; out vec3 vVL;
uniform vec3 cameraPosition;
void main(){
  vec3 p=position*iS.xyz; vL=p; vLN=normal; vN=rotq(iQ,normal); vW=rotq(iQ,p)+iA.xyz;
  vec4 inv=vec4(-iQ.xyz,iQ.w); vVL=rotq(inv,vW-cameraPosition);
  vA=iA; vS=iS; vT=iT; vU=iU; vM=iM; vExt=mod(floor(iM.x/exp2(face)),2.);
  vec4 v=viewMatrix*vec4(vW,1.); vD=-v.z; gl_Position=projectionMatrix*v;
}`;
export const cellDepthVert = COMMON + /* glsl */`
in vec3 position; in vec4 iA; in vec4 iQ; in vec4 iS; uniform mat4 viewMatrix,projectionMatrix;
${ROTQ}
void main(){ gl_Position=projectionMatrix*viewMatrix*vec4(rotq(iQ,position*iS.xyz)+iA.xyz,1.); }`;

export const cellFrag = COMMON + MRT_OUT + SURFACE_LIB + /* glsl */`
in vec3 vW; in vec3 vL; in vec3 vN; in vec3 vLN; in float vD; flat in vec4 vA; flat in vec4 vS; flat in vec4 vT; flat in vec4 vU; flat in vec4 vM; flat in float vExt; in vec3 vVL;
uniform float uNight; uniform float uTime; uniform float uSnow;
float box2(vec2 p,vec2 b){ vec2 d=abs(p)-b; return max(d.x,d.y); }
void main(){
  vec3 N=normalize(vN); float seed=vA.w; int style=int(vS.w+.5); float storey=floor(vU.w*255.+.5);
  vec3 wall=vT.rgb,trim=vU.rgb; float dmg=vT.a; vec3 col=wall; float id=30.+floor(seed*17.); float line=1.,glow=0.,toneK=1.; vec3 nrm=N; float solid=1.;
  vec3 sz=vS.xyz; vec3 al=abs(vLN); 
  // u,v: metres on the face (v from the floor), w: view ray in face space (z = into the wall)
  vec2 uv; vec2 hs; vec3 w; 
  if(al.x>.5){ uv=vec2(-vL.z*sign(vLN.x),vL.y); hs=vec2(sz.z,sz.y)*.5; w=vec3(-vVL.z*sign(vLN.x),vVL.y,-vVL.x*sign(vLN.x)); }
  else if(al.z>.5){ uv=vec2(vL.x*sign(vLN.z),vL.y); hs=vec2(sz.x,sz.y)*.5; w=vec3(vVL.x*sign(vLN.z),vVL.y,-vVL.z*sign(vLN.z)); }
  else { uv=vL.xz; hs=sz.xz*.5; w=vec3(vVL.x,vVL.z,-vVL.y*sign(vLN.y)); }
  w.xy/=max(w.z,.04);                      // offset per metre of depth
  float far=smoothstep(260.,520.,vD);
  vec4 pn=texture(uPaper,(vL.xy+vL.z)*.09+seed*7.);
  bool side=al.y<.5;
  if(side&&vExt>.5){
    float v=uv.y+hs.y, H=hs.y*2., W=hs.x*2.;
    float fseed=h21(vec2(seed*91.,al.x*3.+vLN.x+vLN.z*2.));
    // window layout per style
    vec2 wc=vec2(0.,1.75),wb=vec2(.62,.78); float rep=0.; float depthIn=.22; bool isDoor=false; float cols=2.; bool shutters=false; float arch=0.; bool panes=true; float sill=1.;
    if(style==0){ cols=2.; wb=vec2(.6,.82); wc.y=1.72; }
    else if(style==1){ cols=1.; wb=vec2(W*.40,1.02); wc.y=1.42; depthIn=.3; sill=0.; }                 // shop front
    else if(style==2){ cols=1.; wb=vec2(W*.44,.98); wc.y=1.72; sill=0.; depthIn=.12; }                 // office strip
    else if(style==3){ cols=1.; wb=vec2(.62,.62); wc.y=1.7; shutters=true; }                          // wooden house
    else if(style==4){ cols=1.; wb=vec2(.66,.78); wc.y=1.68; shutters=true; }                          // village house
    else if(style==5){ cols=2.; wb=vec2(W*.19,.85); wc.y=H*.62; }                                      // factory
    else if(style==6){ cols=2.; wb=vec2(.66,1.18); wc.y=H*.5; arch=.62; depthIn=.35; }                // town hall
    else if(style==7){ cols=0.; }
    else if(style==8){ cols=1.; wb=vec2(.55,1.25); wc.y=H*.55; arch=.55; depthIn=.4; }                // church
    else if(style==9){ cols=0.; }                                                                    // silo / plain metal
    float cw=cols>0.?W/cols:W; float ci=cols>0.?floor((uv.x+hs.x)/cw):0.; float cu=cols>0.?uv.x+hs.x-(ci+.5)*cw:uv.x;
    if(storey<.5&&vM.y>.5&&ci<.5&&style!=1&&style!=5){ isDoor=true; wb=vec2(.62,1.12); wc.y=1.14; depthIn=.25; arch=style==6||style==8?.6:0.; shutters=false; sill=0.; }
    vec2 q=vec2(cu,v-wc.y); 
    // wall surface
    if(style==3){ float pl=v/.42; col=wall*(.93+.12*h11(floor(pl)+seed*9.)); if(vD<130.) id+=mod(floor(pl),2.)*3.; else col*=.97; }
    else if(style==5||style==9){ float pl=(uv.x)/.55; col=wall*(.92+.13*step(.5,fract(pl))); if(vD<90.) id+=step(.5,fract(pl))*3.; }
    else if(style==0||style==4||style==6||style==8){
      // a few exposed bricks
      vec2 bk=vec2(uv.x/.5,v/.25); bk.x+=mod(floor(bk.y),2.)*.5; float patch_=texture(uPaper,(uv+vec2(seed*40.,storey*3.))*.03).g;
      if(patch_>.77&&vD<170.){ col=mix(wall,vec3(.78,.47,.36),.55)*(.9+.2*h21(floor(bk))); id+=5.+mod(floor(bk.x)+floor(bk.y)*2.,3.)*7.; line=.67; }
    }
    float band=style==9?.0:.3; if(v>H-band&&style!=3&&style!=4&&style!=5){ col=trim; id+=11.; if(v<H-band+.02) col*=.8; }
    if(storey<.5&&v<.55&&style!=1){ col=mix(wall*.7,vec3(.5,.48,.46),.5); id+=13.; }
    if(style==1&&v>H-.95){ col=trim; id+=11.+floor(seed*5.); }
    if(cols>0.&&(style==6||style==8)){ float pil=abs(abs(uv.x)-hs.x); if(pil<.22){ col=trim*.96; id+=17.; } }
    if(cols>0.){
      if(arch>0.&&q.y>wb.y-arch){ float r=length(vec2(q.x,q.y-(wb.y-arch))/vec2(1.,arch/wb.x)); q.x=r*sign(q.x+1e-5); q.y=wb.y-arch; }
      float d=box2(q,wb);
      if(shutters&&abs(q.y)<wb.y&&abs(q.x)>wb.x+.06&&abs(q.x)<wb.x+.62){ col=trim*.85; id+=19.+mod(floor((q.y+9.)/.28),2.)*2.; if(vD>70.) id=30.+floor(seed*17.)+19.; }
      if(sill>.5&&abs(q.x)<wb.x+.2&&q.y<-wb.y&&q.y>-wb.y-.2){ col=mix(trim,vec3(.93,.9,.84),.5); id+=23.; }
      if(d<.13&&d>=0.&&!isDoor){ col=mix(trim,vec3(.95,.92,.86),.55); id+=27.; }
      if(d<0.){
        vec2 qi=vec2(cu,v-wc.y)+w.xy*depthIn; vec2 qg=qi;
        if(arch>0.&&qi.y>wb.y-arch){ float r=length(vec2(qi.x,qi.y-(wb.y-arch))/vec2(1.,arch/wb.x)); qg.x=r*sign(qi.x+1e-5); qg.y=wb.y-arch; }
        float dg=box2(qg,wb); 
        if(dg>0.&&far<.5){ col=wall*.86; toneK=.62; id+=31.; }
        else if(isDoor){ col=mix(trim*.6,vec3(.45,.3,.2),.4); id+=37.; if(abs(abs(qi.x)-.02)<.025) id+=2.; if(length(qi-vec2(.42,-.1))<.06){ col=vec3(.9,.75,.3); id+=5.; } if(qi.y>.55){ col=vec3(.5,.62,.68); id+=3.; } }
        else {
          float ws=h21(vec2(ci+seed*53.,storey*7.+fseed*13.));
          col=mix(vec3(.42,.55,.66),vec3(.62,.75,.82),smoothstep(-.4,.5,qi.y+qi.x*.6)); id+=41.; toneK=.92;
          float refl=fract((qi.x+qi.y*.7)*.8+ws*3.); if(refl<.16) col=vec3(.86,.92,.94);
          if(ws>.45&&style!=1&&style!=5){ float cx=abs(qi.x)-(wb.x-.22-.12*ws); if(cx>0.){ col=mix(vec3(.93,.88,.8),vec3(.85,.5,.42),step(.8,ws)); id+=3.; } }
          float lit=step(1.-vM.w,h21(vec2(ws*17.,seed*3.+ci)))*uNight;
          if(lit>.5){ col=mix(vec3(1.,.86,.42),vec3(1.,.74,.32),ws); glow=.95; if(ws>.72&&abs(qi.x-.1)<.17&&qi.y<.1){ col=vec3(.35,.24,.2); glow=.4; id+=1.; } }
          vec2 bar=vec2(style==1?wb.x*.5:(style==2?wb.x/3.:wb.x),style==5?wb.y*.66:wb.y*2.); 
          float bx=abs(mod(qi.x+bar.x*.5,bar.x)-bar.x*.5), by=style==0||style==3||style==4||style==6?abs(qi.y-wb.y*.36):(style==5?abs(mod(qi.y+.28,.56)-.28):9.);
          float bwid=style==5?.035:.055; if((bx<bwid||by<bwid)&&far<.8){ col=mix(trim,vec3(.96,.94,.9),.7); id+=7.; glow=0.; }
          if(style==1&&qi.y<-wb.y+.55){ float gd=floor(qi.x*1.7); col=mix(col,vec3(h11(gd+seed*9.),h11(gd*2.+seed*5.),h11(gd*3.+seed))*.6+.3,.75); id+=mod(gd,3.); }
        }
      }
    }
    if(far>0.) line=mix(line,.34,far);
  } else if(!side&&vLN.y>.5&&vExt>.5){
    col=mix(vec3(.62,.6,.58),wall,.25); id+=51.; if(uSnow>.5){ col=vec3(.95,.96,.97); solid=.7; }
    if(style==5||style==9){ col=uSnow>.5?col:mix(wall*.8,vec3(.55,.55,.56),.4); }
  } else {
    // An opened room: look inside the cell.
    vec2 rim=hs-abs(uv); float e=min(rim.x,rim.y); float jag=.16+.34*texture(uPaper,uv*.23+seed*3.).b+.2*h21(floor(uv*3.)+seed);
    if(e<jag&&side){ vec2 bk=vec2(uv.x/.42,uv.y/.22); bk.x+=mod(floor(bk.y),2.)*.5; col=(style==3?vec3(.68,.5,.33):(style==5||style==9?vec3(.6,.6,.6):vec3(.74,.45,.36)))*(.82+.3*h21(floor(bk)+seed)); id+=61.+mod(floor(bk.x)+floor(bk.y)*2.,3.)*7.; toneK=.85; }
    else if(side){
      float D=min(al.x>.5?sz.x:sz.z,5.); vec3 paperC=mix(vec3(.86,.74,.55),vec3(.55,.68,.62),h11(seed*13.)); paperC=mix(paperC,vec3(.82,.6,.58),step(.7,h11(seed*29.)));
      float tx=((w.x>0.?hs.x:-hs.x)-uv.x)/(abs(w.x)<1e-4?1e-4:w.x), ty=((w.y>0.?hs.y:-hs.y)-uv.y)/(abs(w.y)<1e-4?1e-4:w.y);
      float t=min(min(tx,ty),D); vec3 hp=vec3(uv+w.xy*t,t);
      if(t==D){ col=paperC*(.9+.12*step(.5,fract(hp.x*1.6))); id+=71.; if(abs(hp.x-.8)<.5&&hp.y<hs.y*.4){ col=vec3(.5,.34,.24); id+=2.; } if(box2(hp.xy-vec2(-1.2,.2),vec2(.5,.38))<0.){ col=mix(vec3(.4,.5,.6),vec3(.8,.6,.3),h11(seed*5.)); id+=4.; } toneK=.62; }
      else if(ty<tx){ if(w.y<0.){ col=vec3(.66,.48,.32)*(.9+.2*h11(floor(hp.x*2.))); id+=73.; toneK=.8; nrm=vec3(0.,1.,0.);} else { col=vec3(.88,.85,.78); id+=74.; toneK=.5; } }
      else { col=paperC*.85; id+=75.; toneK=.68; }
      toneK*=1.-.09*t;
    } else { col=vec3(.66,.52,.38)*(.88+.2*h11(floor(uv.x*2.)+seed)); id+=73.+mod(floor(uv.x*1.2),2.)*2.; if(e<jag){ col=vec3(.7,.44,.36); id+=61.; } if(vLN.y<0.) toneK=.6; }
  }
  if(dmg>.02){ vec4 c1=texture(uPaper,(uv+seed*9.)*.16); vec4 c2=texture(uPaper,(uv+seed*5.)*.5);
    float s=smoothstep(1.0-dmg*.8,1.12-dmg*.8,c1.g*.6+c2.b*.4); col=mix(col,vec3(.24,.21,.22),s*.8); glow*=1.-s;
    float cr=abs(c1.b-.5)+abs(c2.a-.5)*.25; if(cr<.02*dmg*1.6){ col=vec3(.2,.17,.18); } }
  vec2 huv=planar(vL+vec3(seed*3.,0.,0.),vLN);
  vec2 h=strokes2(huv,vD,0.,side?1.05+.2*h11(seed*7.):.55,seed);
  float tone=lightTone(vW,N,vD)*toneK;
  emitG(col,tone,nrm,id,line,vD,h,solid,glow);
}`;

/* ------------------------------------------------------------------ particles (opaque, cut out of strokes) */
export const partVert = COMMON + /* glsl */`
in vec3 position; in vec4 iA; /* centre, size */ in vec4 iB; /* kind, life 0..1, seed, rotation */ in vec4 iC; /* colour, stretch */ in vec4 iV; /* velocity, line */
uniform mat4 viewMatrix,projectionMatrix; uniform vec3 cameraPosition; 
out vec2 vP; out vec3 vW; out float vD; flat out vec4 vB; flat out vec4 vC; flat out float vLine; flat out vec3 vR; flat out vec3 vU; flat out float vSz;
void main(){
  vec3 right=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
  float c=cos(iB.w),s=sin(iB.w); vec3 r=right*c+up*s,u=up*c-right*s;
  vec2 p=position.xy; vP=p; float sz=iA.w;
  if(iC.w>0.&&dot(iV.xyz,iV.xyz)>1e-6){ // stretched along the velocity
    vec3 f=normalize(cameraPosition-iA.xyz); u=normalize(iV.xyz); r=normalize(cross(u,f)+1e-5); vW=iA.xyz+r*p.x*sz+u*p.y*sz*iC.w; }
  else if(iB.x>4.5&&iB.x<5.5){ vW=iA.xyz+vec3(p.x*sz,0.,p.y*sz); r=vec3(1.,0.,0.); u=vec3(0.,0.,1.); }
  else vW=iA.xyz+(r*p.x+u*p.y)*sz;
  vB=iB; vC=iC; vLine=iV.w; vR=r; vU=u; vSz=sz;
  vec4 v=viewMatrix*vec4(vW,1.); vD=-v.z; gl_Position=projectionMatrix*v;
}`;
export const partFrag = COMMON + MRT_OUT + SURFACE_LIB + /* glsl */`
in vec2 vP; in vec3 vW; in float vD; flat in vec4 vB; flat in vec4 vC; flat in float vLine; flat in vec3 vR; flat in vec3 vU; flat in float vSz;
uniform vec3 cameraPosition;
void main(){
  if(vD<.6) discard;
  int kind=int(vB.x+.5); float life=vB.y,seed=vB.z; float r=length(vP),a=atan(vP.y,vP.x);
  vec3 col=vC.rgb; float glow=0.,line=vLine,tone; vec3 F=normalize(cameraPosition-vW);
  vec2 sc=vP*max(vSz,.4); vec2 h=strokes2(sc+seed*17.,vD,1.,seed*6.,seed);
  vec3 N=normalize(F*sqrt(max(0.,1.-r*r*.9))+vR*vP.x+vU*vP.y);
  float id=100.+floor(seed*140.); float solid=1.;
  if(kind==0||kind==3){ // smoke / dust puff
    float lobes=.80+.10*sin(a*5.+seed*40.)+.07*sin(a*9.-seed*70.)+.05*(h.x-.5);
    if(r>lobes) discard;
    float fade=smoothstep(.42,1.,life); 
    if(kind==3) fade=.25+.75*smoothstep(.1,1.,life);
    if(h.x<fade*1.04-.02||(kind==3&&r>lobes*(.72+.3*h.y))) discard;
    tone=uAmb+.12+uAmbSky*(N.y*.5+.5)+uSun*max(dot(N,uSunDir),0.); line*=step(life,.34);
    if(kind==3){ solid=.7; tone=mix(tone,.85*(uAmb+uAmbSky+uSun*.8),.5); }
  } else if(kind==1){ // flame
    float sp=.62+.30*abs(sin(a*3.5+seed*30.+life*3.))*(.6+.4*sin(a*8.+seed*11.)); sp*=1.-.25*smoothstep(.5,1.,life);
    if(r>sp) discard; if(h.x<smoothstep(.55,1.,life)) discard;
    float k=r/sp+life*.55+(h.y-.5)*.28; col=k<.42?vec3(1.,.95,.62):(k<.72?vec3(1.,.77,.2):(k<1.?vec3(.96,.5,.13):vec3(.82,.24,.12))); 
    id+=k<.42?1.:(k<.72?2.:(k<1.?3.:4.)); glow=1.; tone=1.; line=.67;
  } else if(kind==2){ // spark or streak
    if(abs(vP.x)>.5*(1.-abs(vP.y))) discard; glow=1.; tone=1.; line=0.; col=mix(vec3(1.,.95,.7),col,abs(vP.x)*2.);
  } else if(kind==4){ // chip
    if(max(abs(vP.x)*1.2,abs(vP.y))>.62+.2*sin(a*3.+seed*20.)) discard; tone=lightTone(vW,normalize(F+vec3(0.,.6,0.)),vD); line=.67;
  } else if(kind==5){ // shock ring on the ground
    float w=.16*(1.-life); if(abs(r-.86)>w||h.x<life) discard; tone=.9; line=0.; solid=.7;
  } else if(kind==6){ // electric spark blob
    float sp=.35+.6*pow(abs(sin(a*4.5+seed*50.+life*30.)),4.); if(r>sp) discard; col=r<.3?vec3(1.):mix(vec3(.55,.8,1.),col,r); glow=1.; tone=1.; id+=r<.3?1.:0.; line=1.;
  } else { // snow flake / fleck
    if(r>.8) discard; tone=1.; line=.34; glow=.4;
  }
  emitG(col,tone,N,id,line,vD,h,solid,glow);
}`;

/** Beams: ribbons between two points. */
export const beamVert = COMMON + /* glsl */`
in vec3 position; in vec4 iA; in vec4 iB; in vec4 iC; /* colour, kind */ in vec4 iV; /* seed, life, -, - */
uniform mat4 viewMatrix,projectionMatrix; uniform vec3 cameraPosition;
out vec2 vP; out vec3 vW; out float vD; flat out vec4 vC; flat out vec4 vV; flat out float vLen;
void main(){
  vec3 a=iA.xyz,b=iB.xyz; vec3 d=b-a; float t=position.y*.5+.5; vec3 c=mix(a,b,t); vec3 f=cameraPosition-c;
  vec3 r=normalize(cross(d,f)+1e-6); float w=mix(iA.w,iB.w,t); float pxw=length(f)*.0011; w=max(w,pxw);
  vW=c+r*position.x*w; vP=position.xy; vLen=length(d); vC=iC; vV=iV;
  vec4 v=viewMatrix*vec4(vW,1.); vD=-v.z; gl_Position=projectionMatrix*v;
}`;
export const beamFrag = COMMON + MRT_OUT + SURFACE_LIB + /* glsl */`
in vec2 vP; in vec3 vW; in float vD; flat in vec4 vC; flat in vec4 vV; flat in float vLen; uniform float uTime;
void main(){
  int kind=int(vC.w+.5); float m=(vP.y*.5+.5)*vLen; float seed=vV.x,life=vV.y;
  if(kind==3){ // searchlight cone: sparse strokes only
    vec4 q=texture(uPaper,vec2(vP.x*.35+seed,m*.0035)); float h=texture(uHatch,vec3(m*.012+seed,vP.x*.42,0.)).r;
    float k=(1.-abs(vP.x))*(1.-smoothstep(.3,1.,vP.y*.5+.5))*.5; if(h>k) discard;
    emitG(vec3(1.,.93,.62),1.,vec3(0.,1.,0.),200.,0.,vD,vec2(.5),.8,1.); return; }
  if(kind==2){ if(abs(vP.x)>.96) discard; float h=vP.x*.5+.5; emitG(vC.rgb*(.72+.5*h),1.,vec3(0.,1.,0.),214.,1.,vD,vec2(.5),1.,0.); return; }
  float n=texture(uPaper,vec2(m*.05+seed*3.,seed+floor(uTime*24.)*.137)).b;
  float edge=.62+.38*n; if(abs(vP.x)>edge) discard;
  float brk=texture(uHatch,vec3(m*.02+seed,vP.x*.03+seed,0.)).r; if(brk<life*1.05) discard;
  vec3 col=abs(vP.x)<edge*.36?mix(vC.rgb,vec3(1.,.98,.9),.86):vC.rgb; 
  emitG(col,1.,vec3(0.,1.,0.),210.+(abs(vP.x)<edge*.36?3.:0.),kind==1?0.:.67,vD,vec2(n,.5),1.,1.);
}`;

/* ------------------------------------------------------------------ full-screen passes */
export const fsVert = COMMON + /* glsl */`in vec3 position; out vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`;

export const aoFrag = COMMON + /* glsl */`
in vec2 vUv; layout(location=0) out vec4 o; uniform sampler2D tN; uniform vec2 uS; uniform vec2 uTanF; uniform vec2 uOff; uniform mat3 uViewRot; uniform float uFrame;
vec3 octDec(vec2 e){ vec3 n=vec3(e,1.-abs(e.x)-abs(e.y)); float t=max(-n.z,0.); n.x+=n.x>=0.?-t:t; n.y+=n.y>=0.?-t:t; return normalize(n); }
vec3 vpos(vec2 uv,float d){ return vec3((uv*2.-1.+uOff)*uTanF*d,-d); }
void main(){
  vec4 g=texture(tN,vUv*uS); float d=g.a; if(d<=0.||d>420.){ o=vec4(1.); return; }
  vec3 n=uViewRot*octDec(g.xy); vec3 p=vpos(vUv,d);
  float R=mix(1.3,4.,smoothstep(15.,160.,d)); float occ=0.; vec2 ip=floor(gl_FragCoord.xy); 
  float ph=fract(52.9829189*fract(dot(ip,vec2(.06711056,.00583715))))*6.2831;
  for(int i=0;i<9;i++){ float fi=float(i); float a=ph+fi*2.399963; float r=R*sqrt((fi+.6)/9.);
    vec2 q=vUv+vec2(cos(a),sin(a))*r/(d*uTanF*2.); if(q.x<0.||q.y<0.||q.x>1.||q.y>1.) continue;
    float dq=texture(tN,q*uS).a; if(dq<=0.) continue; vec3 v=vpos(q,dq)-p; float l=dot(v,v);
    occ+=max(0.,dot(v,n)-.03*(1.+d*.02))/(l/R+.18*R)*step(l,R*R*5.); }
  o=vec4(clamp(1.-occ*.42,0.,1.));
}`;

export const MAX_LIGHTS = 14;

export const compositeFrag = COMMON + /* glsl */`
in vec2 vUv; layout(location=0) out vec4 o;
uniform sampler2D tC,tN,tH,tAO,uPaper; uniform sampler2DArray uHatch;
uniform vec2 uRes; uniform vec2 uS; uniform float uK;  // uK: pixels per reference pixel
uniform float uTime,uBoil,uNight,uFog,uFogMax,uPx,uAO,uEdge,uWarm,uZoomed; uniform vec3 uFogCol,uShade,uTint,uSkyTop,uSkyLow,uCloud; uniform float uCloudAmt; uniform vec3 uSunDir; uniform float uSunDisc;
uniform mat3 uCamRot; uniform vec2 uTanF; uniform vec2 uOff; uniform vec3 uCam; uniform float uSnowfall; uniform float uDim; uniform float uHurt; uniform float uGrid;
uniform int uLN; uniform vec4 uLP[${MAX_LIGHTS}]; uniform vec4 uLC[${MAX_LIGHTS}]; uniform vec4 uLD[${MAX_LIGHTS}];
const vec3 PAPER=vec3(.965,.932,.858); const vec3 INK=vec3(.155,.135,.165);
vec3 octDec(vec2 e){ vec3 n=vec3(e,1.-abs(e.x)-abs(e.y)); float t=max(-n.z,0.); n.x+=n.x>=0.?-t:t; n.y+=n.y>=0.?-t:t; return normalize(n); }
float h21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
vec4 gn(vec2 uv){ return texelFetch(tN,ivec2(clamp(uv,vec2(0.),vec2(.9999))*uS*vec2(textureSize(tN,0))),0); }

/** Strength of the outline at uv: x = silhouettes, y = creases and part borders. */
vec2 edgeAt(vec2 uv,vec2 r){
  vec4 c=gn(uv),a=gn(uv+vec2(r.x,r.y)),b=gn(uv-vec2(r.x,r.y)),e=gn(uv+vec2(-r.x,r.y)),f=gn(uv+vec2(r.x,-r.y));
  float far=900.; float dc=c.a>0.?c.a:far,da=a.a>0.?a.a:far,db=b.a>0.?b.a:far,de=e.a>0.?e.a:far,df=f.a>0.?f.a:far;
  float mn=min(dc,min(min(da,db),min(de,df)));
  float lap=max(abs(1./da+1./db-2./dc),abs(1./de+1./df-2./dc))*mn;
  float sil=smoothstep(.035,.13,lap);
  vec4 ids=floor(vec4(a.b,b.b,e.b,f.b)*.25),lw=mod(vec4(a.b,b.b,e.b,f.b),4.); float ic=floor(c.b*.25),lc=mod(c.b,4.);
  float idE=max(ids.x!=ids.y?1.:0.,ids.z!=ids.w?1.:0.)*.5+.5*max(ic!=ids.x||ic!=ids.y?1.:0.,ic!=ids.z||ic!=ids.w?1.:0.);
  float w=max(lc,max(max(lw.x,lw.y),max(lw.z,lw.w)))/3.; float wmin=min(lc,min(min(lw.x,lw.y),min(lw.z,lw.w)))/3.;
  float wn=(dc<=mn?lc:da<=mn?lw.x:db<=mn?lw.y:de<=mn?lw.z:lw.w)/3.; // the front object owns the outline
  vec2 n1=a.xy-b.xy,n2=e.xy-f.xy; float nr=smoothstep(.22,.75,max(dot(n1,n1),dot(n2,n2))*1.6);
  float fade=1.-smoothstep(90.,620.,mn);
  return vec2(sil*wn*(.35+.65*fade),max(idE*.95,nr*.7)*(w*.5+wmin*.5)*step(.01,wn)*fade*(1.-smoothstep(200.,420.,mn)*.6));
}

vec3 skyColor(vec3 d,vec2 rp,out float cov,out float lineS){
  float el=asin(clamp(d.y,-1.,1.)),az=atan(d.x,d.z); float s=max(1.,floor(6.2831853/(470.*uPx)))/6.2831853;
  vec2 q=vec2(az,el)*s; float h=texture(uHatch,vec3(rot(.42)*q,0.)).r, h2=texture(uHatch,vec3(rot(-.3)*q*1.7,0.)).g; 
  vec3 c=mix(uSkyLow,uSkyTop,smoothstep(-.02,.75,el)); 
  vec2 cq=vec2(az*.95493,el*1.9); float t=uTime*.0016; 
  cq.y+=uCloudAmt*7.; cq.x+=floor(uCloudAmt*31.)*1.7; float n=texture(uPaper,cq*.166667+vec2(t,0.)).g*.55+texture(uPaper,cq*.5+vec2(t*2.,.3)).b*.3+texture(uPaper,cq*1.166667+vec2(t*2.,.7)).b*.15;
  float n2=texture(uPaper,(cq+vec2(0.,.05))*.166667+vec2(t,0.)).g*.55+texture(uPaper,(cq+vec2(0.,.05))*.5+vec2(t*2.,.3)).b*.3+texture(uPaper,(cq+vec2(0.,.05))*1.166667+vec2(t*2.,.7)).b*.15;
  float th=1.-uCloudAmt; float cl=smoothstep(th,th+.03,n); float under=smoothstep(0.,.10,n2-n+.02);
  cov=mix(.62,.92,uNight); cov*=smoothstep(-.25,.1,el)*.35+.65; 
  float str=smoothstep(cov+.28,cov-.28,h); vec3 r=mix(PAPER,c,.30+.62*str*cov+.08*h2);
  if(cl>0.){ vec3 cc=mix(uCloud,uCloud*mix(vec3(.80,.82,.88),vec3(.72,.7,.85),uNight),smoothstep(.62,.38,h)*smoothstep(.1,.9,under+.12)); r=mix(r,cc,cl); }
  float fw=max(fwidth(n),.0016); lineS=smoothstep(1.9,.7,abs(n-th-.012)/fw)*.5*step(.02,el)*smoothstep(.0004,.0012,fwidth(n)/max(uPx*900.,.2));
  float sd=acos(clamp(dot(d,uSunDir),-1.,1.)); float R=mix(.062,.075,uNight); 
  if(uSunDisc>0.){ float wob=(texture(uPaper,cq*.8).b-.5)*.006; float a=atan(dot(d,normalize(cross(uSunDir,vec3(0.,1.,0.)))),d.y-uSunDir.y);
    if(uNight<.5){ float ray=smoothstep(.55,.9,sin(a*18.+sin(a*5.)*.8))*smoothstep(R*2.5,R*1.5,sd)*step(R*1.25,sd); r=mix(r,vec3(1.,.82,.36),ray*.65*uSunDisc); r=mix(r,vec3(1.,.9,.6),smoothstep(R*6.,R,sd)*.5*uSunDisc); }
    else r=mix(r,vec3(.98,.94,.78),smoothstep(R*4.5,R,sd)*.35);
    if(sd<R+wob){ r=uNight<.5?mix(vec3(1.,.86,.34),vec3(1.,.96,.72),h):mix(vec3(.99,.96,.84),vec3(.9,.86,.72),smoothstep(.55,.7,texture(uPaper,d.xy*5.).g)); }
    lineS=max(lineS*smoothstep(R*.9,R*1.1,sd),smoothstep(.006,.002,abs(sd-R-wob))*.7*uSunDisc); }
  if(uNight>.5&&el>.03&&cl<.5){ vec2 g=vec2(az*14.,el*14.),gi=floor(g); float st=h21(gi); if(st>.86){ vec2 f=fract(g)-.5-(vec2(h21(gi+3.),h21(gi+7.))-.5)*.6; float m=min(abs(f.x)+abs(f.y)*5.,abs(f.y)+abs(f.x)*5.); r=mix(r,vec3(1.,.97,.82),smoothstep(.09,.05,m)); } }
  return r;
}

void main(){
  vec2 px=gl_FragCoord.xy, rp=px/uK; vec2 t1=1./uRes;
  vec4 pap=texture(uPaper,rp/512.); vec4 pap2=texture(uPaper,rp/233.+.31); float grain=pap.r;
  vec4 wob=texture(uPaper,rp/760.+uBoil*vec2(.37,.61)); vec4 wobF=texture(uPaper,rp/190.+uBoil*vec2(.17,.41));
  // paper with a hand-ruled grid
  vec3 paper=PAPER*(.985+.03*(grain-.5))*(.985+.03*texture(uPaper,rp/1400.).g);
  vec2 gp=rp+(texture(uPaper,rp/900.).ba-.5)*1.6; vec2 gd=abs(mod(gp+13.,26.)-13.); float gl=smoothstep(1.15,.45,min(gd.x,gd.y))*(.65+.5*(pap.g-.3)); 
  paper=mix(paper,vec3(.55,.71,.86),clamp(gl,0.,1.)*.55*uGrid);

  // slightly shaky hand: colour and line art wander independently
  vec2 uvF=vUv+(wob.ba-.5)*2.4*uK*t1; 
  vec2 guv=clamp(uvF,vec2(.0005),vec2(.9995))*uS; vec4 N4=gn(uvF); float depth=N4.a;
  vec3 ray=uCamRot*vec3((uvF*2.-1.+uOff)*uTanF,-1.); vec3 rd=normalize(ray);
  vec3 col; float cover=1.; float skyLine=0.; float lineFade=1.;
  float fog=depth>0.?uFogMax*(1.-exp(-pow(depth/uFog,1.6))):0.;
  vec3 sky=vec3(0.); float skyCov;
  if(depth<=0.||fog>.02) sky=skyColor(rd,rp,skyCov,skyLine);
  if(depth<=0.){ col=sky; cover=.72; if(uFogMax>.985&&uSnowfall>.4){ col=mix(col,uFogCol,.7); skyLine*=.1; } }
  else {
    vec4 C=texture(tC,guv),H=texture(tH,guv); vec3 n=octDec(N4.xy); float glow=H.a; float tone=C.a; vec3 alb=C.rgb; float solid=H.b;
    float ao=1.; if(uAO>.5){ vec2 a1=t1*uK*1.6; ao=(texture(tAO,uvF+a1*vec2(1.,.5)).r+texture(tAO,uvF+a1*vec2(-.5,1.)).r+texture(tAO,uvF+a1*vec2(-1.,-.5)).r+texture(tAO,uvF+a1*vec2(.5,-1.)).r)*.25; tone*=mix(.42,1.,ao); }
    vec3 lt=vec3(0.); 
    if(uLN>0){ vec3 P=uCam+ray*depth; for(int i=0;i<uLN;i++){ vec3 L=uLP[i].xyz-P; float l=length(L); float R=uLP[i].w; if(l>R) continue; L/=l;
        float k=1.-l/R; k*=k; float nl=.25+.75*max(dot(n,L),0.); if(uLD[i].w>-1.5){ float c=dot(-L,uLD[i].xyz); k*=smoothstep(uLD[i].w,uLD[i].w+.02,c)*1.6; nl=.55+.45*max(dot(n,L),0.); }
        k*=nl*uLC[i].a; tone+=k; lt+=uLC[i].rgb*k; } }
    tone=clamp(mix(tone,1.,glow),0.,1.);
    alb*=mix(uTint,vec3(1.),max(glow,min(1.,dot(lt,vec3(.4)))));
    float ltA=clamp(dot(lt,vec3(.33))*1.1,0.,.55); alb=mix(alb,alb*.55+lt/max(max(lt.r,max(lt.g,lt.b)),.001)*.48,ltA*(1.-glow));
    float hA=H.r,hB=H.g; float q=1.-tone; float calm=1.-smoothstep(120.,700.,depth)*.65;
    hA=mix(.5,hA,calm); hB=mix(.5,hB,calm);
    // smooth burnished shading ...
    float deep=smoothstep(.08,1.,q); col=alb*mix(vec3(1.),uShade*1.18+.06,deep*.62);
    // ... pigment that is thinner between the strokes ...
    vec3 lite=mix(col,PAPER*mix(vec3(1.),uTint,.7)*mix(1.,.42,uNight*(1.-glow)),mix(.50,.27,solid)*(1.-deep*.55));
    float press=hA*.62+grain*.38; col=mix(col,lite,smoothstep(.42,.95,press)*mix(1.,.8,solid));
    col*=1.-.13*smoothstep(.42,.05,press);
    // ... then directional hatching and cross-hatching in the shade
    float c1=smoothstep(.16,.72,q)*.95,c2=smoothstep(.46,.95,q)*.9; float g2=(grain-.5)*.22;
    float sA=smoothstep(-.13,.13,c1-hA+g2),sB=smoothstep(-.12,.12,c2-hB+g2); 
    vec3 sh=uShade; col*=mix(vec3(1.),mix(sh,vec3(1.),.36),sA*.50*calm); col*=mix(vec3(1.),mix(sh,vec3(1.),.22),sB*.50*calm);
    // bright rims stay almost paper white
    col=mix(col,min(vec3(1.),col*1.10+.035),smoothstep(.86,1.,tone)*(1.-glow)*.9);
    col=mix(col,alb*(.92+.16*(hA-.5)),glow*.85);
    cover=mix(.62,1.,solid); float thin=smoothstep(.55,1.,press)*(1.-solid)*(1.-deep*.6); col=mix(col,paper*mix(vec3(1.),uTint,.8)*mix(1.,.5,uNight),thin*.62);
    float fk=fog*(1.-glow*.45); vec3 fc=mix(uFogCol,sky,.35); col=mix(col,fc,clamp(fk+(hA-.5)*.16*fk*(1.-fk)*4.,0.,1.)); lineFade=1.-fk; skyLine=0.;
  }
  // outlines: two loose passes of the pencil
  float lw=uK*mix(1.05,1.25,smoothstep(1.,2.,uK)); 
  vec2 wa=(wob.ab-.5)*3.0+(wobF.ba-.5)*1.5,wb=(wob.ba-.5)*-4.2+(wobF.rg-.5)*vec2(0.,1.6);
  vec2 e1=edgeAt(vUv+wa*uK*t1,lw*t1),e2=edgeAt(vUv+wb*uK*t1,lw*.8*t1);
  float pr=.62+.55*pap2.g; float L1=clamp(e1.x*1.15+e1.y*.86,0.,1.),L2=clamp(e2.x*.8+e2.y*.42,0.,1.);
  float ink=max(L1,L2*.62)*pr; ink*=smoothstep(-.12,.42,ink*1.25-grain*.55+.12); ink=max(ink*lineFade,skyLine*(.5+.6*grain));
  vec3 inkC=mix(INK,INK*vec3(.7,.75,1.25),uNight); 
  col=mix(col,inkC,clamp(ink,0.,1.)*.93);

  // snow or sand in the air, drawn as short dashes
  if(uSnowfall>0.){ for(int i=0;i<3;i++){ float fi=float(i),sc=mix(46.,120.,fi/2.); vec2 v=rp+vec2(uTime*(420.+fi*190.),uTime*(250.+fi*150.))*mix(1.,.8,uSnowfall)+uCam.xz*0.; v=rot(-.45)*v; vec2 c=floor(v/vec2(sc*1.6,sc*.5)),f=fract(v/vec2(sc*1.6,sc*.5))-.5; float r=h21(c+fi*31.);
      if(r<uSnowfall*.42){ f.y+=(h21(c+5.)-.5)*.6; float d=abs(f.y)*sc*.5-(.8+fi*.55); float m=smoothstep(.9,-.6,d)*smoothstep(.42,.25,abs(f.x)+.1*h21(c)); col=mix(col,vec3(.985,.985,.98),m*.9); } } }
  if(uHurt>0.){ float d2=min(min(rp.x,uRes.x/uK-rp.x),min(rp.y,uRes.y/uK-rp.y)); float hs=texture(uHatch,vec3(rot(.7)*rp/470.,0.)).g; col=mix(col,vec3(.83,.16,.13),smoothstep(-.1,.1,uHurt*smoothstep(210.,20.,d2)-hs)*.6); }
  // paper tooth everywhere and grid ghosting through thin pigment
  col*=1.+(grain-.5)*.085; col=mix(col,col*mix(vec3(1.),vec3(.80,.89,.98),.9),gl*(1.-cover)*.9*uGrid);
  if(uDim>0.){ float hs=texture(uHatch,vec3(rot(.6)*rp/470.,0.)).r; col=mix(col,paper,uDim*(.72+.28*smoothstep(.2,.8,hs))); }
  // ragged, unfinished border
  vec2 R=uRes/uK; float d=min(min(rp.x,R.x-rp.x),min(rp.y,R.y-rp.y)); vec2 cd=min(rp,R-rp); d-=18.*smoothstep(150.,0.,length(cd));
  float hs=texture(uHatch,vec3(rot(.72)*rp/vec2(620.,470.),0.)).r,hs2=texture(uHatch,vec3(rot(.60)*rp/470.+.4,0.)).g; float lo=texture(uPaper,rp/1100.+.2).b;
  float cv=(d-4.-lo*30.)/34.*uEdge+(1.-uEdge)*2.; float m=smoothstep(-.10,.10,cv-hs); float m2=smoothstep(-.08,.08,cv+.42-hs2)*.55;
  float dep=max(m,m2*(1.-m)); dep*=1.-.35*smoothstep(.35,1.,grain)*(1.-smoothstep(.6,1.6,cv)); col=mix(paper,col,clamp(dep,0.,1.));
  o=vec4(col,1.);
}`;
