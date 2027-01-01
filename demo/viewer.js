// The demo: a small WebGL2 viewer of what TreeGenerator makes. Pictures come as scripts, since pages opened from a folder
// may not read image files.
const $ = (id) => document.getElementById(id), canvas = document.querySelector("canvas"), facts = $("facts");
const gl = canvas.getContext("webgl2", { antialias: true, alpha: false });
if (!gl) { facts.textContent = "Ce navigateur ne gère pas WebGL2 : la démo ne peut pas s'afficher."; throw new Error("no WebGL2"); }

// ---------------- Pictures ----------------
const scripts = new Map(), textures = new Map();
const picture = (file) => {
  if (!scripts.has(file)) scripts.set(file, new Promise((done, fail) => {
    const s = document.createElement("script");
    s.src = `demo/pictures/${file}.js`;
    s.onload = () => done(Uint8Array.from(atob(TREE_PICTURES[file]), (c) => c.charCodeAt(0)));
    s.onerror = () => { scripts.delete(file); fail(new Error(`Image introuvable : demo/pictures/${file}.js`)); };
    document.head.append(s);
  }));
  return scripts.get(file);
};
const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
const texture = (file) => {
  if (!textures.has(file)) textures.set(file, (async () => {
    const image = await createImageBitmap(new Blob([await picture(file)]), { premultiplyAlpha: "none", colorSpaceConversion: "none" }), tex = gl.createTexture(), wrap = file.startsWith("leaf-") ? gl.CLAMP_TO_EDGE : gl.REPEAT;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, file.includes("-normal") ? gl.RGBA8 : gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return tex;
  })().catch((e) => { textures.delete(file); throw e; }));
  return textures.get(file);
};

// ---------------- Shaders ----------------
const program = (vs, fs) => {
  const p = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, `#version 300 es\nprecision highp float;\nprecision highp sampler2DShadow;\n${text}`);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  ["aAt", "aNormal", "aUV", "aColor"].forEach((name, i) => gl.bindAttribLocation(p, i, name));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const at = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const { name } = gl.getActiveUniform(p, i); at[name] = gl.getUniformLocation(p, name); }
  return { p, at };
};
const LIGHT = `
uniform vec3 uSun, uEye;
uniform mat4 uShade;
uniform sampler2DShadow uShadow;
const vec3 SUN = vec3(3.3, 2.95, 2.45), SKY = vec3(0.62, 0.76, 0.98), EARTH = vec3(0.30, 0.29, 0.20);
float sunAt(vec3 p) {
  vec3 s = (uShade * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  if (any(lessThan(s, vec3(0.0))) || any(greaterThan(s, vec3(1.0)))) return 1.0;
  float sum = 0.0;
  for (int i = 0; i < 9; i++) sum += texture(uShadow, vec3(s.xy + (vec2(i % 3, i / 3) - 1.0) * 1.3 / 2048.0, s.z - 0.0012));
  return sum / 9.0;
}
vec3 skyTo(vec3 d) { return mix(vec3(0.72, 0.80, 0.86), vec3(0.24, 0.42, 0.72), pow(clamp(d.y, 0.0, 1.0), 0.6)); }
vec3 seen(vec3 c) { c *= 0.72; c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14); return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); }`;
const PLANT_VS = `
in vec3 aAt, aNormal; in vec2 aUV; in vec4 aColor;
uniform mat4 uView; uniform vec3 uShift;
out vec3 vAt, vNormal, vColor; out vec2 vUV;
void main() { vAt = aAt + uShift; vNormal = aNormal; vUV = aUV; vColor = aColor.rgb; gl_Position = uView * vec4(vAt, 1.0); }`;
const EDGE = `
uniform sampler2D uColor;
float speck(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// Edge of twigs, whose pictures are mostly holes. Once their leaves are smaller than a pixel, a blurred picture would turn into
// a smooth patch: specks about as large as a pixel or two, fixed to the twig, stand for leaves & holes instead (after Wyman's
// hashed alpha). Gives how much is covered, and the tone of the speck. "size": pixels of the whole picture, or 1 for specks only.
vec2 twigEdge(float cover, vec2 uv, vec2 px, vec2 py, float size, float seed) {
  float step_ = max(length(px), length(py)), small = max(0.0, log2(step_ * size)), haze = size > 1.0 ? smoothstep(0.6, 2.4, small) : 1.0;
  float crisp = clamp((cover - 0.5) / clamp(fwidth(cover), 0.02, 1.0) + 0.5, 0.0, 1.0);
  if (haze <= 0.0) return vec2(crisp, 1.0);
  float level = log2(0.75 / step_), k = floor(level), f = level - k;
  float a = speck(floor(uv * exp2(k)) + seed), b = speck(floor(uv * exp2(k + 1.0)) + seed + 7.0), t = mix(a, b, f), m = min(f, 1.0 - f);
  // Mixed, they no longer are spread evenly between 0 & 1: this evens them out.
  t = t < 1.0 - m ? (t < m ? t * t / max(2.0 * m * (1.0 - m), 1e-4) : (t - 0.5 * m) / (1.0 - m)) : 1.0 - (1.0 - t) * (1.0 - t) / max(2.0 * m * (1.0 - m), 1e-4);
  return vec2(mix(crisp, clamp((cover * 1.08 - 0.125 - 0.75 * t) * 4.0 + 0.5, 0.0, 1.0), haze), mix(1.0, 0.70 + 0.60 * fract(t * 7.0 + a), haze));
}`;
const plant = program(PLANT_VS, `${LIGHT}${EDGE}
in vec3 vAt, vNormal, vColor; in vec2 vUV; out vec4 o;
uniform sampler2D uBumps; uniform float uLeaf, uThin, uGloss;
void main() {
  vec4 t = texture(uColor, vUV);
  float alpha = 1.0, tone = 1.0;
  if (uLeaf > 0.5) { vec2 e = twigEdge(t.a, vUV, dFdx(vUV), dFdy(vUV), 1024.0, floor(vColor.r * 255.0)); alpha = e.x; tone = e.y; if (alpha < 0.05) discard; }
  vec3 n = normalize(vNormal), px = dFdx(vAt), py = dFdy(vAt), to = normalize(uEye - vAt);
  vec2 ux = dFdx(vUV), uy = dFdy(vUV);
  vec3 a = cross(py, n), b = cross(n, px), T = a * ux.x + b * uy.x, B = -(a * ux.y + b * uy.y);
  vec3 bump = texture(uBumps, vUV).xyz * 2.0 - 1.0;
  n = normalize((T * bump.x + B * bump.y) * inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20)) + n * max(bump.z, 0.2));
  float sun = sunAt(vAt + normalize(vNormal) * 0.03), facing = dot(n, uSun), wrap = mix(max(facing, 0.0), max(0.0, (facing + 0.35) / 1.35), uLeaf);
  vec3 matter = t.rgb * vColor * tone, half_ = normalize(uSun + to);
  vec3 c = matter * (SUN * sun * wrap + mix(EARTH, SKY, n.y * 0.5 + 0.5));
  c += uLeaf * uThin * matter * vec3(1.25, 1.35, 0.45) * SUN * sun * 0.55 * max(0.0, 0.3 - facing) * (0.5 + 0.8 * pow(max(0.0, dot(-to, uSun)), 3.0)); // light through the leaves
  float shine = mix(14.0, 50.0, uGloss);
  c += uLeaf * uGloss * 0.16 * SUN * sun * pow(max(dot(n, half_), 0.0), shine);
  o = vec4(seen(c), alpha);
}`);
const caster = program(PLANT_VS, `${EDGE}
in vec3 vAt, vNormal, vColor; in vec2 vUV; uniform float uLeaf;
void main() { if (uLeaf > 0.5 && twigEdge(texture(uColor, vUV).a, vUV, dFdx(vUV), dFdy(vUV), 1024.0, floor(vColor.r * 255.0)).x < 0.5) discard; }`);
const FULL = "void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.99999, 1.0); }";
// Sky & meadow
const around = program(FULL, `${LIGHT}
uniform mat4 uBack; uniform vec2 uSize; uniform mat4 uView; out vec4 o;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
void main() {
  vec4 q = uBack * vec4(gl_FragCoord.xy / uSize * 2.0 - 1.0, 1.0, 1.0);
  vec3 d = normalize(q.xyz / q.w - uEye), c = skyTo(d);
  gl_FragDepth = 1.0;
  if (d.y < -0.0005) {
    float far = -uEye.y / d.y; vec3 p = uEye + d * far; float px = 0.7 * far / uSize.y / sqrt(max(-d.y, 0.02));
    float sum = 0.0;
    for (int i = 0; i < 9; i++) { float f = 0.12 * exp2(float(i)), keep = (1.0 - smoothstep(0.15, 0.7, px * f)) * (i < 2 ? 0.6 : 1.0); sum += keep * (noise(mat2(0.8, 0.6, -0.6, 0.8) * p.xz * f + float(i) * 17.0) - 0.5); }
    vec3 grass = mix(vec3(0.040, 0.062, 0.016), vec3(0.088, 0.096, 0.032), clamp(0.45 + 0.7 * sum, 0.0, 1.0)) * (1.0 + 0.55 * sum);
    c = mix(max(grass, 0.0) * (SUN * uSun.y * sunAt(p) + SKY), c, 1.0 - exp(-far / 900.0));
    vec4 clip = uView * vec4(p, 1.0); gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
  }
  o = vec4(seen(c), 1.0);
}`);
const empty = gl.createVertexArray();
const SHADE = 2048, shade = gl.createTexture(), shadeFrame = gl.createFramebuffer();
gl.bindTexture(gl.TEXTURE_2D, shade);
gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADE, SHADE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.LINEAR);
for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE);
gl.bindFramebuffer(gl.FRAMEBUFFER, shadeFrame);
gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shade, 0);
gl.bindFramebuffer(gl.FRAMEBUFFER, null);

// ---------------- Matrices (column by column) ----------------
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const times = (a, b) => Array.from({ length: 16 }, (_, i) => { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + (i % 4)] * b[(i >> 2) * 4 + k]; return s; });
const looking = (eye, to) => { const z = unit(eye.map((v, i) => v - to[i])), x = unit(cross([0, 1, 0], z)), y = cross(z, x); return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]; };
const lens = (angle, aspect, near, far) => { const f = 1 / Math.tan(angle / 2); return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]; };
const inverse = (m) => {
  const a = Array.from({ length: 4 }, (_, r) => [...[0, 1, 2, 3].map((c) => m[c * 4 + r]), ...[0, 1, 2, 3].map((c) => (c === r ? 1 : 0))]);
  for (let c = 0; c < 4; c++) {
    let best = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[best][c])) best = r;
    [a[c], a[best]] = [a[best], a[c]];
    const by = a[c][c];
    a[c] = a[c].map((v) => v / by);
    for (let r = 0; r < 4; r++) if (r !== c) { const k = a[r][c]; a[r] = a[r].map((v, i) => v - k * a[c][i]); }
  }
  return Array.from({ length: 16 }, (_, i) => a[i % 4][4 + (i >> 2)]);
};

// ---------------- What is shown ----------------
const view = { turn: 0.7, tilt: 0.06, zoom: 1 }, SUN = unit([0.62, 0.66, 0.42]);
let shown = [], size = { high: 20, wide: 10 }, asked = 0, frame = 0;
const redraw = () => { frame ||= requestAnimationFrame(draw); };
const settings = () => ({ id: $("species").value, seed: +$("seed").value, age: +$("age").value, forest: $("forest").checked, detail: 10 ** +$("detail").value });
function uploaded(part, files) {
  const vao = gl.createVertexArray(), buffers = [];
  gl.bindVertexArray(vao);
  [[part.positions, 3, gl.FLOAT, false], [part.normals, 3, gl.FLOAT, false], [part.uvs, 2, gl.FLOAT, false], [part.colors, 4, gl.UNSIGNED_BYTE, true]].forEach(([data, n, type, whole], i) => {
    buffers.push(gl.createBuffer());
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers[i]);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, n, type, whole, 0, 0);
  });
  buffers.push(gl.createBuffer());
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers[4]);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, part.indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, buffers, count: part.indices.length, leaves: part.leaves, color: files[part.texture], bumps: files[part.normalTexture] };
}
async function show() {
  const mine = ++asked, { id, seed, age, forest, detail } = settings();
  $("seedText").value = seed; $("ageText").value = age < 0.25 ? "jeune" : age < 0.7 ? "adulte" : "vieux"; $("detailText").value = `${Math.round(detail * 100)} %`;
  const t0 = performance.now(), meshes = Array.from({ length: $("many").checked ? 5 : 1 }, (_, i) => TreeGenerator.mesh(TreeGenerator.grow(id, { seed: seed + i, age, forest }), { detail })), ms = performance.now() - t0;
  try {
    const names = [...new Set(meshes.flatMap(TreeGenerator.texturesOf))], files = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await texture(n)])));
    if (mine !== asked) return;
    for (const t of shown) for (const p of t.parts) { gl.deleteVertexArray(p.vao); p.buffers.forEach((b) => gl.deleteBuffer(b)); }
    const reach = meshes.map((m) => { let r = 0; for (const p of m.parts) for (let i = 0; i < p.positions.length; i += 3) r = Math.max(r, Math.abs(p.positions[i]), Math.abs(p.positions[i + 2])); return r; });
    let x = 0;
    shown = meshes.map((m, i) => { const at = i ? (x += 0.85 * (reach[i - 1] + reach[i])) : 0; return { m, at, parts: m.parts.map((p) => uploaded(p, files)) }; });
    for (const t of shown) t.at -= x / 2;
    size = { high: Math.max(...meshes.map((m) => m.height)), wide: x / 2 + Math.max(...reach) };
    const n = (v) => Math.round(v).toLocaleString("fr-FR"), all = meshes.reduce((s, m) => s + m.triangles, 0);
    facts.textContent = `${meshes.map((m) => m.height.toLocaleString("fr-FR", { maximumFractionDigits: 1 })).join(" · ")} m de haut, ${n(all)} triangles, fait en ${n(ms)} ms`;
    redraw();
  } catch (e) { if (mine === asked) facts.textContent = e.message; }
}
function drawParts({ at }) {
  for (const t of shown) {
    gl.uniform3f(at.uShift, t.at, 0, 0);
    for (const p of t.parts) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, p.color);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, p.bumps);
      gl.uniform1i(at.uColor, 0); gl.uniform1i(at.uBumps ?? null, 1); gl.uniform1f(at.uLeaf, p.leaves ? 1 : 0);
      gl.uniform1f(at.uThin ?? null, t.m.thin); gl.uniform1f(at.uGloss ?? null, t.m.gloss);
      gl.bindVertexArray(p.vao);
      gl.drawElements(gl.TRIANGLES, p.count, gl.UNSIGNED_INT, 0);
    }
  }
}
function draw() {
  frame = 0;
  const ratio = Math.min(2, devicePixelRatio || 1), w = Math.max(1, Math.round(canvas.clientWidth * ratio)), h = Math.max(1, Math.round(canvas.clientHeight * ratio));
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
  const aspect = w / h, angle = 0.62, half = Math.tan(angle / 2), free = innerWidth > 600 ? Math.max(0.4, 1 - 290 / innerWidth) : 1;
  const away = Math.max((0.60 * size.high) / (half * (innerWidth > 600 ? 1 : 0.56)), (1.15 * size.wide) / (half * aspect * free)) * view.zoom + (view.zoom > 0.5 ? size.wide * 0.5 : 0), to = [0, size.high * (view.zoom < 0.5 ? 0.15 + 0.7 * view.zoom : 0.5), 0];
  const eye = [to[0] + away * Math.cos(view.tilt) * Math.sin(view.turn), Math.max(0.15, to[1] + away * Math.sin(view.tilt)), to[2] + away * Math.cos(view.tilt) * Math.cos(view.turn)];
  const project = lens(angle, aspect, away * 0.02, away * 40 + 100);
  if (innerWidth > 600) project[8] = -(1 - free); else project[9] = -0.42; // middle of what the panel leaves free
  const see = times(project, looking(eye, to)), ball = Math.hypot(size.high / 2, size.wide) * 1.05, middle = [0, size.high / 2, 0];
  const shadeView = times([1 / ball, 0, 0, 0, 0, 1 / ball, 0, 0, 0, 0, -1 / (2 * ball), 0, 0, 0, -1, 1], looking(middle.map((v, i) => v + SUN[i] * 2 * ball), middle));
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL); // the sky lies at the far end
  gl.disable(gl.CULL_FACE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadeFrame);
  gl.viewport(0, 0, SHADE, SHADE);
  gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, null);
  gl.useProgram(caster.p);
  gl.uniformMatrix4fv(caster.at.uView, false, shadeView);
  drawParts(caster);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, w, h);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, shade);
  for (const s of [plant, around]) {
    gl.useProgram(s.p);
    gl.uniformMatrix4fv(s.at.uView, false, see);
    gl.uniformMatrix4fv(s.at.uShade, false, shadeView);
    gl.uniform3fv(s.at.uSun, SUN); gl.uniform3fv(s.at.uEye, eye); gl.uniform1i(s.at.uShadow, 2);
    if (s === plant) { gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); drawParts(s); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); continue; }
    gl.uniformMatrix4fv(s.at.uBack, false, inverse(see));
    gl.uniform2f(s.at.uSize, w, h);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

// ---------------- Controls ----------------
for (const s of [...TreeGenerator.species].sort((a, b) => a.french.localeCompare(b.french, "fr"))) $("species").add(new Option(s.french, s.id, false, s.id === "Oak"));
let waiting = 0;
for (const id of ["species", "seed", "age", "detail", "forest", "many"]) $(id).addEventListener("input", () => { clearTimeout(waiting); waiting = setTimeout(show, 30); });
document.querySelector("form").addEventListener("submit", (e) => e.preventDefault());
$("other").onclick = () => {
  const list = TreeGenerator.species;
  $("species").value = list[Math.floor(Math.random() * list.length)].id;
  $("seed").value = Math.floor(Math.random() * 200);
  $("age").value = 0.3 + 0.7 * Math.random();
  show();
};
$("save").onclick = async () => {
  const { id, seed, age, forest, detail } = settings();
  $("save").disabled = true;
  try {
    const mesh = TreeGenerator.mesh(TreeGenerator.grow(id, { seed, age, forest }), { detail }), pictures = {};
    for (const f of TreeGenerator.texturesOf(mesh)) pictures[f] = await picture(f);
    const a = document.createElement("a"), url = URL.createObjectURL(new Blob([TreeGenerator.glb(mesh, pictures)], { type: "model/gltf-binary" }));
    a.href = url; a.download = `${id}-${seed}${forest ? "-forest" : ""}.glb`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    facts.textContent = `${a.download} est dans tes téléchargements.`;
  } catch (e) { facts.textContent = `Export impossible : ${e.message}`; }
  $("save").disabled = false;
};
const fingers = new Map();
const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); }, zoomBy = (k) => { view.zoom = Math.min(4, Math.max(0.04, view.zoom * k)); redraw(); };
canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); });
for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, (e) => fingers.delete(e.pointerId));
canvas.addEventListener("pointermove", (e) => {
  const from = fingers.get(e.pointerId);
  if (!from) return;
  const before = fingers.size === 2 && spread();
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (fingers.size === 2) return zoomBy(before / Math.max(1, spread()));
  view.turn -= (e.clientX - from[0]) * 0.006;
  view.tilt = Math.min(1.5, Math.max(-0.15, view.tilt + (e.clientY - from[1]) * 0.005));
  redraw();
});
canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
addEventListener("resize", redraw);
show();
