// @ts-nocheck
/* ==========================================================
   KELUZ 3D v2: scroll-driven scene
   Three.js r183 (browser ES module, no Node, no build).
   One fixed WebGL canvas behind the whole page. The sphere,
   rings and particles move to a new pose for every section.
   Falls back to r160 if the new version cannot load, and to a
   static image if WebGL is unavailable.
   ========================================================== */

const THREE_MODERN = "0.183.2";   // needs WebGL2
const THREE_LEGACY = "0.160.0";   // safety net (also works on WebGL1)

const cdn = v => [
  `https://cdn.jsdelivr.net/npm/three@${v}/build/three.module.js`,
  `https://unpkg.com/three@${v}/build/three.module.js`
];

const docEl    = document.documentElement;
const hero     = document.getElementById("home");
const canvas   = document.getElementById("keluz-canvas");
const statusEl = document.getElementById("keluz-status");

const SECTION_IDS = ["home", "about", "projects", "studio", "capabilities", "contact"];

/* ---------- helpers ---------- */

let statusTimer = 0;
function setStatus(text, hideAfter = 0) {
  if (!statusEl) return;
  clearTimeout(statusTimer);
  statusEl.textContent = text || "";
  statusEl.classList.toggle("show", Boolean(text));
  if (text && hideAfter) {
    statusTimer = setTimeout(() => statusEl.classList.remove("show"), hideAfter);
  }
}

function fail(reason) {
  console.warn("[KELUZ 3D] Using static fallback:", reason);
  docEl.classList.add("no-3d");
  setStatus("3D unavailable \u00b7 static view", 5000);
}

// 2 = WebGL2, 1 = WebGL1 only, 0 = none
function webglLevel() {
  try {
    const c = document.createElement("canvas");
    let gl = c.getContext("webgl2");
    let level = 2;
    if (!gl) { gl = c.getContext("webgl"); level = 1; }
    if (!gl) return 0;
    const lose = gl.getExtension("WEBGL_lose_context");
    if (lose) lose.loseContext();
    return level;
  } catch (e) {
    return 0;
  }
}

async function loadThree(level) {
  const urls = level >= 2
    ? [...cdn(THREE_MODERN), ...cdn(THREE_LEGACY)]
    : cdn(THREE_LEGACY);
  for (const url of urls) {
    try {
      const mod = await import(url);
      console.info("[KELUZ 3D] Three.js loaded:", url);
      return mod;
    } catch (e) {
      console.warn("[KELUZ 3D] Could not load", url, e);
    }
  }
  throw new Error("Three.js could not be loaded from any CDN");
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const easeOutCubic = x => 1 - Math.pow(1 - x, 3);
const rand = (a, b) => a + Math.random() * (b - a);

/* ---------- boot ---------- */

async function boot() {
  if (!hero || !canvas) return;

  const level = webglLevel();
  if (!level) { fail("WebGL not available"); return; }

  setStatus("Loading 3D\u2026");

  let THREE;
  try {
    THREE = await loadThree(level);
  } catch (e) {
    fail(e);
    return;
  }

  try {
    init(THREE);
  } catch (e) {
    console.error(e);
    fail(e);
  }
}

/* ---------- section poses ----------
   x, y : position as a fraction of the visible width / height
   s    : sphere + rings size as a fraction of the visible height
   a    : canvas opacity            ring : ring size multiplier
   rot  : extra spin (radians)      rx   : extra tilt (radians)
   p    : particle brightness       g    : glow strength
   Order: home, about, projects, studio, capabilities, contact        */

const POSES_WIDE = [
  { x:  .24, y:  0,   s: .72, a: 1,   ring: 1,    rot: 0,   rx: 0,    p: 1,    g: 1   },
  { x:  .31, y:  .14, s: .44, a: .9,  ring: 1.05, rot: 1.6, rx: .35,  p: .9,   g: 1   },
  { x:  .33, y:  .20, s: .36, a: .75, ring: .9,   rot: 3.2, rx: -.3,  p: .8,   g: .9  },
  { x:  .30, y:  .10, s: .50, a: .85, ring: 1.15, rot: 4.8, rx: .5,   p: 1,    g: 1.1 },
  { x:  .30, y:  .20, s: .38, a: .75, ring: .95,  rot: 6.2, rx: -.4,  p: .85,  g: .9  },
  { x:  0,   y:  0,   s: .95, a: .42, ring: 1.35, rot: 7.6, rx: .15,  p: 1.35, g: 1.6 }
];

const POSES_TALL = [
  { x:  .10, y:  .22, s: .42, a: 1,   ring: 1,    rot: 0,   rx: 0,    p: 1,    g: 1   },
  { x:  .30, y:  .34, s: .24, a: .7,  ring: 1.05, rot: 1.6, rx: .35,  p: .9,   g: 1   },
  { x:  .30, y:  .34, s: .22, a: .6,  ring: .9,   rot: 3.2, rx: -.3,  p: .8,   g: .9  },
  { x:  .30, y:  .34, s: .26, a: .7,  ring: 1.15, rot: 4.8, rx: .5,   p: 1,    g: 1.1 },
  { x:  .30, y:  .34, s: .24, a: .65, ring: .95,  rot: 6.2, rx: -.4,  p: .85,  g: .9  },
  { x:  0,   y:  .05, s: .60, a: .35, ring: 1.35, rot: 7.6, rx: .15,  p: 1.35, g: 1.6 }
];

const POSE_KEYS = ["x", "y", "s", "a", "ring", "rot", "rx", "p", "g"];

/* ---------- scene ---------- */

function init(THREE) {
  const mqReduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduced = mqReduce.matches;

  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const lowEnd = (navigator.hardwareConcurrency || 8) <= 4 ||
                 (navigator.deviceMemory || 8) <= 4;
  const tier = lowEnd ? 0 : (coarse || window.innerWidth < 768) ? 1 : 2;

  // Quality presets: 0 = low-end phone, 1 = phone / tablet, 2 = desktop
  const Q = [
    { field: 240, dust: 60,  seg: 40, tube: 90,  dpr: 1.25, tex: 512,  aa: false },
    { field: 400, dust: 100, seg: 56, tube: 120, dpr: 1.5,  tex: 1024, aa: true  },
    { field: 900, dust: 200, seg: 96, tube: 200, dpr: 2,    tex: 2048, aa: true  }
  ][tier];

  /* renderer */
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: Q.aa,
    alpha: true,
    powerPreference: "high-performance"
  });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  let dprNow = Math.min(window.devicePixelRatio || 1, Q.dpr);

  const scene  = new THREE.Scene();
  const BASE_Z = 6.5;
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 60);
  camera.position.set(0, 0, BASE_Z);

  /* ----- procedural studio environment (reflections) ----- */
  let envRT = null;

  function buildEnvironment() {
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(
      new THREE.BoxGeometry(30, 30, 30),
      new THREE.MeshBasicMaterial({ color: 0x060c1a, side: THREE.BackSide })
    ));

    const panel = (w, h, x, y, z, color, power) => {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(power),
        side: THREE.DoubleSide
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      env.add(m);
    };

    panel(14, 3, 0, 11, 2, 0xffffff, 5);      // top softbox
    panel(3, 12, -11, 1, 3, 0xd9ad68, 5);     // gold strip, left
    panel(3, 12, 11, 0, 2, 0x5b8cff, 3.5);    // cool blue strip, right
    panel(12, 2, 0, -9, 4, 0xffeacc, 2);      // warm floor bounce
    panel(8, 8, 0, 2, -12, 0x1a2a55, 1.5);    // deep navy back wall
    panel(2, 9, 6, 2, 10, 0xffffff, 3);       // front-right edge light

    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(env, 0.02);
    pmrem.dispose();
    env.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    return rt;
  }

  /* ----- panel-line textures for the sphere ----- */
  function makePanelTextures(w) {
    const h = w / 2, cols = 16, rows = 8, step = w / cols;
    const lw = Math.max(2, w / 256);

    const paint = (bg, line, dot) => {
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const g = c.getContext("2d");
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = line;
      g.lineWidth = lw;
      g.lineCap = "round";
      for (let i = 0; i <= cols; i++) {
        const x = i * step;
        g.beginPath(); g.moveTo(x, step); g.lineTo(x, h - step); g.stroke();
      }
      for (let j = 1; j < rows; j++) {
        const y = j * step;
        g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
      }
      if (dot) {
        g.fillStyle = dot;
        for (let i = 0; i < cols; i++) {
          for (let j = 1; j < rows; j++) {
            g.beginPath();
            g.arc(i * step, j * step, lw * 1.6, 0, Math.PI * 2);
            g.fill();
          }
        }
      }
      return c;
    };

    const bump = new THREE.CanvasTexture(paint("#ffffff", "#2a2a2a", null));
    const glow = new THREE.CanvasTexture(paint("#000000", "#a77c33", "#ffe2a0"));
    glow.colorSpace = THREE.SRGBColorSpace;
    return { bump, glow };
  }

  /* ----- materials ----- */
  const tex = makePanelTextures(Q.tex);

  const chrome = new THREE.MeshPhysicalMaterial({
    color: 0xdfe6f2,
    metalness: 1,
    roughness: 0.14,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.25,
    bumpMap: tex.bump,
    bumpScale: 2,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: tex.glow,
    emissiveIntensity: 0.9
  });

  const gold = new THREE.MeshPhysicalMaterial({
    color: 0xd9ad68,
    metalness: 1,
    roughness: 0.22,
    clearcoat: 0.6,
    clearcoatRoughness: 0.15,
    envMapIntensity: 1.4
  });

  const paleGold = gold.clone();
  paleGold.color.set(0xf1d79c);
  paleGold.roughness = 0.18;

  function applyEnvironment() {
    if (envRT) envRT.dispose();
    envRT = buildEnvironment();
    scene.environment = envRT.texture;
    [chrome, gold, paleGold].forEach(m => {
      m.envMap = envRT.texture;
      m.needsUpdate = true;
    });
  }
  applyEnvironment();

  /* ----- object hierarchy ----- */
  const root = new THREE.Group();     // position / scale from the section pose
  const spin = new THREE.Group();     // rotation
  root.add(spin);
  scene.add(root);

  const SPHERE_R = 1.2;
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(SPHERE_R, Q.seg, Q.seg), chrome);
  spin.add(sphere);

  const wire = new THREE.Mesh(
    new THREE.IcosahedronGeometry(SPHERE_R * 1.1, 2),
    new THREE.MeshBasicMaterial({
      color: 0xd9ad68, wireframe: true, transparent: true,
      opacity: 0.14, depthWrite: false
    })
  );
  spin.add(wire);

  const glowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uGold:  { value: new THREE.Vector3(1.0, 0.72, 0.36) },
      uBlue:  { value: new THREE.Vector3(0.30, 0.50, 1.0) },
      uPulse: { value: 1 }
    },
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uGold;
      uniform vec3 uBlue;
      uniform float uPulse;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float d = clamp(-dot(normalize(vN), normalize(vV)), 0.0, 1.0);
        float i = pow(clamp(d / 0.5, 0.0, 1.0), 2.0);
        vec3 col = mix(uBlue, uGold, smoothstep(0.0, 0.5, d));
        gl_FragColor = vec4(col, i * 0.75 * uPulse);
      }`
  });
  spin.add(new THREE.Mesh(
    new THREE.SphereGeometry(SPHERE_R * 1.15, 32, 32), glowMat));

  /* ----- golden rings ----- */
  const RING_SPAN = 4.9;
  const ringDefs = [
    { r: 1.75, t: 0.022, tilt: [1.15, 0.20, 0.00], spd: [0.10, 0.28, 0.00],  mat: gold,     bead: 0.9 },
    { r: 2.05, t: 0.016, tilt: [0.50, 0.90, 0.40], spd: [-0.06, 0.20, 0.05], mat: gold,     bead: -0.6 },
    { r: 2.45, t: 0.010, tilt: [1.45, -0.50, 0.20], spd: [0.04, -0.16, 0.03], mat: paleGold, bead: 0 }
  ];
  const beadMat = new THREE.MeshBasicMaterial({ color: 0xffd98a });
  const beadGeo = new THREE.SphereGeometry(0.07, 16, 16);

  const rings = ringDefs.map(d => {
    const pivot = new THREE.Group();
    pivot.rotation.set(d.tilt[0], d.tilt[1], d.tilt[2]);
    const mesh = new THREE.Mesh(
      new THREE.TorusGeometry(d.r, d.t, 12, Q.tube), d.mat);
    pivot.add(mesh);
    if (d.bead) {
      const bead = new THREE.Mesh(beadGeo, beadMat);
      bead.position.set(d.r, 0, 0);
      mesh.add(bead);
    }
    spin.add(pivot);
    return { pivot, mesh, spd: d.spd, bead: d.bead };
  });

  /* ----- particles ----- */
  function makeParticles(count, place, size, drift, opacity) {
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      place(v);
      pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
      seed[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime:       { value: 0 },
        uPixelRatio: { value: dprNow },
        uSize:       { value: size },
        uDrift:      { value: drift },
        uOpacity:    { value: opacity },
        uColor:      { value: new THREE.Vector3(1.0, 0.78, 0.42) }
      },
      vertexShader: `
        attribute float aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uSize;
        uniform float uDrift;
        varying float vSeed;
        void main() {
          vSeed = aSeed;
          float s = aSeed * 6.2831;
          vec3 p = position;
          p.x += sin(uTime * 0.25 + s) * uDrift;
          p.y += sin(uTime * 0.35 + s * 1.7) * uDrift * 1.6;
          p.z += cos(uTime * 0.20 + s * 2.3) * uDrift;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float sz = uSize * uPixelRatio * (0.45 + aSeed * 0.9) / max(0.5, -mv.z);
          gl_PointSize = clamp(sz, 1.5, 18.0 * uPixelRatio);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uTime;
        uniform float uOpacity;
        varying float vSeed;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float a = smoothstep(0.5, 0.0, d);
          a *= a;
          float tw = 0.65 + 0.35 * sin(uTime * 1.6 + vSeed * 40.0);
          vec3 col = mix(uColor, vec3(1.0, 0.94, 0.78), step(0.82, vSeed));
          gl_FragColor = vec4(col, a * tw * uOpacity);
        }`
    });

    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    return pts;
  }

  const FIELD_OPACITY = 0.9, DUST_OPACITY = 1.0;

  const field = makeParticles(Q.field,
    v => v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)),
    36, 0.03, FIELD_OPACITY);
  scene.add(field);

  const dust = makeParticles(Q.dust, v => {
    const r = rand(1.7, 3.3);
    const th = rand(0, Math.PI * 2);
    const ph = Math.acos(rand(-1, 1));
    v.set(r * Math.sin(ph) * Math.cos(th),
          r * Math.cos(ph) * 0.7,
          r * Math.sin(ph) * Math.sin(th));
  }, 30, 0.08, DUST_OPACITY);
  spin.add(dust);

  const particleMats = [field.material, dust.material];

  /* ----- lights ----- */
  const key = new THREE.DirectionalLight(0xffe2b0, 1.6);
  key.position.set(3, 4, 5);
  scene.add(key);

  const rim = new THREE.PointLight(0x5b8cff, 70, 0, 2);
  rim.position.set(-4, -1, -3);
  scene.add(rim);

  const fill = new THREE.PointLight(0xd9ad68, 40, 0, 2);
  fill.position.set(4, -3, 2);
  scene.add(fill);

  /* ----- section tracking (scroll-driven) ----- */
  const sections = SECTION_IDS.map(id => document.getElementById(id));
  let poses = POSES_WIDE;
  let visW = 1, visH = 1;
  let uTarget = 0, uCur = 0;
  const pose = {};
  POSE_KEYS.forEach(k => { pose[k] = poses[0][k]; });

  // Which section is at the middle of the screen, as a number 0..5.
  // The pose holds for the first half of a section, then eases to the next.
  function computeU() {
    const probe = window.innerHeight * 0.5;
    let u = 0;
    for (let i = 0; i < sections.length; i++) {
      const el = sections[i];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.top <= probe) {
        const next = sections[i + 1];
        if (next) {
          const nr = next.getBoundingClientRect();
          const f = clamp((probe - r.top) / Math.max(1, nr.top - r.top), 0, 1);
          u = i + smooth(0.5, 1, f);
        } else {
          u = i;
        }
      }
    }
    return u;
  }

  function samplePose(u) {
    const last = poses.length - 1;
    const i = Math.min(last, Math.floor(u));
    const j = Math.min(last, i + 1);
    const f = u - i;
    for (const k of POSE_KEYS) {
      pose[k] = poses[i][k] + (poses[j][k] - poses[i][k]) * f;
    }
  }

  /* ----- sizing ----- */
  function applySize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(dprNow);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    particleMats.forEach(m => { m.uniforms.uPixelRatio.value = dprNow; });

    visH = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * BASE_Z;
    visW = visH * camera.aspect;
    poses = camera.aspect >= 1.05 ? POSES_WIDE : POSES_TALL;
    field.scale.set(visW * 0.62, visH * 0.62, 3);

    uTarget = computeU();
    if (!raf) renderOnce();
  }

  /* ----- interaction (drag on hero, parallax everywhere) ----- */
  const ptr = { down: false, id: -1, x: 0, y: 0, startT: 0, moved: 0 };
  let rotX = 0, rotY = 0, velY = 0;
  let px = 0, py = 0, pxT = 0, pyT = 0;
  let pulse = 0;

  hero.addEventListener("pointerdown", e => {
    if (reduced || !e.isPrimary) return;
    if (e.target.closest("a, button, header, nav")) return;
    ptr.down = true;
    ptr.id = e.pointerId;
    ptr.x = e.clientX; ptr.y = e.clientY;
    ptr.startT = performance.now();
    ptr.moved = 0;
    velY = 0;
  });

  window.addEventListener("pointermove", e => {
    pxT = (e.clientX / window.innerWidth) * 2 - 1;
    pyT = (e.clientY / window.innerHeight) * 2 - 1;
    if (!ptr.down || e.pointerId !== ptr.id || reduced) return;
    const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y;
    ptr.x = e.clientX; ptr.y = e.clientY;
    ptr.moved += Math.abs(dx) + Math.abs(dy);
    rotY += dx * 0.008;
    rotX = clamp(rotX + dy * 0.006, -0.8, 0.8);
    velY = dx * 0.008;
  });

  const endPointer = e => {
    if (e.pointerType && e.pointerType !== "mouse") { pxT = 0; pyT = 0; }
    if (!ptr.down || e.pointerId !== ptr.id) return;
    ptr.down = false;
    const quick = performance.now() - ptr.startT < 400;
    if (e.type === "pointerup" && ptr.moved < 8 && quick) pulse = 1; // tap = pulse
  };
  window.addEventListener("pointerup", endPointer);
  window.addEventListener("pointercancel", endPointer);

  let staticPending = false;
  function scheduleStatic() {
    if (staticPending) return;
    staticPending = true;
    requestAnimationFrame(() => { staticPending = false; renderOnce(); });
  }

  window.addEventListener("scroll", () => {
    uTarget = computeU();
    if (reduced) scheduleStatic();
  }, { passive: true });

  /* ----- per-frame update ----- */
  let autoY = 0;
  let fade = 0, lastOpacity = -1;

  function update(dt, t) {
    const intro = reduced ? 1 : easeOutCubic(clamp(t / 2.6, 0, 1));

    // ease toward the current section's pose
    if (reduced) uCur = uTarget;
    else uCur += (uTarget - uCur) * (1 - Math.exp(-dt * 4));
    samplePose(uCur);

    // pointer parallax
    const k = 1 - Math.exp(-dt * 3);
    px += (pxT - px) * k;
    py += (pyT - py) * k;

    // rotation: free spin with inertia, X springs back
    if (!reduced) {
      autoY += dt * 0.12;
      if (ptr.down) velY *= 0.8;
      else {
        rotY += velY * dt * 60;
        velY *= Math.pow(0.94, dt * 60);
        rotX += (0 - rotX) * (1 - Math.exp(-dt * 1.5));
      }
      sphere.rotation.y += dt * 0.22;
      wire.rotation.y -= dt * 0.10;
      wire.rotation.x += dt * 0.05;
    }
    spin.rotation.set(rotX + pose.rx, autoY + rotY + pose.rot, 0);

    // tap pulse
    pulse = Math.max(0, pulse - dt * 1.6);
    sphere.scale.setScalar(1 + 0.1 * Math.sin(pulse * Math.PI));
    glowMat.uniforms.uPulse.value = pose.g + 1.5 * pulse;
    const boost = 1 + 5 * pulse;

    // rings
    for (const r of rings) {
      if (!reduced) {
        r.pivot.rotation.x += r.spd[0] * dt * boost;
        r.pivot.rotation.y += r.spd[1] * dt * boost;
        r.pivot.rotation.z += r.spd[2] * dt * boost;
        if (r.bead) r.mesh.rotation.z += r.bead * dt;
      }
      r.pivot.scale.setScalar((0.5 + 0.5 * intro) * pose.ring);
    }

    // placement from the pose
    const size = Math.min(pose.s, 0.95 * camera.aspect);   // never wider than the screen
    root.position.set(
      pose.x * visW,
      pose.y * visH + (reduced ? 0 : Math.sin(t * 0.8) * 0.06),
      0
    );
    root.scale.setScalar((size * visH / RING_SPAN) * (0.7 + 0.3 * intro));

    // camera: intro dolly, slow sway, pointer parallax, gentle pull-back by section
    camera.position.set(
      px * 0.45 + Math.sin(t * 0.12) * 0.2,
      -py * 0.3 + Math.cos(t * 0.1) * 0.1,
      BASE_Z + (1 - intro) * 3.4 + uCur * 0.12
    );
    camera.lookAt(0, 0, 0);

    // particles
    particleMats.forEach(m => { m.uniforms.uTime.value = t; });
    field.material.uniforms.uOpacity.value = FIELD_OPACITY * pose.p;
    dust.material.uniforms.uOpacity.value = DUST_OPACITY * pose.p;
    field.rotation.y = t * 0.01;
    field.rotation.z = uCur * 0.05;
    field.position.x = -px * 0.25;

    // lights drift for living reflections
    rim.position.set(Math.cos(t * 0.4) * 5, Math.sin(t * 0.3) * 2, -3);
    fill.position.set(Math.sin(t * 0.35) * 4, -3, 2 + Math.cos(t * 0.25));

    // canvas opacity: fade in once, then follow the section
    if (readyFlag) {
      fade = reduced ? 1 : Math.min(1, fade + dt / 1.2);
      const op = fade * pose.a;
      if (Math.abs(op - lastOpacity) > 0.004) {
        canvas.style.opacity = op.toFixed(3);
        lastOpacity = op;
      }
    }
  }

  /* ----- loop control ----- */
  let raf = 0, last = 0, clockT = 0;
  let fpsFrames = 0, fpsTime = 0;
  let readyFlag = false, ctxLost = false;

  function markReady() {
    readyFlag = true;
    canvas.classList.add("ready");
    docEl.classList.remove("no-3d");
    setStatus(reduced ? "" : (coarse ? "Touch and drag the sphere" : "Drag to rotate"), 4500);
  }

  function renderOnce() {
    update(0, reduced ? 0 : clockT);
    renderer.render(scene, camera);
    if (!readyFlag) { markReady(); update(0, reduced ? 0 : clockT); }
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const rawDt = (now - last) / 1000;
    last = now;
    const dt = Math.min(rawDt, 0.05);
    clockT += dt;

    update(dt, clockT);
    renderer.render(scene, camera);
    if (!readyFlag) markReady();

    // adaptive quality: lower the pixel ratio if the device struggles
    if (clockT > 3) {
      fpsFrames++; fpsTime += rawDt;
      if (fpsTime >= 2) {
        const fps = fpsFrames / fpsTime;
        fpsFrames = 0; fpsTime = 0;
        if (fps < 38 && dprNow > 0.8) {
          dprNow = Math.max(0.8, dprNow - 0.25);
          applySize();
        }
      }
    }
  }

  function updateRun() {
    const shouldRun = !document.hidden && !reduced && !ctxLost;
    if (shouldRun && !raf) {
      last = performance.now();
      fpsFrames = 0; fpsTime = 0;
      raf = requestAnimationFrame(frame);
    } else if (!shouldRun && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    if (reduced && !ctxLost) renderOnce();
  }

  /* ----- observers & events ----- */
  document.addEventListener("visibilitychange", updateRun);

  if ("ResizeObserver" in window) {
    new ResizeObserver(applySize).observe(canvas);
    // page height changes (videos, fonts) move the sections
    new ResizeObserver(() => { uTarget = computeU(); }).observe(document.body);
  } else {
    window.addEventListener("resize", applySize);
  }

  const onMotionChange = e => { reduced = e.matches; updateRun(); };
  if (mqReduce.addEventListener) mqReduce.addEventListener("change", onMotionChange);
  else if (mqReduce.addListener) mqReduce.addListener(onMotionChange);

  canvas.addEventListener("webglcontextlost", e => {
    e.preventDefault();
    ctxLost = true;
    updateRun();
    docEl.classList.add("no-3d");
    setStatus("3D paused \u00b7 restoring\u2026");
  });

  canvas.addEventListener("webglcontextrestored", () => {
    ctxLost = false;
    applyEnvironment();           // render targets are lost with the context
    docEl.classList.remove("no-3d");
    setStatus("");
    applySize();
    updateRun();
  });

  window.addEventListener("pagehide", () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    renderer.dispose();
  });

  /* ----- go ----- */
  applySize();
  uCur = uTarget;
  if (reduced) renderOnce();
  updateRun();
}

boot();
