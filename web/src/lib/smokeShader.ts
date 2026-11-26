// Shared with VillageScene.svelte, which compiles this same source off-screen
// as a warm-up (so the GL driver's shader cache is already primed by the time
// SmokeBg's own Phaser.Game boots it in a fresh WebGL context).
export const SMOKE_FRAG = `
precision highp float;
uniform vec2  resolution;
uniform float time;
// 0 = original density (every existing caller that doesn't set this
// uniform keeps the byte-identical look); higher = the coverage mask
// clears more easily (denser, more-often-visible fog) — a per-instance
// knob set via SmokeBg's own \`density\` prop, NOT a global tuning change.
uniform float density;

float hash(vec2 p){
  p = fract(p*vec2(123.34,456.21));
  p += dot(p,p+45.32);
  return fract(p.x*p.y);
}
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p);
  vec2 u=f*f*(3.0-2.0*f);
  float a=hash(i), b=hash(i+vec2(1.,0.));
  float c=hash(i+vec2(0.,1.)), d=hash(i+vec2(1.,1.));
  return mix(mix(a,b,u.x),mix(c,d,u.x),u.y);
}
float fbm(vec2 p){
  float v=0.0, amp=0.5;
  for(int i=0;i<6;i++){ v+=amp*noise(p); p*=2.0; amp*=0.5; }
  return v;
}

void main(){
  vec2 uv = gl_FragCoord.xy/resolution.xy;
  uv.y = 1.0 - uv.y;
  vec2 p = uv * vec2(resolution.x/resolution.y, 1.0);

  float t = time;

  vec2 FLOW = vec2(0.15, -0.022);
  vec2 sp = p*3.0 + FLOW*t;
  vec2 warp = vec2(fbm(sp + vec2(0.0, t*0.12)),
                   fbm(sp + vec2(5.2,1.3) - t*0.10));
  float detail = fbm(sp + 2.2*warp);

  float mA = smoothstep(0.35 - density*0.18, 0.80 - density*0.12, fbm(p*1.1 + vec2( t*0.065, -t*0.020) + 3.0));
  float mB = smoothstep(0.35 - density*0.18, 0.85 - density*0.12, fbm(p*0.8 + vec2(-t*0.035,  t*0.050) + 20.0));
  float coverage = mA * mB;

  float intensity = 1.3 + density*0.5;
  float smoke = clamp(detail*1.5, 0.0, 1.0) * coverage * intensity;

  vec3 base   = vec3(0.03,0.03,0.04);
  vec3 smokeC = vec3(0.58,0.60,0.64);
  vec3 col = base + smokeC * smoke;

  gl_FragColor = vec4(col, 1.0);
}
`;
