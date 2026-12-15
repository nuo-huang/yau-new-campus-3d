import * as THREE from 'three';
import type { CameraMode, CampusData, QualityPreset, TimePreset } from '../types/campus';
import type { AtmosphereSystem } from '../scene/atmosphere';
import type { CameraController } from '../scene/cameraController';
import type { TerrainSystem } from '../scene/terrain';
import { LANDMARK_STOPS } from '../scene/landmarks';

export interface BuildingInfo {
  id: string;
  name: string;
  heroType: string;
  desc: string;
  levels: number;
  area: number;
  centroid: [number, number];
  groundY: number;
}

export interface HudController {
  showBuildingInfo: (info: BuildingInfo) => void;
  hideBuildingInfo: () => void;
  update: () => void;
}

const ZONE_LABELS: Record<string, string> = {
  library: '核心文化地标',
  museum: '核心文化地标',
  wenhui: '核心文化地标',
  sports_center: '十四运会体育中心',
  admin: '校级行政中枢',
  info_tower: '信息与科研枢纽',
  student_center: '学生活动中心',
  luxun_art: '鲁迅艺术学院组团',
  teaching: '公共教学楼群',
  college: '专业学院楼',
  dining: '校园餐饮中心',
  dorm: '学生生活公寓',
  faculty_apt: '教职工公寓',
  gate: '校园标志性大门',
  grandstand: '运动场馆设施',
  gazebo: '校园文化园林'
};

export function createHudController(
  data: CampusData,
  camera: THREE.PerspectiveCamera,
  terrain: TerrainSystem,
  atmosphere: AtmosphereSystem,
  camCtrl: CameraController,
  callbacks: {
    onBloomToggle: (enabled: boolean) => void;
    onQualityChange: (quality: QualityPreset) => void;
  }
): HudController {
  const hudEl = document.getElementById('hud')!;
  const restoreBtn = document.getElementById('restore-hud-btn')!;
  const helpHint = document.getElementById('help-hint')!;
  const landmarkBar = document.getElementById('landmark-bar')!;
  const labelsLayer = document.getElementById('labels-layer')!;

  const timeSlider = document.getElementById('time-slider') as HTMLInputElement;
  const clockDisplay = document.getElementById('clock-display')!;

  const inspCard = document.getElementById('inspector-card')!;
  const inspZone = document.getElementById('insp-zone')!;
  const inspName = document.getElementById('insp-name')!;
  const inspLevels = document.getElementById('insp-levels')!;
  const inspArea = document.getElementById('insp-area')!;
  const inspDesc = document.getElementById('insp-desc')!;
  const inspClose = document.getElementById('inspector-close')!;
  const inspFly = document.getElementById('insp-fly')!;
  const inspWalk = document.getElementById('insp-walk')!;

  let currentInfo: BuildingInfo | null = null;
  let labelsVisible = true;
  let bloomEnabled = true;
  const qualities: QualityPreset[] = ['high', 'medium', 'low'];
  const qualityNames: Record<QualityPreset, string> = { high: '高', medium: '中', low: '低' };
  let qualityIdx = 0;

  function formatClock(hour: number) {
    const h = Math.floor(((hour % 24) + 24) % 24);
    const m = Math.floor((hour - Math.floor(hour)) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  // 1. Landmark Tour Bar
  const lmButtons: HTMLButtonElement[] = [];
  LANDMARK_STOPS.forEach((stop, idx) => {
    const btn = document.createElement('button');
    btn.className = 'landmark-btn' + (idx === 0 ? ' active' : '');
    btn.innerHTML = `<span class="lm-name">${stop.name}</span><span class="lm-sub">${stop.zone}</span>`;
    btn.addEventListener('click', () => {
      lmButtons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      camCtrl.flyToLandmark(stop);
    });
    landmarkBar.appendChild(btn);
    lmButtons.push(btn);
  });

  // 2. Camera Mode Switcher
  const modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#mode-group .pill'));
  function syncModeUI(mode: CameraMode) {
    modeButtons.forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    if (mode === 'walk') {
      helpHint.textContent = '第一人称漫步：WASD / 方向键移动 · Shift 加速 · 鼠标左键拖拽环顾四周';
    } else if (mode === 'tour') {
      helpHint.textContent = '电影环绕巡航中 · 点击任意地标或切换视角可随时接管控制';
    } else {
      helpHint.textContent = '左键拖拽旋转 · 右键平移 · 滚轮缩放 · WASD自由移动 · 点击任意建筑查看详情';
    }
  }
  modeButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.mode as CameraMode;
      camCtrl.setMode(m);
      syncModeUI(m);
    });
  });

  // 3. Time-of-Day Presets & Slider
  const timeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#time-group .pill'));
  timeButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      timeButtons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      atmosphere.setPreset(btn.dataset.time as TimePreset);
      timeSlider.value = atmosphere.hour.toFixed(1);
      clockDisplay.textContent = formatClock(atmosphere.hour);
    });
  });

  timeSlider.addEventListener('input', () => {
    const h = parseFloat(timeSlider.value);
    atmosphere.setHour(h);
    clockDisplay.textContent = formatClock(h);
    timeButtons.forEach(b => b.classList.remove('active'));
  });

  // 4. Feature Toggles
  const btnLabels = document.getElementById('btn-labels')!;
  btnLabels.addEventListener('click', () => {
    labelsVisible = !labelsVisible;
    btnLabels.classList.toggle('active', labelsVisible);
    labelsLayer.style.display = labelsVisible ? 'block' : 'none';
  });

  const btnBloom = document.getElementById('btn-bloom')!;
  btnBloom.addEventListener('click', () => {
    bloomEnabled = !bloomEnabled;
    btnBloom.classList.toggle('active', bloomEnabled);
    callbacks.onBloomToggle(bloomEnabled);
  });

  const btnQuality = document.getElementById('btn-quality')!;
  btnQuality.addEventListener('click', () => {
    qualityIdx = (qualityIdx + 1) % qualities.length;
    const q = qualities[qualityIdx];
    btnQuality.textContent = `画质: ${qualityNames[q]}`;
    callbacks.onQualityChange(q);
  });

  function toggleHudHidden() {
    const isHidden = hudEl.classList.toggle('hidden');
    restoreBtn.classList.toggle('hidden', !isHidden);
    labelsLayer.style.display = !isHidden && labelsVisible ? 'block' : 'none';
  }
  document.getElementById('btn-hide-ui')!.addEventListener('click', toggleHudHidden);
  restoreBtn.addEventListener('click', toggleHudHidden);
  window.addEventListener('keydown', e => {
    if (e.key === 'h' || e.key === 'H') toggleHudHidden();
  });

  // 5. Building Inspector Actions
  function showBuildingInfo(info: BuildingInfo) {
    currentInfo = info;
    inspZone.textContent = ZONE_LABELS[info.heroType] || '校园建筑';
    inspName.textContent = info.name;
    inspLevels.textContent = `${Math.round(info.levels)} 层`;
    inspArea.textContent = `${Math.round(info.area).toLocaleString()} m²`;
    inspDesc.textContent = info.desc;
    inspCard.classList.remove('hidden');
  }

  function hideBuildingInfo() {
    inspCard.classList.add('hidden');
    currentInfo = null;
  }
  inspClose.addEventListener('click', hideBuildingInfo);

  inspFly.addEventListener('click', () => {
    if (!currentInfo) return;
    const [cx, cz] = currentInfo.centroid;
    const gy = currentInfo.groundY;
    const dist = Math.max(68, Math.sqrt(currentInfo.area) * 1.45);
    camCtrl.flyTo([cx + dist * 0.8, gy + dist * 0.55, cz + dist * 0.72], [cx, gy + currentInfo.levels * 2.2, cz], 1.4);
  });

  inspWalk.addEventListener('click', () => {
    if (!currentInfo) return;
    const [cx, cz] = currentInfo.centroid;
    const offset = Math.max(24, Math.sqrt(currentInfo.area) * 0.55);
    camCtrl.walkAt(cx + offset, cz + offset * 0.5, cx, cz);
    syncModeUI('walk');
  });

  // 6. Floating 3D Landmark Labels
  interface PinItem {
    el: HTMLDivElement;
    pos: THREE.Vector3;
  }
  const pins: PinItem[] = [];
  const labelTargets: { name: string; x: number; z: number; h: number; stopId?: string }[] = [
    { name: '延安大学正校门', x: 496, z: 22, h: 11, stopId: 'main_gate' },
    { name: '图书馆', x: 294, z: 22, h: 32, stopId: 'library' },
    { name: '校史馆', x: 274, z: 145, h: 22, stopId: 'library' },
    { name: '博物馆', x: 287, z: -105, h: 24, stopId: 'library' },
    { name: '文汇讲堂', x: 432, z: -79, h: 22, stopId: 'library' },
    { name: '轩辕大道跨街天桥', x: 358, z: -202, h: 12, stopId: 'skybridge' },
    { name: '延安大学体育中心', x: 436, z: -328, h: 32, stopId: 'sports_center' },
    { name: '行政楼', x: 294, z: -296, h: 36, stopId: 'admin' },
    { name: '信息大厦', x: 360, z: 274, h: 52, stopId: 'info_tower' },
    { name: '大学生活动中心', x: 426, z: 110, h: 25, stopId: 'student_center' },
    { name: '鲁迅艺术学院', x: 436, z: -658, h: 28, stopId: 'luxun_art' },
    { name: '文学院 · 文苑区', x: 287, z: -622, h: 26, stopId: 'wenyuan' },
    { name: '公共教学楼群', x: 34, z: 100, h: 28, stopId: 'teaching_zone' },
    { name: '体育学院 · 田径场东看台', x: 221, z: -74, h: 16, stopId: 'stadium' },
    { name: '标准田径场', x: 158, z: -74, h: 10, stopId: 'stadium' },
    { name: '汇苑生活区', x: -340, z: 470, h: 32, stopId: 'huiyuan' }
  ];

  for (const t of labelTargets) {
    const el = document.createElement('div');
    el.className = 'label-pin';
    el.textContent = t.name;
    el.addEventListener('click', () => {
      const stop = LANDMARK_STOPS.find(s => s.id === t.stopId);
      if (stop) camCtrl.flyToLandmark(stop);
    });
    labelsLayer.appendChild(el);
    pins.push({
      el,
      pos: new THREE.Vector3(t.x, terrain.getHeight(t.x, t.z) + t.h, t.z)
    });
  }

  // 7. Real-Time 2D Interactive Minimap (drawn directly from real OSM polygons!)
  const mapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  const mapCtx = mapCanvas.getContext('2d')!;
  const mw = mapCanvas.width;
  const mh = mapCanvas.height;

  // Map projection: x in [-640, 580], z in [-800, 740]
  const mapMinX = -620, mapMaxX = 560;
  const mapMinZ = -800, mapMaxZ = 740;
  const toMapX = (x: number) => ((x - mapMinX) / (mapMaxX - mapMinX)) * mw;
  const toMapY = (z: number) => ((z - mapMinZ) / (mapMaxZ - mapMinZ)) * mh;

  // Pre-render static OSM base map onto an offscreen canvas for 60fps performance!
  const baseMap = document.createElement('canvas');
  baseMap.width = mw;
  baseMap.height = mh;
  const bCtx = baseMap.getContext('2d')!;

  bCtx.fillStyle = '#1b1814';
  bCtx.fillRect(0, 0, mw, mh);

  // Campus boundary outline
  bCtx.beginPath();
  data.campusBoundary.forEach(([x, z], i) => {
    if (i === 0) bCtx.moveTo(toMapX(x), toMapY(z));
    else bCtx.lineTo(toMapX(x), toMapY(z));
  });
  bCtx.closePath();
  bCtx.fillStyle = 'rgba(72, 96, 56, 0.35)';
  bCtx.fill();
  bCtx.strokeStyle = 'rgba(232, 194, 111, 0.45)';
  bCtx.lineWidth = 1.2;
  bCtx.stroke();

  // Roads
  for (const r of data.roads) {
    if (r.type !== 'primary' && r.type !== 'tertiary' && r.type !== 'residential') continue;
    bCtx.beginPath();
    r.pts.forEach(([x, z], i) => {
      if (i === 0) bCtx.moveTo(toMapX(x), toMapY(z));
      else bCtx.lineTo(toMapX(x), toMapY(z));
    });
    bCtx.strokeStyle = r.type === 'primary' ? 'rgba(210,196,170,0.45)' : 'rgba(180,170,150,0.22)';
    bCtx.lineWidth = r.type === 'primary' ? 2.2 : 1.0;
    bCtx.stroke();
  }

  // Sports pitches & pond
  for (const s of data.sports) {
    bCtx.beginPath();
    s.ring.forEach(([x, z], i) => {
      if (i === 0) bCtx.moveTo(toMapX(x), toMapY(z));
      else bCtx.lineTo(toMapX(x), toMapY(z));
    });
    bCtx.closePath();
    bCtx.fillStyle = s.kind === 'track' ? 'rgba(185,78,62,0.72)' : 'rgba(65,136,75,0.7)';
    bCtx.fill();
  }
  for (const w of data.waters) {
    bCtx.beginPath();
    w.ring.forEach(([x, z], i) => {
      if (i === 0) bCtx.moveTo(toMapX(x), toMapY(z));
      else bCtx.lineTo(toMapX(x), toMapY(z));
    });
    bCtx.closePath();
    bCtx.fillStyle = '#3b8da1';
    bCtx.fill();
  }

  // Campus Buildings
  for (const b of data.buildings) {
    if (!b.inCampus) continue;
    bCtx.beginPath();
    b.ring.forEach(([x, z], i) => {
      if (i === 0) bCtx.moveTo(toMapX(x), toMapY(z));
      else bCtx.lineTo(toMapX(x), toMapY(z));
    });
    bCtx.closePath();
    const isHero = ['library', 'museum', 'wenhui', 'sports_center', 'admin', 'info_tower'].includes(b.heroType);
    bCtx.fillStyle = isHero ? '#e8c26f' : 'rgba(222, 202, 162, 0.72)';
    bCtx.fill();
  }

  // Click minimap to teleport camera directly there!
  mapCanvas.addEventListener('click', e => {
    const rect = mapCanvas.getBoundingClientRect();
    const u = (e.clientX - rect.left) / rect.width;
    const v = (e.clientY - rect.top) / rect.height;
    const wx = mapMinX + u * (mapMaxX - mapMinX);
    const wz = mapMinZ + v * (mapMaxZ - mapMinZ);
    const gy = terrain.getHeight(wx, wz);
    if (camCtrl.mode === 'walk') {
      camCtrl.walkAt(wx, wz);
    } else {
      camCtrl.flyTo([wx + 120, gy + 95, wz + 115], [wx, gy + 8, wz], 1.2);
    }
  });

  const proj = new THREE.Vector3();
  const camDir = new THREE.Vector3();

  function update() {
    // Update 3D projected labels
    if (labelsVisible && !hudEl.classList.contains('hidden')) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      for (const pin of pins) {
        proj.copy(pin.pos).project(camera);
        if (proj.z > 1 || proj.z < -1) {
          pin.el.style.display = 'none';
          continue;
        }
        const dist = camera.position.distanceTo(pin.pos);
        if (dist > 1550) {
          pin.el.style.display = 'none';
          continue;
        }
        const sx = (proj.x * 0.5 + 0.5) * vw;
        const sy = (-proj.y * 0.5 + 0.5) * vh;
        // Hide labels that would collide with HUD corners, minimap, or viewport margins
        const hitsEdge = sx < 68 || sx > vw - 68 || sy < 84 || sy > vh - 102;
        const hitsMinimap = sx > vw - 255 && sy > vh - 278;
        const hitsControls = sx > vw - 315 && sy < 205;
        if (hitsEdge || hitsMinimap || hitsControls) {
          pin.el.style.display = 'none';
          continue;
        }
        pin.el.style.display = 'block';
        pin.el.style.left = `${sx}px`;
        pin.el.style.top = `${sy}px`;
        pin.el.style.opacity = String(THREE.MathUtils.clamp(1.25 - dist / 1450, 0.35, 1));
      }
    }

    // Update live 2D minimap camera position & FOV cone
    mapCtx.drawImage(baseMap, 0, 0);
    const cx = toMapX(camera.position.x);
    const cz = toMapY(camera.position.z);
    camera.getWorldDirection(camDir);
    const angle = Math.atan2(camDir.z, camDir.x);

    mapCtx.save();
    mapCtx.translate(cx, cz);
    mapCtx.rotate(angle);
    mapCtx.beginPath();
    mapCtx.moveTo(0, 0);
    mapCtx.arc(0, 0, 26, -0.45, 0.45);
    mapCtx.closePath();
    mapCtx.fillStyle = 'rgba(232, 194, 111, 0.28)';
    mapCtx.fill();
    mapCtx.restore();

    mapCtx.beginPath();
    mapCtx.arc(cx, cz, 4.2, 0, Math.PI * 2);
    mapCtx.fillStyle = '#e03e2f';
    mapCtx.fill();
    mapCtx.strokeStyle = '#fff8e8';
    mapCtx.lineWidth = 1.5;
    mapCtx.stroke();
  }

  return { showBuildingInfo, hideBuildingInfo, update };
}
