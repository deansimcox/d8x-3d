import {useMemo,useRef} from 'react';
import {useFrame} from '@react-three/fiber';
import {Color,MathUtils,Vector2,Vector3,type Mesh} from 'three';
import {useExperience} from '../store';
import {useReducedMotion} from './motion';
import {mountainSummit} from './terrain';

const vertex=`
  varying vec2 screen;
  void main(){
    screen=uv;
    gl_Position=vec4(position.xy,0.,1.);
  }
`;

const fragment=`
  varying vec2 screen;
  uniform vec2 center;
  uniform vec2 extent;
  uniform vec2 viewport;
  uniform vec2 beaconPosition;
  uniform float time;
  uniform float opening;
  uniform vec3 light;
  uniform vec3 shade;
  uniform vec3 beacon;

  float hash(vec2 p){
    return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);
  }
  float noise(vec2 p){
    vec2 cell=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(cell),hash(cell+vec2(1,0)),f.x),
      mix(hash(cell+vec2(0,1)),hash(cell+vec2(1,1)),f.x),f.y);
  }
  float bank(vec2 p){
    float shape=noise(p*3.2)*.27+noise(p*7.1+4.)*.1;
    return 1.-smoothstep(.62,1.16,length(p)+shape-.18);
  }
  void main(){
    vec2 p=(screen-center)/extent;
    float windward=smoothstep(0.,.92,opening);
    float leeward=smoothstep(.12,1.,opening);
    float a=bank(p+vec2(.35+windward*1.34,-.05-windward*.28)+vec2(sin(time*.45)*.1,0.));
    float b=bank(p*vec2(.92,1.12)-vec2(.34+leeward*1.62,.04+leeward*.52)+vec2(0.,cos(time*.38)*.08));
    a*=1.-smoothstep(.27,.94,opening);
    b*=1.-smoothstep(.39,1.,opening);
    float cover=1.-(1.-a)*(1.-b);
    float folds=noise(p*3.1+vec2(time*.09,5.))*.7+noise(p*6.3-2.)*.3;
    float lightness=smoothstep(-.5,.78,p.y*.55+folds-.2);
    vec3 color=mix(shade,light,.24+lightness*.76);
    float cloudAlpha=cover*.66;

    vec2 q=(screen-beaconPosition)*viewport;
    float radius=length(q);
    float halo=(1.-smoothstep(6.,34.,radius))*.32;
    float orbit=1.-smoothstep(.65,1.65,abs(radius-17.));
    float angle=time*2.1;
    float spark=1.-smoothstep(2.7,4.2,length(q-17.*vec2(cos(angle),sin(angle))));
    float star=1.-smoothstep(6.,8.,abs(q.x)+abs(q.y)*.68);
    float beaconAlpha=max(max(halo,orbit*.52),max(spark,star))*(1.-smoothstep(0.,.42,opening));
    vec3 beaconColor=mix(light,beacon,max(spark,star));
    float alpha=beaconAlpha+cloudAlpha*(1.-beaconAlpha);
    vec3 combined=(beaconColor*beaconAlpha+color*cloudAlpha*(1.-beaconAlpha))/max(alpha,.001);
    gl_FragColor=vec4(combined,alpha);
    #include <colorspace_fragment>
  }
`;

export function LoadingClouds(){
  const mesh=useRef<Mesh>(null);
  const releaseTime=useRef<number|null>(null);
  const reduced=useReducedMotion();
  const uniforms=useMemo(()=>({
    center:{value:new Vector2(.5,.5)},extent:{value:new Vector2(.5,.4)},
    viewport:{value:new Vector2(1,1)},
    beaconPosition:{value:new Vector2(.5,.75)},
    time:{value:0},opening:{value:0},
    light:{value:new Color('#fff6e4')},shade:{value:new Color('#b7c7c7')},
    beacon:{value:new Color('#694b35')},
  }),[]);
  const projected=useMemo(()=>new Vector3(),[]);

  useFrame(({camera,clock,size},delta)=>{
    if(!mesh.current)return;
    const {ready,mode}=useExperience.getState();
    if(ready){
      releaseTime.current??=clock.elapsedTime;
      uniforms.opening.value=reduced?1:Math.min(1,(clock.elapsedTime-releaseTime.current)/1.5);
    }else{
      releaseTime.current=null;
      uniforms.opening.value=0;
    }
    mesh.current.visible=uniforms.opening.value<1;
    if(!mesh.current.visible)return;
    // A delayed frame pauses the orbit briefly instead of jumping it ahead.
    uniforms.time.value=reduced?0:uniforms.time.value+Math.min(delta,.05);
    uniforms.viewport.value.set(size.width,size.height);
    camera.updateMatrixWorld();
    const wide=mode==='welcome'||mode==='overview';
    if(wide){
      projected.set(0,4,0).project(camera);
      uniforms.center.value.set(MathUtils.clamp((projected.x+1)/2,.2,.8),MathUtils.clamp((projected.y+1)/2,.32,.75));
    }
    const portrait=size.width<size.height;
    uniforms.extent.value.set(portrait?.47:.34,wide?(portrait?.15:.22):.38);
    projected.copy(mountainSummit).project(camera);
    if(wide&&Math.abs(projected.x)<.94&&Math.abs(projected.y)<.92){
      uniforms.beaconPosition.value.set((projected.x+1)/2,Math.min(.94,(projected.y+1)/2+23/size.height));
    }else{
      uniforms.beaconPosition.value.set(uniforms.center.value.x,Math.min(.88,uniforms.center.value.y+uniforms.extent.value.y*.93));
    }
  });

  return <mesh ref={mesh} renderOrder={100} frustumCulled={false}>
    <planeGeometry args={[2,2]}/>
    <shaderMaterial uniforms={uniforms} vertexShader={vertex} fragmentShader={fragment} transparent depthTest={false} depthWrite={false}/>
  </mesh>;
}
