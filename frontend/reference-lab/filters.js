// Local procedural source, with the filters evaluated in a fragment shader.
const vertex=`#version 300 es
void main(){
 vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 gl_Position=vec4(p*2.-1.,0.,1.);
}`
const fragment=`#version 300 es
precision highp float;
uniform int mode;
uniform float t;
uniform vec2 center;
out vec4 pixel;
float hash(vec2 p){return fract(sin(dot(p,vec2(45.32,23.14)))*1637.9);}
float noise(vec2 p){
 vec2 a=floor(p),b=fract(p);b=b*b*(3.-2.*b);
 return mix(mix(hash(a),hash(a+vec2(1,0)),b.x),mix(hash(a+vec2(0,1)),hash(a+1.),b.x),b.y);
}
vec3 sky(vec2 p){
 vec3 col=mix(vec3(.97,.48,.37),vec3(.13,.26,.6),p.y);
 col=mix(col,vec3(1.,.83,.48),1.-smoothstep(.12,.123,length((p-vec2(.38,.62))*vec2(2,1))));
 if(p.y<.38+.09*sin(p.x*12.+t))col=vec3(.09,.47,.53);
 if(p.y<.18+.06*cos(p.x*14.))col=vec3(.06,.19,.3);
 return col;
}
vec3 blur(vec2 p,float r){
 vec3 v=vec3(0);
 for(int i=0;i<24;i++){float a=float(i)*2.4;v+=sky(p+vec2(cos(a)*.5,sin(a))*r*sqrt(float(i)/24.));}
 return v/24.;
}
vec3 rainbow(float a){return .52+.43*cos(a+vec3(0,2,4));}
void main(){
 vec2 uv=gl_FragCoord.xy/vec2(640,320);
 vec2 p=(uv-center)*vec2(2,1);
 float d=length(p),a=atan(p.y,p.x),s=sin(d*42.-t);
 float f=noise(p*5.+t*.3);
 vec3 v=sky(uv);
 if(mode==1)v=blur(uv,.09*smoothstep(.1,.6,d));
 if(mode==2)v=sky(uv+vec2(f,noise(p*10.-t))*.11);
 if(mode==3)v=blur(uv,.09*smoothstep(.28,.5,max(abs(uv.x-.5),abs(uv.y-.5))));
 if(mode==4){float l=dot(v,vec3(.3,.58,.12));v=mix(vec3(.08,.15,.2),vec3(1.,.84,.57),step(hash(floor(gl_FragCoord.xy/3.)),l));}
 if(mode==5)v=sky(uv+vec2(.023*sin(uv.x*125.+t),0))*(.86+.14*cos(uv.x*125.+t));
 if(mode==6)v=vec3(noise(p*28.+t)*.45+noise(p*8.+t)*.55);
 if(mode==7)v=vec3(.7,.84,1.)*(.15+.85*abs(sin(f*10.+p.y*4.)));
 if(mode==8)v=rainbow(uv.y*14.+sin(uv.x*9.+t)*3.);
 if(mode==9)v=rainbow(sin(p.x*5.+t)+cos(p.y*11.-t)+sin(d*6.+t)*3.);
 if(mode==10&&d<.36)v=sky(uv-p*(.25+.12*s))+.25*pow(d/.36,8.);
 if(mode==11)v=blur(uv,.14*pow(1.-uv.y,2.));
 if(mode==12)v=rainbow(a*3.+t)*pow(abs(cos(6.*a+t)),3.)*exp(-d*2.);
 if(mode==13)v+=rainbow(d*10.+t)*blur(uv,.15)*.5;
 if(mode==14)v=vec3(.75,.65,.57)*(.35+f*.5+noise(p*18.+f+t*.12)*.45);
 if(mode==15)v=mix(vec3(.03,.15,.24),vec3(.9,.85,.72),smoothstep(.25,.38,d+noise(10.*p+t*.4)*.28-t*.055));
 if(mode==16)v=sky(uv+p*.16*s);
 if(mode==17)v=mix(vec3(.37,.07,.49),vec3(1.,.45,.72),.5+.5*sin(8.*d+t+f));
 if(mode==18)v=rainbow(12.*(p.x*cos(t)+p.y*sin(t)));
 if(mode==19)v=mix(vec3(.98,.4,.21),vec3(.11,.09,.34),clamp(uv.y+f*.35,0.,1.));
 if(mode==20)v=vec3(.95,.9,.79)*(.85+.12*hash(gl_FragCoord.xy)+.06*f);
 if(mode==21)v=vec3(1.,.69,.33)*(.6+.35*sin(24.*p.y+f*5.+t));
 if(mode==22)v=vec3(.85,.63,.44)*(.73+.22*sin(gl_FragCoord.x*1.2+t)*cos(gl_FragCoord.y*1.3));
 if(mode==23)v=vec3(sky(uv+.028*sin(t)).r,v.g,sky(uv-.028*sin(t)).b);
 if(mode==24){
  float nearest=2.;
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
   vec2 cell=floor(p*7.)+vec2(x,y);
   vec2 site=cell+.5+.35*sin(t+vec2(hash(cell),hash(cell+1.))*6.);
   nearest=min(nearest,length(site-p*7.));
  }
  v=rainbow(nearest*3.+t*.3)*(.5+nearest);
 }
 pixel=vec4(v,1.);
}`

export function renderer(canvas){
 const gl=canvas.getContext('webgl2',{preserveDrawingBuffer:true})
 if(!gl)return null
 const program=gl.createProgram()
 for(const [kind,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
   const shader=gl.createShader(kind)
   gl.shaderSource(shader,src)
   gl.compileShader(shader)
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
   gl.attachShader(program,shader)
   gl.deleteShader(shader)
 }
 gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
 gl.useProgram(program)
 const uniform=name=>gl.getUniformLocation(program,name)
 const mode=uniform('mode'),time=uniform('t'),point=uniform('center')
 return {
   paint(n,t,x,y){
    gl.uniform1i(mode,n)
    gl.uniform1f(time,t*6.28)
    gl.uniform2f(point,x/640,1-y/320)
    gl.drawArrays(gl.TRIANGLES,0,3)
   },
   dispose(){gl.deleteProgram(program);gl.getExtension('WEBGL_lose_context')?.loseContext()}
 }
}
