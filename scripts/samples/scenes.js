/* The scenes. Each `glsl` defines vec3 render(vec2 uv): one noisy sample of the light arriving at
 * image position uv (x and y from -1 to 1, y up). */

const COMMON = `
precision highp float; precision highp int;
uniform vec2 uRes; uniform int uFrame; out vec4 outColor;
const float PI = 3.14159265;
uint S;
float R(){ S = S * 747796405u + 2891336453u; uint w = ((S >> ((S >> 28) + 4u)) ^ S) * 277803737u; w = (w >> 22) ^ w; return float(w) * 2.3283064e-10; }
vec2 R2(){ float a = R(); return vec2(a, R()); }
float h21(vec2 p){ uvec2 q = uvec2(ivec2(floor(p))) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; n ^= n >> 15; n *= 2246822519u; n ^= n >> 13; return float(n) * 2.3283064e-10; }
vec2 h22(vec2 p){ return vec2(h21(p), h21(p + 91.)); }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
// Value noise with its slope: x = value, yz = derivative.
vec3 noised(vec2 p){
  vec2 i = floor(p), f = p - i;
  vec2 u = f * f * f * (f * (f * 6. - 15.) + 10.), du = 30. * f * f * (f * (f - 2.) + 1.);
  float a = h21(i), b = h21(i + vec2(1, 0)), c = h21(i + vec2(0, 1)), d = h21(i + vec2(1, 1));
  float k1 = b - a, k2 = c - a, k4 = a - b - c + d;
  return vec3(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y, du * (vec2(k1, k2) + k4 * u.yx));
}
float noise(vec2 p){ return noised(p).x; }
const mat2 M2 = mat2(.8, -.6, .6, .8);
float fbm(vec2 p, int n){ float a = 0., w = .5; for (int i = 0; i < n; i++) { a += w * noise(p); p = M2 * p * 2.03; w *= .5; } return a; }
float noise3(vec3 p){ float i = floor(p.z), f = p.z - i; f = f * f * (3. - 2. * f); return mix(noise(p.xy + i * vec2(37., 17.)), noise(p.xy + (i + 1.) * vec2(37., 17.)), f); }
vec3 cosDir(vec3 n){ float a = 2. * PI * R(), z = 2. * R() - 1.; return normalize(n + vec3(sqrt(1. - z * z) * vec2(cos(a), sin(a)), z) * .999); }
vec3 coneDir(vec3 d, float r){ vec3 u = normalize(cross(d, abs(d.y) < .9 ? vec3(0, 1, 0) : vec3(1, 0, 0))), v = cross(u, d); float a = 2. * PI * R(), q = sqrt(R()) * r; return normalize(d + u * cos(a) * q + v * sin(a) * q); }
// Sunlit air (single scattering, metres; the sun comes from direction sd).
const vec3 BR = vec3(5.8e-6, 13.5e-6, 33.1e-6); const float BM = 21e-6;
vec2 shell(vec3 o, vec3 d, float r){ float b = dot(o, d), c = dot(o, o) - r * r, h = b * b - c; if (h < 0.) return vec2(1e9, -1e9); h = sqrt(h); return vec2(-b - h, -b + h); }
vec3 sunThrough(vec3 p, vec3 sd){
  float L = shell(p, sd, 6420e3).y / 6., t = 0.; vec2 od = vec2(0.);
  for (int i = 0; i < 6; i++) { float h = length(p + sd * (t + .5 * L)) - 6360e3; od += exp(-max(h, 0.) / vec2(7994., 1200.)) * L; t += L; }
  return exp(-(BR * od.x + BM * 1.1 * od.y));
}
vec3 sky(vec3 rd, vec3 sd){
  vec3 o = vec3(0., 6361e3, 0.); rd.y = max(rd.y, .002); rd = normalize(rd);
  float L = shell(o, rd, 6420e3).y / 14., t = R() * L; float mu = dot(rd, sd);
  float pr = 3. / (16. * PI) * (1. + mu * mu), g = .76, pm = 3. / (8. * PI) * ((1. - g * g) * (1. + mu * mu)) / ((2. + g * g) * pow(1. + g * g - 2. * g * mu, 1.5));
  vec2 od = vec2(0.); vec3 r = vec3(0.), m = vec3(0.);
  for (int i = 0; i < 14; i++) {
    vec3 p = o + rd * t; float h = length(p) - 6360e3; vec2 d = exp(-h / vec2(7994., 1200.)) * L; od += d;
    vec3 a = exp(-(BR * od.x + BM * 1.1 * od.y)) * sunThrough(p, sd); r += a * d.x; m += a * d.y; t += L;
  }
  return 20. * (r * BR * pr + m * BM * pm);
}
`;

const MAIN = `
void main(){
  uvec2 q = uvec2(gl_FragCoord.xy);
  S = q.x * 1973u + q.y * 9277u + uint(uFrame) * 26699u + 1u; S ^= S >> 13; S *= 1540483477u; S ^= S >> 15; R();
  vec2 uv = (gl_FragCoord.xy - .5 + R2()) / uRes * 2. - 1.;
  vec3 c = render(uv);
  if (any(isnan(c)) || any(isinf(c))) c = vec3(0.);
  outColor = vec4(min(c, vec3(40.)), 1.);
}`;

/** A bare heightfield landscape: needs float H(vec2), and gives march / normal / shadow. */
const LAND = `
float march(vec3 ro, vec3 rd, float t0, float t1, float k){
  float t = t0;
  for (int i = 0; i < 260; i++) { vec3 p = ro + rd * t; float h = p.y - H(p.xz); if (h < .0006 * t || t > t1) break; t += k * h; }
  return t > t1 ? -1. : t;
}
vec3 normal(vec2 p, float e){ return normalize(vec3(H(p - vec2(e, 0)) - H(p + vec2(e, 0)), 2. * e, H(p - vec2(0, e)) - H(p + vec2(0, e)))); }
float open(vec3 p, vec3 d, float far){ float t = 2. + 6. * R(); for (int i = 0; i < 60; i++) { vec3 q = p + d * t; float h = q.y - H(q.xz); if (h < 0.) return 0.; t += max(1.5, h * .7); if (t > far) break; } return 1.; }
`;

const SCENES = {
  /** First light on snowy peaks above a still lake. */
  mountains: {
    spp: 220,
    grade: { exposure: 0.52, bloom: 0.08, vignette: 0.3, sat: 1.12, shadow: [-0.004, 0.0, 0.03], light: [0.02, -0.012, 0.01] },
    glsl: `
float H(vec2 x){
  vec2 p = x * .00042 + vec2(3.1, 1.7); float a = 0., b = 1.; vec2 d = vec2(0.);
  for (int i = 0; i < 10; i++) { vec3 n = noised(p); d += n.yz * (i < 8 ? 1. : .6); a += b * n.x / (1. + dot(d, d) * .9); b *= .48; p = M2 * p * 2.02; }
  float far = smoothstep(900., 5200., x.y + sqrt(x.x * x.x + 90000.) * .55);
  float walls = smoothstep(500., 2600., sqrt((x.x + 120.) * (x.x + 120.) + 160000.)) * .5;
  return a * 1650. * max(far, walls) - 210. * (1. - max(far, walls * .8)) - 90.;
}
${LAND}
const vec3 SD = normalize(vec3(-.86, .1, -.12));
vec3 land(vec3 p, vec3 rd, float t){
  vec3 n = normal(p.xz, max(1.2, t * .0011));
  float f = fbm(p.xz * .013, 5), s = fbm(p.xz * .0021 + 7., 4);
  vec3 rock = mix(vec3(.085, .078, .075), vec3(.21, .19, .175), f) * (.7 + .6 * noise(vec2(p.y * .06, f * 6.)));
  vec3 wood = mix(vec3(.012, .022, .012), vec3(.045, .06, .025), noise(p.xz * .09) * f * 1.6);
  vec3 alb = mix(rock, wood, smoothstep(.52, .74, n.y) * smoothstep(620., 260., p.y + (s - .5) * 380.));
  float snow = smoothstep(430., 760., p.y + (s - .5) * 520. + n.y * 180.) * smoothstep(.42, .66, n.y + (f - .5) * .3);
  alb = mix(alb, vec3(.82, .86, .93), snow);
  vec3 l = coneDir(SD, .012), sun = sunThrough(vec3(0., 6360e3 + 900., 0.), SD) * 26.;
  vec3 c = alb * sun * max(dot(n, l), 0.) * open(p + n * 2., l, 9000.) / PI * 3.;
  vec3 a = cosDir(n); a.y = abs(a.y);
  c += alb * mix(sky(a, SD) * 3.2, alb * .5 * sky(vec3(0., 1., 0.), SD), 1. - open(p + n * 2., a, 1400.));
  return c;
}
vec3 air(vec3 c, vec3 rd, float t){ vec3 T = exp(-t * vec3(2.1e-5, 3.7e-5, 6.6e-5)); return c * T + sky(normalize(vec3(rd.x, .05, rd.z)), SD) * 1.6 * (1. - T); }
vec3 view(vec3 ro, vec3 rd){ float t = march(ro, rd, 5., 26000., .42); if (t < 0.) return sky(rd, SD) * 2.; vec3 p = ro + rd * t; return air(land(p, rd, t), rd, t); }
vec3 render(vec2 uv){
  vec3 ro = vec3(0., 46., -300.), rd = normalize(vec3(uv.x * .52, uv.y * .52 + .1, 1.));
  float w = rd.y < 0. ? -ro.y / rd.y : 1e9, t = march(ro, rd, 5., min(w, 26000.), .42);
  if (t > 0. && t < w) { vec3 p = ro + rd * t; return air(land(p, rd, t), rd, t); }
  if (w > 1e8) return sky(rd, SD) * 2.;
  vec3 p = ro + rd * w; vec2 q = p.xz * vec2(.05, .11);
  vec2 g = (noised(q).yz + .6 * noised(q * 2.7).yz) * .0045 * smoothstep(.2, .75, fbm(p.xz * vec2(.002, .006), 3) * 1.5);
  vec3 n = normalize(vec3(-g.x, 1., -g.y * 1.4)), r = reflect(rd, n); r.y = abs(r.y) + .001;
  float fr = .02 + .98 * pow(1. - max(dot(-rd, n), 0.), 5.);
  return air(mix(vec3(.006, .02, .026), view(p + vec3(0., .5, 0.), r), clamp(fr * 1.5 + .12, 0., .95)), rd, w);
}`,
  },

  /** Someone walking the crest of a dune at the end of the day. */
  dunes: {
    spp: 160,
    grade: { exposure: 0.27, bloom: 0.06, vignette: 0.32, sat: 1.1, shadow: [0, 0, 0.03], light: [0.02, -0.01, 0.0] },
    glsl: `
float ridgeLine(float z){ return 26. * sin(z * .011 + .6) + 9. * sin(z * .027); }
float H(vec2 x){
  float d = x.x - ridgeLine(x.y) - 6.;
  float crest = 46. - (d < 0. ? -d * .36 : d * .62); crest += 9. * sin(x.y * .009 + 1.);
  float far = 0.; vec2 p = x * .0052 + 3.; p += .5 * vec2(fbm(p * .7, 2), fbm(p * .7 + 9., 2));
  far = pow(1. - abs(2. * noise(p) - 1.), 1.6) * 34. + pow(1. - abs(2. * noise(p * 2.1 + 4.) - 1.), 1.5) * 9. - 16.;
  float k = 9., m = clamp(.5 + .5 * (crest - far) / k, 0., 1.);
  return mix(far, crest, m) + k * m * (1. - m) * .4;
}
${LAND}
const vec3 SD = normalize(vec3(-.9, .17, .28));
float seg(vec3 p, vec3 a, vec3 b, float r){ vec3 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0., 1.)) - r; }
vec3 walker(){ float z = 62.; float x = ridgeLine(z) + 6.; return vec3(x, H(vec2(x, z)) - .15, z); }
float body(vec3 p){
  float d = seg(p, vec3(.02, .95, 0.), vec3(-.12, .05, .22), .1);
  d = min(d, seg(p, vec3(.02, .95, 0.), vec3(.16, .05, -.24), .1));
  d = min(d, seg(p, vec3(0., 1., 0.), vec3(0., 1.45, .04), .19));
  d = min(d, seg(p, vec3(.0, 1.2, -.24), vec3(0., 1.48, -.22), .17));
  d = min(d, seg(p, vec3(-.22, 1.45, .04), vec3(-.32, .95, .16), .06));
  d = min(d, seg(p, vec3(.22, 1.45, .04), vec3(.3, .95, -.06), .06));
  return min(d, length(p - vec3(0., 1.74, .07)) - .125);
}
vec3 render(vec2 uv){
  vec3 wp = walker(), ro = vec3(6., 50.5, 0.), ta = wp + vec3(-3.6, 1.6, 0.); vec3 w = normalize(ta - ro), u = normalize(cross(vec3(0., 1., 0.), w)), v = cross(w, u);
  vec3 rd = normalize(w + (uv.x * u + uv.y * v) * .235);
  float t = march(ro, rd, 2., 4200., .5), b = 1e9;
  { float s = distance(ro, wp) - 4.; for (int i = 0; i < 50; i++) { float d = body((ro + rd * s - wp) / 1.12) * 1.12; if (d < .004) { b = s; break; } s += d; if (d > 12.) break; } }
  vec3 bg = sky(normalize(rd + vec3(0., .02, 0.)), SD) * 1.5;
  vec3 sun = sunThrough(vec3(0., 6360e3 + 700., 0.), SD) * 17.;
  if (b < 1e8 && (t < 0. || b < t)) {
    vec3 p = (ro + rd * b - wp) / 1.12; vec2 e = vec2(.004, 0.);
    vec3 n = normalize(vec3(body(p + e.xyy) - body(p - e.xyy), body(p + e.yxy) - body(p - e.yxy), body(p + e.yyx) - body(p - e.yyx)));
    vec3 alb = p.y > 1. && p.z < -.1 ? vec3(.3, .06, .03) : p.y > 1.62 ? vec3(.06, .04, .03) : p.y > .98 ? vec3(.05, .07, .1) : vec3(.05, .045, .04);
    return alb * (sun * max(dot(n, SD), 0.) + sky(vec3(0., 1., 0.), SD) * 3. * (.6 + .4 * n.y) + vec3(.35, .2, .1) * max(-n.y + .3, 0.));
  }
  if (t < 0.) return bg;
  vec3 p = ro + rd * t, n = normal(p.xz, max(.06, t * .0006));
  float warp = fbm(p.xz * .22, 3) * 5.; vec2 dir = vec2(.86, .5);
  float fade = exp(-t * .008), ph = dot(p.xz, dir) * 7. + warp;
  n = normalize(n + vec3(dir.x, 0., dir.y) * cos(ph) * .2 * fade + vec3(noise(p.xz * 40.) - .5, 0., noise(p.xz * 40. + 9.) - .5) * .12 * fade);
  // Footprints along the crest.
  float along = p.z / .78, side = mod(floor(along), 2.) * 2. - 1.; vec2 fp = vec2((p.x - ridgeLine(p.z) - 6. - side * .16) / .13, (fract(along) - .5) / .22);
  float foot = p.z < 62.4 ? smoothstep(1.3, .6, length(fp)) : 0.;
  vec3 alb = mix(vec3(.62, .29, .135), vec3(.74, .385, .205), fbm(p.xz * .12, 4)) * (1. - .5 * foot);
  vec3 l = coneDir(SD, .012); float sh = open(p + n * .12, l, 420.);
  { vec3 q = p + vec3(0., .05, 0.); float s = .1; for (int i = 0; i < 34; i++) { float d = body((q + l * s - wp) / 1.12) * 1.12; if (d < .01) { sh = 0.; break; } s += max(d, .03); if (s > 26.) break; } }
  vec3 c = alb * (sun * max(dot(n, l), 0.) * sh + sky(cosDir(n), SD) * 2.4 + alb * .4);
  float T = exp(-t * .00034); return mix(bg * .92 + vec3(.05, .02, 0.), c, T);
}`,
  },

  /** Downtown at blue hour, seen from a rooftop. */
  city: {
    spp: 260,
    grade: { exposure: 1.3, bloom: 0.2, vignette: 0.4, sat: 1.1, shadow: [0, 0.004, 0.022] },
    glsl: `
const float CELL = 62.;
float tall(vec2 c){
  float h = h21(c + 5.), d = length((c - vec2(3., 17.)) * vec2(1.1, .62));
  float core = exp(-d * d * .018), hh = 16. + 34. * h21(c + 11.) + core * (60. + 270. * h * h * h);
  return h21(c + 77.) < .07 ? 0. : hh;
}
vec2 box(vec3 ro, vec3 rd, vec3 c, vec3 b, out vec3 n){
  vec3 m = 1. / rd, k = abs(m) * b, a = -m * (ro - c), t1 = a - k, t2 = a + k;
  float tn = max(max(t1.x, t1.y), t1.z), tf = min(min(t2.x, t2.y), t2.z); n = vec3(0.);
  if (tn > tf || tf < 0.) return vec2(-1.);
  n = -sign(rd) * step(t1.yzx, t1.xyz) * step(t1.zxy, t1.xyz); return vec2(tn, tf);
}
vec3 dusk(vec3 d){
  float y = max(d.y, 0.), side = .5 + .5 * d.x;
  vec3 c = mix(vec3(.62, .27, .16) * (.6 + .8 * side), vec3(.13, .14, .27), smoothstep(0., .16, y));
  c = mix(c, vec3(.018, .035, .105), smoothstep(.1, .52, y));
  float cl = fbm(vec2(d.x / (y + .12) * 1.4, 1. / (y + .12)) * 1.1, 5);
  return c * (1. - .35 * smoothstep(.45, .7, cl)) + vec3(.16, .06, .05) * smoothstep(.5, .75, cl) * smoothstep(.4, .02, y);
}
vec3 street(vec3 p, vec2 q){
  // q: position inside the cell, streets run along its edges.
  vec2 e = min(q, CELL - q); vec3 c = vec3(0.);
  vec2 lamp = abs(fract(p.xz / 31. + .25) - .5) * 31.; float l = min(length(vec2(e.x - 5.5, lamp.y)), length(vec2(e.y - 5.5, lamp.x)));
  c += vec3(1., .47, .14) * (.95 * exp(-l * .3) + 9. * exp(-l * l * 2.));
  for (int a = 0; a < 2; a++) {
    float across = a == 0 ? q.x : q.y, along = a == 0 ? p.z : p.x, road = a == 0 ? floor(p.x / CELL + .5) : floor(p.z / CELL + .5);
    across = across > CELL * .5 ? across - CELL : across;
    if (abs(across) > 5.) continue;
    float lane = sign(across), id = floor(along / 9.), r = h21(vec2(id, road * 7. + lane + float(a) * 31.));
    if (r > .62) continue;
    float d = length(vec2(abs(across) - 2.4, (fract(along / 9.) - .5) * 9.));
    c += (lane > 0. ? vec3(1., .93, .78) * 1.5 : vec3(1., .06, .03) * 1.1) * (3.5 * exp(-d * d * 2.2) + .12 * exp(-d * .7));
  }
  return c + vec3(.012, .012, .016);
}
vec3 facade(vec3 p, vec3 n, vec3 rd, vec2 c, float h, vec3 lo){
  float kind = h21(c + 31.), along = abs(n.x) > .5 ? p.z : p.x;
  float fh = kind < .5 ? 2.7 : 3.2, ww = kind < .35 ? 1.3 : kind < .7 ? 2. : 1.;
  vec2 g = vec2(along / ww, p.y / fh), id = floor(g), f = fract(g);
  float busy = .08 + .36 * h21(c + 53.), floorLit = step(h21(vec2(id.y, c.x * 13. + c.y)), .1);
  float r = h21(id + c * 131. + n.xz * 17.), on = step(r, max(busy, floorLit * .9));
  float glass = step(.12, f.x) * step(f.x, .88) * step(.22, f.y) * step(f.y, .9);
  if (kind > .7) glass = step(.05, f.x) * step(.12, f.y);
  float tone = h21(id * 3. + c * 7.);
  vec3 lit = mix(vec3(1., .62, .3), vec3(1., .86, .66), tone); if (kind > .62) lit = mix(lit, vec3(.72, .86, 1.), .6);
  float hh = h21(id + 9. + c); lit *= (.12 + 1.25 * hh * hh) * (.55 + .45 * noise(vec2(along * 1.7, p.y * 1.3)));
  vec3 wall = mix(vec3(.05, .045, .045), vec3(.11, .095, .085), h21(c + 3.)) * (.7 + .5 * noise(vec2(along, p.y) * .4));
  vec3 rr = reflect(rd, n); float fr = .06 + .94 * pow(1. - abs(dot(rd, n)), 5.);
  vec3 col = wall * (vec3(.1, .13, .24) * 1.6 + vec3(1., .46, .15) * 1.9 * exp(-p.y * .085) * .7);
  col = mix(col, dusk(rr) * fr * 1.5 + on * lit * 1.05, glass);
  return col;
}
vec3 render(vec2 uv){
  vec3 ro = vec3(26., 196., -310.), w = normalize(vec3(150., 118., 700.) - ro), u = normalize(cross(vec3(0., 1., 0.), w)), v = cross(w, u);
  vec3 rd = normalize(w + (uv.x * u + uv.y * v) * .44);
  vec3 bg = dusk(rd), col = bg; float hit = 1e9;
  vec2 c = floor(ro.xz / CELL), st = sign(rd.xz), dl = abs(CELL / rd.xz), sd = ((c + max(st, 0.)) * CELL - ro.xz) / rd.xz;
  float tg = rd.y < 0. ? -ro.y / rd.y : 1e9;
  for (int i = 0; i < 150; i++) {
    float h = tall(c), exitT = min(sd.x, sd.y);
    if (h > 0.) {
      vec3 n, n2; vec2 mid = (c + .5) * CELL + (h22(c) - .5) * 6.; vec2 half2 = vec2(17.) + 5. * h22(c + 40.);
      vec2 b = box(ro, rd, vec3(mid.x, h * .5, mid.y), vec3(half2.x, h * .5, half2.y), n);
      // Taller buildings step back near the top.
      if (h > 90.) { vec2 b2 = box(ro, rd, vec3(mid.x, h * .58, mid.y), vec3(half2.x * .66, h * .58, half2.y * .66), n2); if (b2.x > 0. && (b.x < 0. || b2.x < b.x)) { b = b2; n = n2; } }
      if (b.x > 0. && b.x < tg) {
        hit = b.x; vec3 p = ro + rd * hit;
        if (n.y > .5) { col = vec3(.02, .022, .032) + vec3(.03, .035, .06) * noise(p.xz * .3); float m = length(p.xz - mid); if (h > 120.) col += vec3(1., .05, .03) * 9. * exp(-m * m * .5); }
        else col = facade(p, n, rd, c, h, ro);
        break;
      }
    }
    if (exitT > tg) { hit = tg; vec3 p = ro + rd * tg; col = street(p, p.xz - floor(p.xz / CELL) * CELL); break; }
    if (sd.x < sd.y) { sd.x += dl.x; c.x += st.x; } else { sd.y += dl.y; c.y += st.y; }
    if (exitT > 7000.) break;
  }
  if (hit < 1e8) { float T = exp(-hit * .00034); col = mix(mix(vec3(.30, .15, .12), vec3(.13, .10, .16), .5) * .75, col, T); }
  return col;
}`,
  },

  /** A bottle on a stone plinth, with the shadow of a palm leaf on the wall. */
  studio: {
    spp: 420,
    grade: { exposure: 0.56, bloom: 0.05, vignette: 0.26, sat: 1.1 },
    glsl: `
const vec3 SD = normalize(vec3(-.62, .62, -.5)); const vec3 SUN = vec3(5.4, 4.5, 3.5);
int ID; bool glassOff;
float rbox(vec3 p, vec3 b, float r){ vec3 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
float cyl(vec3 p, float r, float h, float k){ vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h) + k; return min(max(d.x, d.y), 0.) + length(max(d, 0.)) - k; }
void put(inout float d, float e, int id){ if (e < d) { d = e; ID = id; } }
vec3 turn(vec3 p){ p.xz = rot(-.42) * p.xz; return p; }
float map(vec3 p){
  float d = 1e9; ID = 0;
  // Floor that curves up into the wall.
  vec2 q = vec2(p.y, 3.4 - p.z); float k = 1.6; put(d, q.x < k && q.y < k ? k - length(vec2(k) - q) : min(q.x, q.y), 1);
  put(d, cyl(p - vec3(0., .3, 0.), 1.18, .3, .035), 2);
  put(d, cyl(p - vec3(1.15, .16, -.55), .55, .16, .03), 3);
  put(d, length(p - vec3(1.17, .66, -.55)) - .34, 4);
  vec3 b = turn(p - vec3(-.12, 0., -.05));
  if (!glassOff) put(d, rbox(b - vec3(0., 1.27, 0.), vec3(.5, .665, .3), .075), 5);
  put(d, cyl(b - vec3(0., 1.99, 0.), .16, .07, .015), 6);
  put(d, cyl(b - vec3(0., 2.24, 0.), .235, .2, .03), 6);
  put(d, rbox(b - vec3(0., 1.2, -.305), vec3(.27, .25, .012), .008), 7);
  return d;
}
vec3 nrm(vec3 p){ vec2 e = vec2(.0012, 0.); return normalize(vec3(map(p + e.xyy) - map(p - e.xyy), map(p + e.yxy) - map(p - e.yxy), map(p + e.yyx) - map(p - e.yyx))); }
float go(vec3 ro, vec3 rd, float s){ float t = 0.; for (int i = 0; i < 150; i++) { float d = map(ro + rd * t) * s; if (d < .0006) return t; t += d; if (t > 16.) break; } return -1.; }
// Palm leaf between the lamp and the set: 1 = light passes.
float leaf(vec2 q, vec2 o, float a, float len){
  q = rot(a) * (q - o); q.y += q.x * q.x * .11; float x = q.x / len; if (x < 0. || x > 1.05) return 0.;
  float s = q.x - abs(q.y) * .85, w = len * .36 * pow(sin(PI * clamp(x * .86 + .12, 0., 1.)), .7);
  float blade = smoothstep(.36, .3, abs(fract(s / .21) - .5) + .3 * abs(q.y) / w * .6) * step(abs(q.y), w);
  return max(blade, step(abs(q.y), .014));
}
float gobo(vec3 p){
  vec3 u = normalize(cross(vec3(0., 1., 0.), SD)), v = cross(SD, u); vec2 q = vec2(dot(p, u), dot(p, v)) + (R2() + R2() - 1.) * .035;
  float a = max(leaf(q, vec2(-3.1, 2.7), -.35, 3.3), leaf(q, vec2(3.4, 1.9), 2.72, 3.4)); a = max(a, leaf(q, vec2(-2.6, .3), .3, 2.2));
  return 1. - .86 * a;
}
vec3 env(vec3 d){
  float soft = smoothstep(.62, .8, dot(d, normalize(vec3(-.75, .45, -.6))));
  return mix(vec3(.34, .24, .2), vec3(.62, .5, .43), .5 + .5 * d.y) * 1.05 + soft * vec3(3.4, 3.1, 2.8);
}
vec3 render(vec2 uv){
  vec3 ro = vec3(.55, 1.75, -8.2), ta = vec3(.22, 1.28, 0.), w = normalize(ta - ro), u = normalize(cross(vec3(0., 1., 0.), w)), v = cross(w, u);
  vec3 rd = normalize(w + (uv.x * u + uv.y * v) * .235); vec3 f = ro + rd * 8.; vec2 a = R2(); a = sqrt(a.x) * vec2(cos(a.y * 6.283), sin(a.y * 6.283)) * .045; ro += u * a.x + v * a.y; rd = normalize(f - ro);
  vec3 k = vec3(1.), c = vec3(0.); float in_ = 1.; glassOff = false;
  for (int b = 0; b < 9; b++) {
    float t = go(ro, rd, in_);
    if (t < 0.) { c += k * env(rd); break; }
    vec3 p = ro + rd * t; map(p); int id = ID; vec3 n = nrm(p);
    if (in_ < 0.) k *= exp(-t * vec3(.35, 1.35, 3.6) * 1.05);
    if (id == 5) {
      vec3 m = n * in_; float eta = in_ > 0. ? 1. / 1.48 : 1.48, cs = -dot(rd, m), r0 = .0375, fr = r0 + (1. - r0) * pow(1. - abs(cs), 5.);
      vec3 rf = refract(rd, m, eta);
      if (dot(rf, rf) < .5 || R() < fr) { rd = reflect(rd, m); ro = p + m * .003; } else { rd = rf; ro = p - m * .004; in_ = -in_; }
      continue;
    }
    if (in_ < 0.) in_ = 1.;
    vec3 alb = vec3(.66, .335, .235); float sp = .03, ro2 = .5; bool metal = false;
    float gr = fbm(p.xy * 9. + p.z * 7., 4);
    if (id == 1) alb *= .93 + .12 * fbm(p.xz * 3. + p.y * 2., 4);
    if (id == 2 || id == 3) { float vn = fbm(vec2(p.x * 1.2 + p.z, p.y * 11. + p.z * .6) , 5); alb = mix(vec3(.72, .56, .44), vec3(.88, .76, .64), smoothstep(.25, .7, vn)) * (.93 + .1 * gr); alb *= 1. - .45 * smoothstep(.74, .8, noise(vec2(p.x * 21. + p.z * 16., p.y * 62.))); }
    if (id == 4) { alb = vec3(.83, .53, .40); sp = .04; ro2 = .22; }
    if (id == 6) { alb = vec3(1., .76, .43); metal = true; ro2 = .16; }
    if (id == 7) { alb = vec3(.93, .89, .82); vec3 q = turn(p - vec3(-.12, 0., -.05)) - vec3(0., 1.2, 0.); float ink = step(abs(q.y - .07), .022) * step(abs(q.x), .15) * step(.25, fract(q.x * 22.)) + step(abs(q.y + .03), .006) * step(abs(q.x), .1) + step(abs(q.y + .07), .005) * step(abs(q.x), .07); alb = mix(alb, vec3(.12, .06, .04), clamp(ink, 0., 1.)); }
    vec3 l = coneDir(SD, .035); float nl = dot(n, l);
    if (!metal && nl > 0.) {
      glassOff = true; bool shut = go(p + n * .004, l, 1.) > 0.; glassOff = false;
      if (!shut) { vec3 tint = go(p + n * .004, l, 1.) > 0. ? vec3(.78, .42, .16) * .8 : vec3(1.); c += k * alb * SUN * nl / PI * gobo(p) * tint; }
    }
    if (metal) { k *= alb; rd = normalize(reflect(rd, n) + ro2 * (cosDir(n) - n) * .6); if (dot(rd, n) < 0.) break; }
    else if (R() < sp + (1. - sp) * pow(1. - max(-dot(rd, n), 0.), 5.) * (1. - ro2)) { rd = normalize(reflect(rd, n) + ro2 * (cosDir(n) - n) * .5); }
    else { k *= alb; rd = cosDir(n); }
    ro = p + n * .003;
    if (b > 3) { float q = max(k.x, max(k.y, k.z)); if (R() > q) break; k /= q; }
  }
  return min(c, vec3(9.));
}`,
  },

  /** A flat white on an oak table by the window. */
  coffee: {
    spp: 420,
    grade: { exposure: 0.86, bloom: 0.08, vignette: 0.46, sat: 1.1, shadow: [0.012, 0.004, 0] },
    glsl: `
int ID;
void put(inout float d, float e, int id){ if (e < d) { d = e; ID = id; } }
float cone(vec2 q, float h, float r1, float r2){ // capped cone, centre at 0
  vec2 k1 = vec2(r2, h), k2 = vec2(r2 - r1, 2. * h), ca = vec2(q.x - min(q.x, q.y < 0. ? r1 : r2), abs(q.y) - h), cb = q - k1 + k2 * clamp(dot(k1 - q, k2) / dot(k2, k2), 0., 1.);
  return (cb.x < 0. && ca.y < 0. ? -1. : 1.) * sqrt(min(dot(ca, ca), dot(cb, cb)));
}
float smax(float a, float b, float k){ float h = max(k - abs(a - b), 0.); return max(a, b) + h * h / (4. * k); }
float bean(vec3 p, vec3 o, float a){ p -= o; p.xz = rot(a) * p.xz; float d = (length(p / vec3(.095, .055, .068)) - 1.) * .055; return smax(d, .012 - length(vec2(p.z + .012 * sin(p.x * 26.), p.y - .055)), .012); }
float map(vec3 p){
  float d = 1e9; ID = 0; put(d, p.y, 1);
  vec2 q = vec2(length(p.xz), p.y);
  float base = .035 + .115 * smoothstep(.42, 1.06, q.x), s = max(abs(q.y - base) - .016, q.x - 1.04) * .72; s = max(s, -(q.y - .0)); put(d, s - .008, 2);
  float o = cone(q - vec2(0., .39), .31, .3, .565) - .035, i = cone(q - vec2(0., .5), .34, .262, .56);
  put(d, smax(o, -i, .02), 2);
  vec3 h = p - vec3(.66, .43, 0.); h.xy = rot(-.32) * h.xy; float to = length(vec2(length(h.xy * vec2(1., .84)) - .17, h.z * .8)) - .034; put(d, max(to, -(length(p.xz) - .47)), 2);
  put(d, max(abs(q.y - .6) - .004, q.x - .52), 3);
  float b = min(min(bean(p, vec3(-1.25, .055, -.72), .4), bean(p, vec3(-1.42, .055, -.42), 1.9)), min(bean(p, vec3(-1.06, .055, -1.02), 2.7), bean(p, vec3(1.32, .055, -.9), 1.1)));
  put(d, min(b, bean(p, vec3(-1.6, .055, -.86), .9)), 4);
  // Folded linen under one side of the saucer.
  return d;
}
vec3 nrm(vec3 p){ vec2 e = vec2(.0012, 0.); return normalize(vec3(map(p + e.xyy) - map(p - e.xyy), map(p + e.yxy) - map(p - e.yxy), map(p + e.yyx) - map(p - e.yyx))); }
float go(vec3 ro, vec3 rd){ float t = 0.; for (int i = 0; i < 170; i++) { vec3 p = ro + rd * t; float d = map(p); if (d < .0006) return t; t += d * .9; if (t > 22. || (p.y > 1.4 && rd.y > 0.)) break; } return -1.; }
vec3 oak(vec2 p){
  p = rot(.5) * p; float pl = floor(p.y / .92), f = fract(p.y / .92); vec2 q = p + vec2(h21(vec2(pl, 3.)) * 40., pl * 7.);
  float warp = fbm(q * vec2(.35, 1.6), 4), ring = sin((q.y * 5.5 + warp * 9.) * 3.4) * .5 + .5, fine = fbm(q * vec2(2.2, 70.), 4), pore = smoothstep(.62, .78, noise(q * vec2(5., 120.)));
  vec3 c = mix(vec3(.30, .165, .082), vec3(.47, .285, .15), ring * .55 + fine * .6) * (.78 + .4 * h21(vec2(pl, 9.)));
  c *= 1. - .45 * pore; return c * smoothstep(0., .012, f) * smoothstep(1., .988, f) + .004;
}
float art(vec2 p){ // rosetta poured into the crema
  p = rot(-.5) * p / .5; float y = p.y; float e = length(p * vec2(1., .92)); if (e > .86) return 0.;
  float w = .62 * sqrt(clamp(1. - pow(abs(y + .02) / .74, 2.4), 0., 1.)), x = abs(p.x);
  float wave = sin((y * 1. - x * x * 1.1 - x * .55) * 25. + .6 * noise(p * 5.)); float leafs = smoothstep(-.25, .15, wave) * smoothstep(w, w - .06, x);
  float stem = smoothstep(.045, .02, x) * step(abs(y), .72); return clamp(max(leafs, stem), 0., 1.);
}
vec3 env(vec3 d){
  // A tall window on the left, a dim room with a few lamps behind.
  vec3 c = mix(vec3(.05, .036, .027), vec3(.11, .085, .066), .5 + .5 * d.y);
  vec2 q = d.xz / max(abs(d.x), .001); float win = step(d.x, -.2) * smoothstep(-.75, -.6, d.z / -d.x * -1.) * smoothstep(1.35, 1.2, abs(d.z / d.x - .25)) * smoothstep(.02, .08, d.y) * smoothstep(1.5, 1.35, d.y / -d.x);
  float bar = smoothstep(.02, .035, abs(fract(d.z / d.x * 1.1 + .1) - .5)) * smoothstep(.02, .035, abs(fract(d.y / d.x * 1.2) - .5));
  return c + win * mix(.25, 1., bar) * vec3(7.4, 7.7, 8.2);
}
vec3 back(vec3 d){
  vec3 c = mix(vec3(.05, .033, .023), vec3(.10, .07, .05), smoothstep(-.3, .3, d.y)); vec2 q = d.xy / d.z;
  for (int i = 0; i < 9; i++) { vec2 o = vec2(h21(vec2(i, 2.)) * 2.4 - 1.2, h21(vec2(i, 5.)) * .6 - .02); float r = .035 + .03 * h21(vec2(i, 8.)); float e = length(q - o); c += vec3(1., .56, .22) * (.55 + 1.2 * h21(vec2(i, 11.))) * (smoothstep(r, r * .86, e) * (.7 + .5 * smoothstep(r * .6, r, e))); }
  return c;
}
vec3 render(vec2 uv){
  vec3 ro = vec3(.25, 4.05, -5.15), ta = vec3(-.08, .28, .02), w = normalize(ta - ro), u = normalize(cross(vec3(0., 1., 0.), w)), v = cross(w, u);
  vec3 rd = normalize(w + (uv.x * u + uv.y * v) * .27); float fd = dot(vec3(0., .6, -.25) - ro, w) / dot(rd, w); vec3 f = ro + rd * fd; vec2 a = R2(); a = sqrt(a.x) * vec2(cos(a.y * 6.283), sin(a.y * 6.283)) * .13; ro += u * a.x + v * a.y; rd = normalize(f - ro);
  vec3 k = vec3(1.), c = vec3(0.);
  for (int b = 0; b < 6; b++) {
    float t = go(ro, rd); if (t < 0.) { c += k * (b == 0 ? back(rd) : env(rd)); break; }
    vec3 p = ro + rd * t; map(p); int id = ID; vec3 n = nrm(p); vec3 alb = vec3(.8); float sp = .04, ru = .1;
    if (id == 1) { alb = oak(p.xz); sp = .03; ru = .34; n = normalize(n + vec3(noise(p.xz * vec2(9., 60.)) - .5, 0., noise(p.xz * vec2(9., 60.) + 7.) - .5) * .05); }
    if (id == 2) { alb = vec3(.84, .82, .78); ru = .06; sp = .045; }
    if (id == 3) { float m = art(p.xz), edge = smoothstep(.36, .53, length(p.xz)); vec3 crema = mix(vec3(.46, .235, .095), vec3(.26, .115, .045), edge + .35 * (fbm(p.xz * 14., 4) - .4)); alb = mix(crema, vec3(.9, .8, .66), m * .94); alb *= .94 + .1 * noise(p.xz * 90.); sp = .03; ru = .09; }
    if (id == 4) { alb = vec3(.085, .04, .02) * (.7 + .6 * noise(p.xz * 60.)); sp = .045; ru = .28; }
    if (R() < sp + (1. - sp) * pow(1. - max(-dot(rd, n), 0.), 5.) * (1. - ru)) rd = normalize(reflect(rd, n) + ru * (cosDir(n) - n) * .7); else { k *= alb; rd = cosDir(n); }
    if (dot(rd, n) < 0.) break; ro = p + n * .003;
    if (b > 2) { float q = max(k.x, max(k.y, k.z)); if (R() > q) break; k /= q; }
  }
  return min(c, vec3(10.));
}`,
  },

  /** A beach from a drone. */
  coast: {
    spp: 90,
    grade: { exposure: 1.02, bloom: 0.03, vignette: 0.2, sat: 1.1 },
    glsl: `
const vec3 SD = normalize(vec3(-.62, .62, .48));
float lace(vec2 p){ vec2 w = vec2(fbm(p * .7, 4), fbm(p * .7 + 31., 4)); float a = 1. - abs(2. * noise(p * 1.3 + w * 3.2) - 1.), b = 1. - abs(2. * noise(p * 2.9 + w * 4.) - 1.); return pow(a, 5.) * .8 + pow(b, 6.) * .7; }
float shore(vec2 q){ return q.x * .93 + q.y * .37 + 5.5 * sin(q.y * .052 + .7) + (fbm(q * .055, 4) - .5) * 13.; }
float swash(vec2 q, float o, float s){ return o + 3.4 * (fbm(vec2(q.y * .07 + s, s * 3.), 4) - .5) * 2. + 1.1 * sin(q.y * .16 + s); }
vec3 render(vec2 uv){
  vec2 q = uv * 46. + vec2(4., 0.); float d = shore(q) - 4.; // > 0 water (metres from the edge)
  vec3 sunC = vec3(1.55, 1.42, 1.2), amb = vec3(.32, .40, .52);
  float g = fbm(q * 1.4, 5), gg = noise(q * 19.), dry = smoothstep(-1.5, -8.5, d + 3. * (fbm(vec2(q.y * .13, 4.), 3) - .5));
  vec3 sand = mix(vec3(.46, .345, .235), vec3(.80, .665, .49), dry) * (.86 + .2 * g + .09 * (gg - .5));
  // Trampled dry sand.
  vec2 e = vec2(.22, 0.); float s0 = fbm(q * 1.9, 4) + .35 * noise(q * 4.6), sx = fbm((q + e) * 1.9, 4) + .35 * noise((q + e) * 4.6), sy = fbm((q + e.yx) * 1.9, 4) + .35 * noise((q + e.yx) * 4.6);
  vec3 sn = normalize(vec3((s0 - sx) * dry * .55, .22, (s0 - sy) * dry * .55));
  vec3 land = sand * (sunC * max(dot(sn, SD), 0.) * 1.1 + amb * .8);
  // Water: the sand fades with depth, sunlight ripples on the bottom.
  float dep = max(d, 0.) * .052 + max(d - 9., 0.) * .05 + (fbm(q * .09 + 3., 4) - .5) * .9 * smoothstep(2., 20., d); dep = max(dep, .0);
  float ca = lace(q * .8 + 7.) * exp(-dep * 1.1); vec3 bed = vec3(.80, .69, .5) * (sunC * (.62 + .85 * ca) + amb * .8);
  vec3 T = exp(-dep * vec3(1.15, .17, .13) * 1.35); vec3 sea = bed * T + vec3(.004, .2, .25) * (1. - T) * 1.25;
  vec2 wv = noised(q * .55 + fbm(q * .3, 2) * 2.).yz * .06 + noised(q * 1.7).yz * .035 + noised(q * 4.1).yz * .018; vec3 wn = normalize(vec3(-wv.x, 1., -wv.y)); float sm = smoothstep(.5, 7., d); wn = normalize(mix(vec3(0., 1., 0.), wn, sm));
  sea *= 1. + dot(wn.xz, SD.xz) * 2.1; sea += vec3(1., .97, .9) * pow(max(dot(reflect(vec3(0., -1., 0.), wn), SD), 0.), 26.) * 3.; sea += vec3(.035, .05, .07);
  float wet = smoothstep(-6.5, -.6, d) * step(d, 0.); land = mix(land, land * vec3(.56, .54, .55) + vec3(.03, .045, .06), wet);
  vec3 c = d > 0. ? mix(land * .75, sea, smoothstep(0., 1.2, d)) : land;
  // Waves running up the beach: a crisp front, lace behind it.
  float foam = 0.;
  for (int i = 0; i < 4; i++) {
    float o = i == 0 ? .2 : i == 1 ? 7.2 : i == 2 ? 14.5 : 25., s = float(i) * 9.7 + 2., x = d - swash(q, o, s), len = i == 0 ? 5.5 : i == 1 ? 5. : 4.2;
    float gate = i < 2 ? 1. : smoothstep(.44, .6, fbm(vec2(q.y * .045 + s, 2.), 3)); float back2 = smoothstep(len, 0., x) * smoothstep(-.12, .1, x);
    foam = max(foam, gate * clamp(back2 * (smoothstep(.22, .5, lace(q * (.75 + .2 * float(i)) + s) + back2 * back2 * .42)) + smoothstep(.55, .0, abs(x - .18)) * .95, 0., 1.));
  }
  c = mix(c, vec3(.93, .96, .98) * (sunC * .56 + amb * .55) * (.86 + .22 * noise(q * 5.)), foam * .93);
  // Parasols, with towels beside them and shadows on the sand.
  for (int i = 0; i < 7; i++) {
    vec2 o = i == 0 ? vec2(-24., -7.) : i == 1 ? vec2(-17.5, 9.5) : i == 2 ? vec2(-31., 6.) : i == 3 ? vec2(-20.5, -21.) : i == 4 ? vec2(-33.5, -18.) : i == 5 ? vec2(-26., 21.) : vec2(-37., 25.);
    float r = 2.15; vec2 z = q - o; float sh = smoothstep(1.06, .92, length(z - vec2(1.75, -1.35)) / r); c *= 1. - .56 * sh;
    vec2 tw = rot(.5 + float(i)) * (z - vec2(2.7, .8)); if (abs(tw.x) < 1.5 && abs(tw.y) < .62) c = (i % 3 == 0 ? vec3(.12, .34, .42) : i % 3 == 1 ? vec3(.75, .72, .66) : vec3(.72, .3, .2)) * (sunC + amb) * (.42 + .1 * step(.5, fract(tw.x * 1.6))) * (1. - .5 * sh);
    float a = atan(z.y, z.x) + float(i), l = length(z); float rim = r * (.965 + .035 * cos(a * 8.));
    if (l < rim) { float seg = step(.5, fract(a * 4. / PI)); vec3 pal = i % 3 == 0 ? vec3(.83, .16, .1) : i % 3 == 1 ? vec3(.93, .64, .13) : vec3(.1, .36, .5); vec3 al = mix(vec3(.88, .85, .79), pal, seg); float ra = (floor(a * 4. / PI) + .5) * PI / 4. - float(i); vec3 nn = normalize(vec3(cos(ra) * .5, 1., sin(ra) * .5)); c = al * (sunC * max(dot(nn, SD), 0.) * .8 + amb * .6) * (.93 + .07 * smoothstep(0., .1, l)); }
  }
  return c;
}`,
  },

  /** Fog lifting off a spruce forest. */
  forest: {
    spp: 90,
    grade: { exposure: 0.92, bloom: 0.14, vignette: 0.36, sat: 1.22 },
    glsl: `
// Coverage of one spruce; p.y runs from 0 at the foot to 1 at the tip.
float spruce(vec2 p, float s){
  float y = p.y; if (y < -.05 || y > 1.) return 0.; float x = p.x + .012 * sin(y * 5. + s * 6.), ax = abs(x), side = sign(x) * 7.;
  if (ax < .0065 * (1.25 - y)) return 1.;
  float yy = y + ax * (.55 + .5 * h21(vec2(s * 91., 3.))), n = 15. + 6. * h21(vec2(s * 57., 1.)), row = floor(yy * n + h21(vec2(s, side)) ), f = fract(yy * n + h21(vec2(s, side)));
  float reach = (1.03 - yy) * (.21 + .06 * h21(vec2(s * 31., 7.))) * (.62 + .62 * h21(vec2(row, s * 113. + side))); reach *= smoothstep(0., .13, y + .02);
  float droop = smoothstep(.0, .32, f) * (1. - .85 * f * smoothstep(.0, 1., ax / max(reach, .001)));
  float needles = .72 + .5 * noise(vec2(x * 260., y * 210.) + s * 50.);
  return step(ax, reach * needles * (.5 + .75 * droop)) * smoothstep(.02, .06, reach + .03) ;
}
vec3 render(vec2 uv){
  vec2 sunP = vec2(.42, .78); float sd = length((uv - sunP) * vec2(1., 1.15));
  vec3 fogHi = vec3(.98, .66, .34), fogLo = vec3(.20, .295, .34);
  vec3 c = mix(vec3(.24, .35, .42), vec3(1.0, .68, .36), exp(-sd * 1.35)) + vec3(1., .74, .42) * 1.1 * exp(-sd * 5.);
  for (int i = 8; i >= 0; i--) {
    float z = float(i), near = 1. - z / 8., scale = mix(.30, 1.75, pow(near, 1.7)), blur = i == 0 ? .008 : i > 5 ? .0035 : .0012;
    vec2 q = uv + (R2() - .5) * blur * 2.; float x = q.x + z * 3.7;
    float ground = mix(.30, -1.42, pow(near, .85)) + (fbm(vec2(x * (1.3 + z * .12) + z * 11., z), 3) - .5) * mix(.62, .5, near) + .22 * q.x * (mod(z, 2.) * 2. - 1.) * (.3 + .7 * z / 8.);
    float step_ = scale * .115, id0 = floor(x / step_), cov = q.y < ground ? 1. : 0., lit = 0., hh = 0.;
    for (int k = -3; k <= 3; k++) {
      float id = id0 + float(k), r = h21(vec2(id, z + 3.)), r2 = h21(vec2(id, z + 60.)); float cx = (id + .5 + (r - .5) * .9) * step_, gy = mix(.30, -1.42, pow(near, .85)) + (fbm(vec2(cx * (1.3 + z * .12) + z * 11., z), 3) - .5) * mix(.62, .5, near) + .22 * (cx - z * 3.7) * (mod(z, 2.) * 2. - 1.) * (.3 + .7 * z / 8.);
      float h = scale * (.42 + .62 * r2 * r2 + .12 * r); if (r > .93) continue;
      vec2 p = vec2(x - cx, q.y - gy + .02 * scale) / h; float s = spruce(p, r + z); if (s > .5) { cov = 1.; lit = max(lit, smoothstep(-.05, .16, p.x * sign(sunP.x - uv.x) + .02)); hh = max(hh, p.y); }
    }
    if (cov > 0.) {
      vec3 dark = mix(vec3(.010, .020, .017), vec3(.055, .075, .035), lit * .7 * noise(q * 90. / scale)); vec3 rim = vec3(.55, .36, .14) * lit * smoothstep(.35, 1., hh) * exp(-sd * 1.3) * .8;
      float fog = 1. - exp(-pow(z, 1.35) * .135), low = smoothstep(.34, -.05, q.y - ground); fog = clamp(fog + low * (.15 + .1 * z) * smoothstep(0., 2., z), 0., .985);
      vec3 fc = mix(fogLo, fogHi, clamp(exp(-sd * 1.15) * 1.15, 0., 1.)); c = mix(dark + rim, fc, fog);
    }
    // Loose banks of fog between the rows of trees.
    float bank = smoothstep(.42, .8, fbm(vec2(uv.x * 1.6 + z * 5., uv.y * 4.2 - z), 5)) * smoothstep(.55, -.1, abs(uv.y - ground - .1) ) * .55 * smoothstep(0., 2., z); c = mix(c, mix(fogLo, fogHi, exp(-sd * 1.2)) * 1.02, bank);
  }
  vec2 v = uv - sunP; float an = atan(v.y, v.x), ray = noise(vec2(an * 13., 2.)) * .6 + noise(vec2(an * 31., 9.)) * .4; c += vec3(1., .78, .48) * smoothstep(.45, .85, ray) * exp(-sd * 1.5) * .26 * smoothstep(.05, .5, sd);
  return c;
}`,
  },
};
