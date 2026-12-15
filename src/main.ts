import './styles/main.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

import campusRaw from './data/campus-data.json';
import type { CampusData, QualityPreset } from './types/campus';
import { createMaterialPalette } from './scene/textures';
import { createTerrainSystem } from './scene/terrain';
import { buildCampusBuildings } from './scene/architecturalBuilders';
import { buildCampusEnvironment } from './scene/campusEnvironment';
import { createAtmosphereSystem } from './scene/atmosphere';
import { createCameraController } from './scene/cameraController';
import { LANDMARK_STOPS } from './scene/landmarks';
import { createHudController, type BuildingInfo } from './ui/hud';

const campusData = campusRaw as unknown as CampusData;

function setLoading(pct: number, msg: string) {
  const fill = document.getElementById('loader-fill');
  const status = document.getElementById('loader-status');
  if (fill) fill.style.width = `${pct}%`;
  if (status) status.textContent = msg;
}

async function init() {
  setLoading(18, '初始化 WebGL 高动态范围渲染管线…');

  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  // Procedural PMREM environment map so ALL glass curtain walls, skylights, bronze & water reflect real sky light!
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.65;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.8, 5200);
  camera.position.set(...LANDMARK_STOPS[0].cameraPos);

  // Post-processing Composer with subtle UnrealBloom for golden sunlight & night glow
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.26,
    0.55,
    0.84
  );
  const outputPass = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);

  let useBloom = true;

  const cleanMode = new URLSearchParams(location.search).has('clean');
  const yieldFrame = () => (cleanMode ? Promise.resolve() : new Promise(r => requestAnimationFrame(r)));

  await yieldFrame();
  setLoading(36, '生成黄砂岩、陕北劈开砖与玻璃幕墙 PBR 材质…');
  const mats = createMaterialPalette();

  await yieldFrame();
  setLoading(54, '构建延安黄土高原真实 DEM 台地地形…');
  const terrain = createTerrainSystem(campusData, mats.terrainDetail);
  scene.add(terrain.mesh);

  await yieldFrame();
  setLoading(74, '精细搭建图书馆、体育中心、行政楼与 86 栋校区建筑…');
  const buildingsRes = buildCampusBuildings(campusData, terrain, mats);
  scene.add(buildingsRes.group);

  await yieldFrame();
  setLoading(88, '铺设校园路网、400m田径场、天桥、雕塑与 1600+ 绿植…');
  const envRes = buildCampusEnvironment(campusData, terrain, mats);
  scene.add(envRes.group);

  const atmosphere = createAtmosphereSystem(scene, mats, buildingsRes.nightLights);
  const camCtrl = createCameraController(camera, canvas, terrain);
  camCtrl.controls.target.set(...LANDMARK_STOPS[0].targetPos);
  camCtrl.controls.update();

  const hud = createHudController(campusData, camera, terrain, atmosphere, camCtrl, {
    onBloomToggle(enabled) {
      useBloom = enabled;
    },
    onQualityChange(q: QualityPreset) {
      if (q === 'high') {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        atmosphere.setShadowQuality(2048);
        useBloom = true;
      } else if (q === 'medium') {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
        atmosphere.setShadowQuality(1024);
        useBloom = true;
      } else {
        renderer.setPixelRatio(1);
        atmosphere.setShadowQuality(0);
        useBloom = false;
      }
      composer.setSize(window.innerWidth, window.innerHeight);
    }
  });

  // Click raycasting on campus buildings to inspect details
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downX = 0, downY = 0;

  canvas.addEventListener('pointerdown', e => {
    downX = e.clientX;
    downY = e.clientY;
  });
  canvas.addEventListener('pointerup', e => {
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
    if (camCtrl.mode === 'walk') return;
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(buildingsRes.interactables, false);
    if (hits.length > 0) {
      const info = hits[0].object.userData.buildingInfo as BuildingInfo | undefined;
      if (info) hud.showBuildingInfo(info);
    }
  });

  // Resize handler
  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
  });

  // Store original flag vertex positions for wind animation
  const flagBaseCoords = buildingsRes.animatedFlags.map(f => {
    const pos = f.geometry.attributes.position as THREE.BufferAttribute;
    return new Float32Array(pos.array);
  });

  // URL parameters for fixed camera views & clean screenshots:
  //   ?view=library            -> jump to a landmark preset
  //   ?cam=x,y,z,tx,ty,tz      -> exact camera position + look-at target
  //   ?t=13                    -> time of day (hour)
  //   ?clean                   -> hide all UI (for screenshots)
  const params = new URLSearchParams(location.search);
  const viewId = params.get('view');
  if (viewId) {
    const stop = LANDMARK_STOPS.find(s => s.id === viewId);
    if (stop) {
      camera.position.set(...stop.cameraPos);
      camCtrl.controls.target.set(...stop.targetPos);
    }
  }
  const camParam = params.get('cam');
  if (camParam) {
    const v = camParam.split(',').map(Number);
    if (v.length === 6 && v.every(n => Number.isFinite(n))) {
      camera.position.set(v[0], v[1], v[2]);
      camCtrl.controls.target.set(v[3], v[4], v[5]);
    }
  }
  camCtrl.controls.update();
  const hourParam = params.get('t');
  if (hourParam) atmosphere.setHour(parseFloat(hourParam));
  const clean = params.has('clean');
  if (clean) {
    document.getElementById('hud')?.classList.add('hidden');
    const labels = document.getElementById('labels-layer');
    if (labels) labels.style.display = 'none';
  }

  setLoading(100, '延安大学新城校区加载完成');
  const loadingScreen = document.getElementById('loading-screen');
  if (clean) loadingScreen?.remove();
  else setTimeout(() => loadingScreen?.classList.add('fade-out'), 300);
  (window as unknown as { __campusReady: boolean }).__campusReady = true;

  // Main 60fps animation loop
  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const dt = clock.getDelta();
    const elapsed = clock.getElapsedTime();

    camCtrl.update(dt);
    envRes.update(elapsed, dt, atmosphere.nightFactor);

    // Gentle wind wave on Chinese Five-Star Red Flags!
    buildingsRes.animatedFlags.forEach((flag, idx) => {
      const pos = flag.geometry.attributes.position as THREE.BufferAttribute;
      const base = flagBaseCoords[idx];
      for (let i = 0; i < pos.count; i++) {
        const bx = base[i * 3];
        const by = base[i * 3 + 1];
        const wave = Math.sin(bx * 1.9 - elapsed * 4.5 + by * 0.6) * (bx / 4.2) * 0.24;
        pos.setZ(i, wave);
      }
      pos.needsUpdate = true;
    });

    // Dynamic bloom & environment reflection strength by time of day
    bloomPass.strength = 0.12 + atmosphere.nightFactor * 0.28;
    bloomPass.threshold = THREE.MathUtils.lerp(0.9, 0.72, atmosphere.nightFactor);
    scene.environmentIntensity = THREE.MathUtils.lerp(0.75, 0.22, atmosphere.nightFactor);

    if (useBloom) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }

    hud.update();
  }

  animate();
}

init();
