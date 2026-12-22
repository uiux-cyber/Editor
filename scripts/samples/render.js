/* Progressive renderer: adds up noisy samples in a float texture, then grades the result. */
const VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

const GRADE = `#version 300 es
precision highp float;
uniform sampler2D uSum; uniform vec2 uRes; uniform float uCount, uExposure, uBloom, uVignette, uGrain, uSat; uniform vec3 uShadow, uLight;
out vec4 o;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 film(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
vec3 bloom(vec2 uv){
  vec3 b = vec3(0.); float w = 0.;
  for (int l = 2; l < 8; l++) {
    float r = exp2(float(l)) / uRes.x; float k = 1. / float(l);
    for (int i = 0; i < 8; i++) { float a = float(i) * .785 + float(l); b += k * textureLod(uSum, uv + r * vec2(cos(a), sin(a)), float(l)).rgb / 8.; }
    w += k;
  }
  return b / w;
}
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = texture(uSum, uv).rgb;
  c = mix(c, bloom(uv), uBloom) / uCount * uExposure;
  vec2 q = uv - .5;
  c *= 1. - uVignette * smoothstep(.1, .62, dot(q, q) * 1.6);
  c = film(c);
  c = pow(c, vec3(1. / 2.2));
  float y = dot(c, vec3(.2126, .7152, .0722));
  c = mix(vec3(y), c, uSat);
  c += uShadow * (1. - y) * (1. - y) + uLight * y * y;
  c += (h(gl_FragCoord.xy) + h(gl_FragCoord.xy + 17.) - 1.) * uGrain * (.6 + .4 * (1. - y));
  o = vec4(c, 1.);
}`;

function program(gl, frag, name) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(s)}`);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(p)}`);
  return p;
}

async function renderScene(name, size, spp, type) {
  const scene = SCENES[name];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  if (!gl.getExtension('EXT_color_buffer_float') || !gl.getExtension('EXT_float_blend') || !gl.getExtension('OES_texture_float_linear')) throw new Error('float textures unavailable');
  const trace = program(gl, `#version 300 es\n${COMMON}\n${scene.glsl}\n${MAIN}`, name);
  const grade = program(gl, GRADE, 'grade');
  gl.bindVertexArray(gl.createVertexArray());
  const levels = Math.floor(Math.log2(size)) + 1;
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA32F, size, size);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.viewport(0, 0, size, size);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(trace);
  const u = (n) => gl.getUniformLocation(trace, n);
  gl.uniform2f(u('uRes'), size, size);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.enable(gl.SCISSOR_TEST);
  const count = spp || scene.spp;
  // Small tiles and a pause between them keep the computer responsive (and the driver happy).
  const tile = 160;
  const px = new Float32Array(4);
  for (let i = 0; i < count; i++) {
    gl.uniform1i(u('uFrame'), i);
    for (let y = 0; y < size; y += tile) {
      for (let x = 0; x < size; x += tile) {
        gl.scissor(x, y, tile, tile);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, px);
    if (i % 4 === 3) await new Promise((r) => setTimeout(r));
  }
  gl.disable(gl.SCISSOR_TEST);
  gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.useProgram(grade);
  const g = { exposure: 1, bloom: 0.06, vignette: 0.35, grain: 0.014, sat: 1.05, shadow: [0, 0, 0], light: [0, 0, 0], ...scene.grade };
  const v = (n) => gl.getUniformLocation(grade, n);
  gl.uniform2f(v('uRes'), size, size);
  gl.uniform1f(v('uCount'), count);
  gl.uniform1f(v('uExposure'), g.exposure);
  gl.uniform1f(v('uBloom'), g.bloom);
  gl.uniform1f(v('uVignette'), g.vignette);
  gl.uniform1f(v('uGrain'), g.grain);
  gl.uniform1f(v('uSat'), g.sat);
  gl.uniform3fv(v('uShadow'), g.shadow);
  gl.uniform3fv(v('uLight'), g.light);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const err = gl.getError();
  if (err) throw new Error(`${name}: GL error ${err}`);
  const data = canvas.toDataURL(`image/${type}`, 0.86);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return data;
}
