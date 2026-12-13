// Orb Runner: a small three.js dodge-and-collect game made to be embedded in any page.
// Browser-only: import it from a 'use client' component (see OrbRunner.tsx).
import * as THREE from 'three';

export interface OrbRunnerOptions {
  /** Main color: grid, orb glow, outlines. Any CSS color. */
  accent?: string;
  /** Scene background and fog color. */
  background?: string;
}

export interface OrbRunnerHandle {
  start(): void;
  destroy(): void;
}

type Mode = 'menu' | 'playing' | 'over';

const LANE_HALF_WIDTH = 3.2;     // how far the orb can move left/right
const SPAWN_Z = -70;             // where obstacles appear
const START_SPEED = 14;          // units per second
const MAX_SPEED = 38;
const STEER_SPEED = 9;
const BEST_KEY = 'orb-runner-best';

export function mountGame(container: HTMLElement, options: OrbRunnerOptions = {}): OrbRunnerHandle {
  const accent = new THREE.Color(options.accent ?? '#7c5cff');
  const bg = new THREE.Color(options.background ?? '#0d0d14');
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  // ---------- DOM ----------
  container.classList.add('orb-runner');
  container.style.setProperty('--orb-accent', options.accent ?? '#7c5cff'); // CSS (button, focus) follows accent
  container.tabIndex = 0;  // keys are only read while the game has focus, so the page still scrolls
  const canvas = document.createElement('canvas');
  const ui = document.createElement('div');
  ui.className = 'orb-ui';
  ui.innerHTML = `
    <div class="orb-hud"><span class="orb-score">0</span><span class="orb-best"></span></div>
    <div class="orb-overlay">
      <h2 class="orb-title">Orb Runner</h2>
      <p class="orb-msg">Esquiva los bloques · recoge los cristales</p>
      <p class="orb-hint">← → / A D · o arrastra con el dedo</p>
      <button class="orb-btn" type="button">Jugar</button>
    </div>`;
  container.append(canvas, ui);
  const q = <T extends HTMLElement>(sel: string) => ui.querySelector(sel) as T;
  const $score = q('.orb-score');
  const $best = q('.orb-best');
  const $overlay = q('.orb-overlay');
  const $title = q('.orb-title');
  const $msg = q('.orb-msg');
  const $btn = q<HTMLButtonElement>('.orb-btn');

  let best = Number(localStorage.getItem(BEST_KEY) || 0);
  const showBest = () => { $best.textContent = best ? `Récord ${best}` : ''; };
  showBest();

  // ---------- three.js ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));

  const scene = new THREE.Scene();
  scene.background = bg;
  scene.fog = new THREE.Fog(bg, 25, 65);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 120);
  camera.position.set(0, 3.2, 7);
  camera.lookAt(0, 0.6, -6);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x222233, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(3, 8, 4);
  scene.add(sun);

  // Floor: a grid that scrolls toward the camera
  const grid = new THREE.GridHelper(80, 40, accent, accent.clone().multiplyScalar(0.35));
  grid.position.set(0, 0, -30);
  scene.add(grid);
  const edgeMat = new THREE.MeshBasicMaterial({ color: accent });
  for (const x of [-LANE_HALF_WIDTH - 0.9, LANE_HALF_WIDTH + 0.9]) {
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 120), edgeMat);
    edge.position.set(x, 0.04, -50);
    scene.add(edge);
  }

  // Player orb + glow light
  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(0.5, 32, 16),
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: accent, emissiveIntensity: 0.9, roughness: 0.3 })
  );
  orb.position.y = 0.5;
  scene.add(orb);
  const orbLight = new THREE.PointLight(accent, 8, 8);
  scene.add(orbLight);

  // Pools of obstacles and gems (reused, never re-created)
  const blockGeo = new THREE.BoxGeometry(1, 1, 1);
  const blockMat = new THREE.MeshStandardMaterial({ color: 0x6b6f8f, emissive: accent, emissiveIntensity: 0.15, roughness: 0.5 });
  const blockEdges = new THREE.EdgesGeometry(blockGeo);
  const edgeLineMat = new THREE.LineBasicMaterial({ color: accent });
  const gemGeo = new THREE.OctahedronGeometry(0.35);
  const gemMat = new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xffb700, emissiveIntensity: 0.6 });
  const makePool = (n: number, geo: THREE.BufferGeometry, mat: THREE.Material) => Array.from({ length: n }, () => {
    const m = new THREE.Mesh(geo, mat);
    m.visible = false;
    scene.add(m);
    return m;
  });
  const blocks = makePool(24, blockGeo, blockMat);
  for (const b of blocks) b.add(new THREE.LineSegments(blockEdges, edgeLineMat)); // neon outline
  const gems = makePool(12, gemGeo, gemMat);

  // ---------- game state ----------
  const state = {
    mode: 'menu' as Mode,
    x: 0, speed: START_SPEED, distance: 0, bonus: 0, score: 0, nextSpawn: 0, shake: 0,
  };
  const input = { left: false, right: false, pointerX: null as number | null };

  function reset() {
    state.x = 0; state.speed = START_SPEED; state.distance = 0;
    state.bonus = 0; state.score = 0; state.nextSpawn = 0; state.shake = 0;
    for (const m of [...blocks, ...gems]) m.visible = false;
    $score.textContent = '0';
  }

  function start() {
    reset();
    state.mode = 'playing';
    $overlay.hidden = true;
    container.focus({ preventScroll: true });
  }

  function gameOver() {
    state.mode = 'over';
    state.shake = reducedMotion ? 0 : 0.5;
    if (state.score > best) { best = state.score; localStorage.setItem(BEST_KEY, String(best)); }
    showBest();
    $title.textContent = 'Fin del juego';
    $msg.textContent = `Puntos: ${state.score}`;
    $btn.textContent = 'Otra vez';
    $overlay.hidden = false;
  }

  function spawnRow() {
    // A row of 1-3 blocks with at least one gap wide enough for the orb
    const slots = [-2.4, -0.8, 0.8, 2.4];
    const gap = Math.floor(Math.random() * slots.length);
    const count = 1 + Math.floor(Math.random() * Math.min(3, 1 + state.distance / 250));
    const shuffled = slots.map((_, i) => i).filter(i => i !== gap).sort(() => Math.random() - 0.5);
    for (const i of shuffled.slice(0, count)) {
      const b = blocks.find(m => !m.visible);
      if (!b) break;
      const h = 0.8 + Math.random() * 1.2;
      b.scale.set(1.4, h, 1.4);
      b.position.set(slots[i] ?? 0, h / 2, SPAWN_Z);
      b.visible = true;
    }
    if (Math.random() < 0.6) {
      const g = gems.find(m => !m.visible);
      if (g) { g.position.set(slots[gap] ?? 0, 0.7, SPAWN_Z); g.visible = true; }
    }
  }

  function update(dt: number) {
    // Gems spin and the floor scrolls even in the menu, so the page looks alive
    const scroll = (state.mode === 'playing' ? state.speed : 4) * dt;
    grid.position.z = ((grid.position.z + scroll + 30) % 2) - 30;
    for (const g of gems) g.rotation.y += dt * 3;

    if (state.mode === 'playing') {
      // Steering: keys, or follow the pointer/finger
      let dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      if (input.pointerX !== null) {
        const target = input.pointerX * LANE_HALF_WIDTH * 1.2;
        dir = THREE.MathUtils.clamp((target - state.x) * 2, -1.5, 1.5);
      }
      state.x = THREE.MathUtils.clamp(state.x + dir * STEER_SPEED * dt, -LANE_HALF_WIDTH, LANE_HALF_WIDTH);

      state.speed = Math.min(MAX_SPEED, state.speed + dt * 0.6);
      state.distance += scroll;
      state.nextSpawn -= scroll;
      if (state.nextSpawn <= 0) { spawnRow(); state.nextSpawn = 9 + Math.random() * 5; }

      for (const b of blocks) {
        if (!b.visible) continue;
        b.position.z += scroll;
        if (b.position.z > 8) { b.visible = false; continue; }
        // sphere vs box (XZ only, the orb sits on the floor)
        const dx = Math.abs(state.x - b.position.x) - b.scale.x / 2;
        const dz = Math.abs(b.position.z) - b.scale.z / 2;
        if (dx < 0.45 && dz < 0.45) { gameOver(); break; }
      }
      for (const g of gems) {
        if (!g.visible) continue;
        g.position.z += scroll;
        if (g.position.z > 8) { g.visible = false; continue; }
        if (Math.hypot(state.x - g.position.x, g.position.z) < 0.9) {
          g.visible = false;
          state.bonus += 10;
          state.shake = reducedMotion ? 0 : 0.08;
        }
      }
      if (state.mode === 'playing') {
        state.score = Math.floor(state.distance / 5) + state.bonus; // distance + gems
        $score.textContent = String(state.score);
      }
    }

    // Copy state onto the view
    orb.position.x = THREE.MathUtils.damp(orb.position.x, state.x, 20, dt);
    orb.rotation.x -= (state.mode === 'playing' ? state.speed : 4) * dt * 2;
    orb.rotation.z = -(state.x - orb.position.x) * 0.5;
    orbLight.position.set(orb.position.x, 1.2, 0.5);

    state.shake = Math.max(0, state.shake - dt);
    const s = state.shake * state.shake * 2;
    camera.position.x = THREE.MathUtils.damp(camera.position.x, state.x * 0.35, 4, dt) + (Math.random() - 0.5) * s;
    camera.position.y = 3.2 + (Math.random() - 0.5) * s;
  }

  // ---------- loop, resize, visibility ----------
  const timer = new THREE.Timer();
  timer.connect(document);
  const loop = () => {
    timer.update();
    const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);
    update(dt);
    renderer.render(scene, camera);
  };
  renderer.setAnimationLoop(loop);

  const resize = () => {
    const w = container.clientWidth || 1, h = container.clientHeight || 1;
    camera.aspect = w / h;
    camera.fov = camera.aspect < 0.8 ? 75 : 60;   // a bit wider on narrow/phone layouts
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  // Stop rendering when the game is scrolled out of view (saves battery on your site)
  const io = new IntersectionObserver(([entry]) => {
    if (entry?.isIntersecting) { timer.reset?.(); renderer.setAnimationLoop(loop); }
    else renderer.setAnimationLoop(null);
  });
  io.observe(container);

  // ---------- input ----------
  const keyMap: Record<string, 'left' | 'right'> = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
  const onKeyDown = (e: KeyboardEvent) => {
    const dir = keyMap[e.code];
    if (dir) { input[dir] = true; input.pointerX = null; e.preventDefault(); }
    if ((e.code === 'Space' || e.code === 'Enter') && state.mode !== 'playing') { start(); e.preventDefault(); }
  };
  const onKeyUp = (e: KeyboardEvent) => { const dir = keyMap[e.code]; if (dir) input[dir] = false; };
  const toPointerX = (e: PointerEvent) => {
    const r = container.getBoundingClientRect();
    return ((e.clientX - r.left) / r.width) * 2 - 1;
  };
  const onPointerDown = (e: PointerEvent) => {
    if (e.target === $btn || state.mode !== 'playing') return;
    input.pointerX = toPointerX(e);
    container.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => { if (input.pointerX !== null) input.pointerX = toPointerX(e); };
  const onPointerUp = () => { input.pointerX = null; };

  container.addEventListener('keydown', onKeyDown);
  container.addEventListener('keyup', onKeyUp);
  container.addEventListener('pointerdown', onPointerDown);
  container.addEventListener('pointermove', onPointerMove);
  container.addEventListener('pointerup', onPointerUp);
  container.addEventListener('pointercancel', onPointerUp);
  const onBlur = () => { input.left = input.right = false; };
  container.addEventListener('blur', onBlur);
  $btn.addEventListener('click', start);


  return {
    start,
    destroy() {
      renderer.setAnimationLoop(null);
      ro.disconnect(); io.disconnect(); timer.dispose();
      container.removeEventListener('keydown', onKeyDown);
      container.removeEventListener('keyup', onKeyUp);
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerup', onPointerUp);
      container.removeEventListener('pointercancel', onPointerUp);
      container.removeEventListener('blur', onBlur);
      $btn.removeEventListener('click', start);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (Array.isArray(m.material) ? m.material : [m.material]).forEach((mat) => mat?.dispose());
      });
      renderer.dispose();
      canvas.remove(); ui.remove();
      container.classList.remove('orb-runner');
      container.style.removeProperty('--orb-accent');
    },
  };
}
