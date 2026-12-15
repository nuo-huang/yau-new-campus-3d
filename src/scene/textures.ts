import * as THREE from 'three';

export interface MaterialPalette {
  sandstone: THREE.MeshStandardMaterial;
  sandstoneDark: THREE.MeshStandardMaterial;
  splitBrick: THREE.MeshStandardMaterial;
  splitBrickWarm: THREE.MeshStandardMaterial;
  taupeTower: THREE.MeshStandardMaterial;
  dormFacade: THREE.MeshStandardMaterial;
  dormRoofCharcoal: THREE.MeshStandardMaterial;
  redBrick: THREE.MeshStandardMaterial;
  oldlacePlaster: THREE.MeshStandardMaterial;
  glassCurtain: THREE.MeshStandardMaterial;
  glassSkylight: THREE.MeshPhysicalMaterial;
  roofConcrete: THREE.MeshStandardMaterial;
  roofGreen: THREE.MeshStandardMaterial;
  roofMetal: THREE.MeshStandardMaterial;
  plazaStone: THREE.MeshStandardMaterial;
  asphalt: THREE.MeshStandardMaterial;
  asphaltMarked: THREE.MeshStandardMaterial;
  footpath: THREE.MeshStandardMaterial;
  trackRed: THREE.MeshStandardMaterial;
  turfGreen: THREE.MeshStandardMaterial;
  courtBlue: THREE.MeshStandardMaterial;
  contextBldg: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial;
  goldSign: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  emissiveMaterials: THREE.MeshStandardMaterial[];
  setNightIntensity: (factor: number) => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function seededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function toTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Yan'an native chiseled yellow sandstone masonry (延安本土黄砂岩密缝砌筑)
 */
function createSandstoneTextures() {
  const w = 512, h = 512;
  const [cCol, ctx] = makeCanvas(w, h);
  const [cBump, bCtx] = makeCanvas(w, h);
  const rand = seededRand(101);

  ctx.fillStyle = '#c8aa74';
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#505050';
  bCtx.fillRect(0, 0, w, h);

  const rows = 16;
  const rowH = h / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const offset = (r % 2) * 38;
    let x = -offset;
    while (x < w) {
      const bw = 48 + Math.floor(rand() * 44);
      const tone = (rand() - 0.5) * 28;
      const cr = Math.min(255, Math.max(0, 206 + tone));
      const cg = Math.min(255, Math.max(0, 174 + tone * 0.85));
      const cb = Math.min(255, Math.max(0, 118 + tone * 0.65));

      ctx.fillStyle = `rgb(${cr | 0},${cg | 0},${cb | 0})`;
      ctx.fillRect(x + 1.5, y + 1.5, bw - 3, rowH - 3);

      // Chiseled grain marks
      for (let g = 0; g < 16; g++) {
        const gx = x + 3 + rand() * (bw - 6);
        const gy = y + 3 + rand() * (rowH - 6);
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,244,215,0.14)' : 'rgba(110,82,42,0.16)';
        ctx.fillRect(gx, gy, 4 + rand() * 8, 2);
      }

      const bh = 165 + Math.floor((rand() - 0.5) * 65);
      bCtx.fillStyle = `rgb(${bh},${bh},${bh})`;
      bCtx.fillRect(x + 2, y + 2, bw - 4, rowH - 4);

      x += bw;
    }
  }
  return {
    map: toTexture(cCol, 0.14, 0.14, true),
    bumpMap: toTexture(cBump, 0.14, 0.14, false)
  };
}

/**
 * Yan'an New Campus signature warm cornsilk/ochre split-brick facade with crisp architectural windows
 * plus matching warm night emissive texture!
 */
function createFacadeTextures(
  baseRgb: [number, number, number],
  windowCols: number,
  windowRows: number,
  seed: number,
  hasBalcony = false
) {
  const w = 512, h = 512;
  const [cCol, ctx] = makeCanvas(w, h);
  const [cBump, bCtx] = makeCanvas(w, h);
  const [cEmit, eCtx] = makeCanvas(w, h);
  const rand = seededRand(seed);

  // Base brick courses
  ctx.fillStyle = `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`;
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#909090';
  bCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  // Subtle horizontal split-brick striation
  for (let y = 0; y < h; y += 8) {
    const delta = (rand() - 0.5) * 14;
    ctx.fillStyle = `rgba(${delta > 0 ? 255 : 90},${delta > 0 ? 245 : 70},${delta > 0 ? 220 : 40},${Math.abs(delta) / 160})`;
    ctx.fillRect(0, y, w, 6);
    bCtx.fillStyle = '#707070';
    bCtx.fillRect(0, y + 6, w, 1.5);
  }

  // Architectural floor belt courses & pilasters
  const cellW = w / windowCols;
  const cellH = h / windowRows;

  for (let r = 0; r < windowRows; r++) {
    const fy = r * cellH;
    // Horizontal concrete/sandstone floor spandrel band
    ctx.fillStyle = 'rgba(130,104,70,0.22)';
    ctx.fillRect(0, fy, w, 7);
    ctx.fillStyle = 'rgba(255,248,232,0.28)';
    ctx.fillRect(0, fy + 7, w, 3);
    bCtx.fillStyle = '#dcdcdc';
    bCtx.fillRect(0, fy, w, 8);

    for (let c = 0; c < windowCols; c++) {
      const fx = c * cellW;
      // Vertical pilaster shading
      ctx.fillStyle = 'rgba(120,96,64,0.12)';
      ctx.fillRect(fx, fy, 6, cellH);

      const padX = cellW * (hasBalcony ? 0.12 : 0.15);
      const padTop = cellH * 0.16;
      const winW = cellW - padX * 2;
      const winH = cellH * (hasBalcony ? 0.56 : 0.58);

      // Deep recessed window frame
      ctx.fillStyle = '#4e463e';
      ctx.fillRect(fx + padX - 2, fy + padTop - 2, winW + 4, winH + 4);

      // Glass interior gradient
      const grad = ctx.createLinearGradient(fx + padX, fy + padTop, fx + padX, fy + padTop + winH);
      grad.addColorStop(0, '#2a3d4f');
      grad.addColorStop(0.55, '#3b556b');
      grad.addColorStop(1, '#233240');
      ctx.fillStyle = grad;
      ctx.fillRect(fx + padX, fy + padTop, winW, winH);

      // Crisp mullion bars
      ctx.fillStyle = '#6f6559';
      ctx.fillRect(fx + padX + winW * 0.5 - 1.5, fy + padTop, 3, winH);
      ctx.fillRect(fx + padX, fy + padTop + winH * 0.36, winW, 2.5);

      // Window sill & lintel
      ctx.fillStyle = '#e7dbc0';
      ctx.fillRect(fx + padX - 4, fy + padTop + winH + 1, winW + 8, 5);
      bCtx.fillStyle = '#303030';
      bCtx.fillRect(fx + padX, fy + padTop, winW, winH);

      // Dormitory balcony railing
      if (hasBalcony) {
        const railY = fy + padTop + winH * 0.55;
        ctx.fillStyle = 'rgba(225,212,188,0.85)';
        ctx.fillRect(fx + padX - 2, railY, winW + 4, 4);
        ctx.fillStyle = 'rgba(60,55,50,0.45)';
        ctx.fillRect(fx + padX, railY + 4, winW, winH * 0.45);
      }

      // Warm night interior window illumination (randomized rooms lit!)
      const litRoll = rand();
      if (litRoll > 0.36) {
        const warmth = litRoll > 0.72 ? '#ffd98a' : '#ffbf66';
        eCtx.fillStyle = warmth;
        eCtx.fillRect(fx + padX + 2, fy + padTop + 2, winW - 4, winH - 4);
        // Darken mullions in emissive map
        eCtx.fillStyle = '#181008';
        eCtx.fillRect(fx + padX + winW * 0.5 - 1.5, fy + padTop, 3, winH);
        eCtx.fillRect(fx + padX, fy + padTop + winH * 0.36, winW, 2.5);
      }
    }
  }

  return {
    map: toTexture(cCol, 0.06, 0.08, true),
    bumpMap: toTexture(cBump, 0.06, 0.08, false),
    emissiveMap: toTexture(cEmit, 0.06, 0.08, true)
  };
}

/**
 * Red brick texture for Main Gate, cultural monuments, and accents
 */
function createRedBrickTextures() {
  const w = 512, h = 512;
  const [cCol, ctx] = makeCanvas(w, h);
  const [cBump, bCtx] = makeCanvas(w, h);
  const rand = seededRand(303);

  ctx.fillStyle = '#b9a690';
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#404040';
  bCtx.fillRect(0, 0, w, h);

  const rows = 24;
  const rowH = h / rows;
  const bw = 48;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const off = (r % 2) * (bw * 0.5);
    for (let x = -bw; x < w + bw; x += bw) {
      const v = (rand() - 0.5) * 32;
      ctx.fillStyle = `rgb(${(158 + v) | 0},${(74 + v * 0.55) | 0},${(54 + v * 0.4) | 0})`;
      ctx.fillRect(x + off + 1.5, y + 1.5, bw - 3, rowH - 3);
      const bh = (180 + v) | 0;
      bCtx.fillStyle = `rgb(${bh},${bh},${bh})`;
      bCtx.fillRect(x + off + 2, y + 2, bw - 4, rowH - 4);
    }
  }
  return {
    map: toTexture(cCol, 0.16, 0.16, true),
    bumpMap: toTexture(cBump, 0.16, 0.16, false)
  };
}

/**
 * Architectural Mirror Glass Curtain Wall
 */
function createCurtainGlassTextures() {
  const w = 512, h = 512;
  const [cCol, ctx] = makeCanvas(w, h);
  const [cEmit, eCtx] = makeCanvas(w, h);
  const rand = seededRand(404);

  ctx.fillStyle = '#334d63';
  ctx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  const cols = 8, rows = 6;
  const cw = w / cols, ch = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const gx = c * cw, gy = r * ch;
      const g = ctx.createLinearGradient(gx, gy, gx + cw, gy + ch);
      const shift = (rand() - 0.5) * 18;
      g.addColorStop(0, `rgb(${(62 + shift) | 0},${(96 + shift) | 0},${(126 + shift) | 0})`);
      g.addColorStop(1, `rgb(${(36 + shift) | 0},${(60 + shift) | 0},${(82 + shift) | 0})`);
      ctx.fillStyle = g;
      ctx.fillRect(gx + 2, gy + 2, cw - 4, ch - 4);

      if (rand() > 0.45) {
        eCtx.fillStyle = rand() > 0.5 ? '#ffdf9e' : '#ffe9be';
        eCtx.fillRect(gx + 4, gy + 10, cw - 8, ch - 18);
      }
    }
  }
  // Spandrel bands
  for (let r = 0; r < rows; r++) {
    ctx.fillStyle = '#243444';
    ctx.fillRect(0, r * ch, w, 9);
  }
  return {
    map: toTexture(cCol, 0.08, 0.1, true),
    emissiveMap: toTexture(cEmit, 0.08, 0.1, true)
  };
}

/**
 * Granite Plaza Tile Paving (红星广场/图书馆广场石材铺装)
 */
function createPlazaTexture() {
  const w = 512, h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const rand = seededRand(505);
  ctx.fillStyle = '#cfc7b7';
  ctx.fillRect(0, 0, w, h);

  const n = 8;
  const step = w / n;
  for (let r = 0; r < n; r++) {
    for (let col = 0; col < n; col++) {
      const v = (rand() - 0.5) * 16;
      const warm = (r + col) % 4 === 0 ? 8 : 0;
      ctx.fillStyle = `rgb(${(212 + v + warm) | 0},${(202 + v + warm * 0.5) | 0},${(184 + v) | 0})`;
      ctx.fillRect(col * step + 1, r * step + 1, step - 2, step - 2);
    }
  }
  // Subtle geometric accent strips
  ctx.strokeStyle = 'rgba(130,115,92,0.38)';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, w - 4, h - 4);
  return toTexture(c, 0.09, 0.09, true);
}

/**
 * High-contrast Asphalt & Multi-Lane Marked Road Texture (公学北路 / 轩辕大道 / 校园干道)
 */
function createAsphaltTexture(withLine: boolean) {
  const w = 512, h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const rand = seededRand(606);
  ctx.fillStyle = '#2d3138';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) {
    const x = rand() * w, y = rand() * h;
    const g = 38 + Math.floor(rand() * 28);
    ctx.fillStyle = `rgb(${g},${g + 2},${g + 5})`;
    ctx.fillRect(x, y, 2.5, 2.5);
  }
  // Subtle light-grey concrete curbstones on both outer edges
  ctx.fillStyle = '#b9b4a8';
  ctx.fillRect(0, 0, 18, h);
  ctx.fillRect(w - 18, 0, 18, h);
  ctx.fillStyle = '#7e7a70';
  ctx.fillRect(18, 0, 3, h);
  ctx.fillRect(w - 21, 0, 3, h);

  if (withLine) {
    // Crisp white solid edge lines
    ctx.fillStyle = 'rgba(246,246,242,0.92)';
    ctx.fillRect(28, 0, 7, h);
    ctx.fillRect(w - 35, 0, 7, h);
    // Dashed white lane dividers
    ctx.fillStyle = 'rgba(240,240,236,0.75)';
    for (let y = 20; y < h; y += 96) {
      ctx.fillRect(w * 0.27, y, 5, 48);
      ctx.fillRect(w * 0.73 - 5, y, 5, 48);
    }
    // Crisp double yellow centerlines!
    ctx.fillStyle = 'rgba(246,196,58,0.95)';
    ctx.fillRect(w / 2 - 9, 0, 6, h);
    ctx.fillRect(w / 2 + 3, 0, 6, h);
  } else {
    // Campus secondary road: crisp white edge lines + dashed white centerline
    ctx.fillStyle = 'rgba(240,240,235,0.78)';
    ctx.fillRect(26, 0, 5, h);
    ctx.fillRect(w - 31, 0, 5, h);
    for (let y = 24; y < h; y += 108) {
      ctx.fillRect(w / 2 - 3, y, 6, 52);
    }
  }
  return toTexture(c, 1, 1, true);
}

/**
 * Warm Sandstone-Brick Campus Pedestrian Walkway Texture (with stone curb borders)
 */
function createWalkwayTexture() {
  const w = 256, h = 256;
  const [c, ctx] = makeCanvas(w, h);
  const rand = seededRand(619);
  ctx.fillStyle = '#d3c1a2';
  ctx.fillRect(0, 0, w, h);

  const rows = 12, cols = 6;
  const rw = w / cols, rh = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const v = (rand() - 0.5) * 18;
      ctx.fillStyle = `rgb(${(214 + v) | 0},${(194 + v * 0.9) | 0},${(160 + v * 0.75) | 0})`;
      ctx.fillRect(col * rw + 1.5, r * rh + 1.5, rw - 3, rh - 3);
    }
  }
  // Crisp light granite curb borders
  ctx.fillStyle = '#ebe3d4';
  ctx.fillRect(0, 0, 14, h);
  ctx.fillRect(w - 14, 0, 14, h);
  return toTexture(c, 1, 1, true);
}

/**
 * Striped Football Turf & Running Track Texture
 */
function createTurfTexture() {
  const w = 512, h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const stripes = 12;
  const sh = h / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#3a7d44' : '#458e4f';
    ctx.fillRect(0, i * sh, w, sh);
  }
  // Crisp white pitch lines
  ctx.strokeStyle = 'rgba(255,255,255,0.88)';
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 24, w - 48, h - 48);
  ctx.beginPath();
  ctx.moveTo(24, h / 2);
  ctx.lineTo(w - 24, h / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeRect(w / 2 - 110, 24, 220, 74);
  ctx.strokeRect(w / 2 - 110, h - 98, 220, 74);
  return toTexture(c, 1, 1, true);
}

function createTrackTexture() {
  const w = 256, h = 256;
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#a84232';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255,250,245,0.65)';
  ctx.lineWidth = 2;
  for (let i = 1; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo((w / 8) * i, 0);
    ctx.lineTo((w / 8) * i, h);
    ctx.stroke();
  }
  return toTexture(c, 0.08, 0.08, true);
}

function createGreenRoofTexture() {
  const w = 256, h = 256;
  const [c, ctx] = makeCanvas(w, h);
  const rand = seededRand(707);
  // Real 720yun drone color: signature teal-slate-green waterproofing / roof garden deck!
  ctx.fillStyle = '#3f6760';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 2000; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(92,136,124,0.3)' : 'rgba(42,74,68,0.32)';
    ctx.fillRect(rand() * w, rand() * h, 4, 4);
  }
  ctx.strokeStyle = 'rgba(218,212,198,0.58)';
  ctx.lineWidth = 6;
  ctx.strokeRect(18, 18, w - 36, h - 36);
  return toTexture(c, 0.06, 0.06, true);
}

export function createMaterialPalette(): MaterialPalette {
  const sand = createSandstoneTextures();
  // Real 720yun drone palette: clean light warm cream-beige stone for teaching/colleges/library!
  const split = createFacadeTextures([236, 228, 210], 5, 4, 201, false);
  const splitWarm = createFacadeTextures([224, 206, 174], 4, 4, 202, false);
  const taupe = createFacadeTextures([186, 158, 124], 5, 4, 205, false);
  const dorm = createFacadeTextures([238, 228, 204], 6, 4, 203, true);
  const red = createRedBrickTextures();
  const glass = createCurtainGlassTextures();

  const sandstone = new THREE.MeshStandardMaterial({
    map: sand.map,
    bumpMap: sand.bumpMap,
    bumpScale: 0.25,
    roughness: 0.88,
    metalness: 0.02
  });

  const sandstoneDark = new THREE.MeshStandardMaterial({
    map: sand.map,
    bumpMap: sand.bumpMap,
    bumpScale: 0.28,
    color: new THREE.Color('#c5ad86'),
    roughness: 0.92,
    metalness: 0.02
  });

  const splitBrick = new THREE.MeshStandardMaterial({
    map: split.map,
    bumpMap: split.bumpMap,
    bumpScale: 0.14,
    emissive: new THREE.Color('#ffcb77'),
    emissiveMap: split.emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.78,
    metalness: 0.04
  });

  const splitBrickWarm = new THREE.MeshStandardMaterial({
    map: splitWarm.map,
    bumpMap: splitWarm.bumpMap,
    bumpScale: 0.16,
    emissive: new THREE.Color('#ffc46b'),
    emissiveMap: splitWarm.emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.76,
    metalness: 0.05
  });

  const taupeTower = new THREE.MeshStandardMaterial({
    map: taupe.map,
    bumpMap: taupe.bumpMap,
    bumpScale: 0.16,
    emissive: new THREE.Color('#ffc46b'),
    emissiveMap: taupe.emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.78,
    metalness: 0.05
  });

  const dormFacade = new THREE.MeshStandardMaterial({
    map: dorm.map,
    bumpMap: dorm.bumpMap,
    bumpScale: 0.14,
    emissive: new THREE.Color('#ffd38a'),
    emissiveMap: dorm.emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.8,
    metalness: 0.03
  });

  const dormRoofCharcoal = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3b4048'),
    roughness: 0.84,
    metalness: 0.12
  });

  const redBrick = new THREE.MeshStandardMaterial({
    map: red.map,
    bumpMap: red.bumpMap,
    bumpScale: 0.2,
    roughness: 0.85,
    metalness: 0.02
  });

  const oldlacePlaster = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ece0c8'),
    roughness: 0.82,
    metalness: 0.02
  });

  const glassCurtain = new THREE.MeshStandardMaterial({
    map: glass.map,
    color: new THREE.Color('#8eb4cf'),
    emissive: new THREE.Color('#e8b462'),
    emissiveMap: glass.emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.18,
    metalness: 0.35,
    envMapIntensity: 1.1
  });

  const glassSkylight = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#7ca8c4'),
    roughness: 0.12,
    metalness: 0.25,
    transmission: 0.42,
    transparent: true,
    opacity: 0.82
  });

  const roofConcrete = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#cfc6b4'),
    roughness: 0.9,
    metalness: 0.02
  });

  const roofGreen = new THREE.MeshStandardMaterial({
    map: createGreenRoofTexture(),
    roughness: 0.92,
    metalness: 0.0
  });

  const roofMetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d3b47e'),
    roughness: 0.48,
    metalness: 0.35
  });

  const plazaStone = new THREE.MeshStandardMaterial({
    map: createPlazaTexture(),
    roughness: 0.85,
    metalness: 0.02,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });

  const asphalt = new THREE.MeshStandardMaterial({
    map: createAsphaltTexture(false),
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3
  });

  const asphaltMarked = new THREE.MeshStandardMaterial({
    map: createAsphaltTexture(true),
    roughness: 0.86,
    metalness: 0.05,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4
  });

  const footpath = new THREE.MeshStandardMaterial({
    map: createWalkwayTexture(),
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });

  const trackRed = new THREE.MeshStandardMaterial({
    map: createTrackTexture(),
    roughness: 0.82,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });

  const turfGreen = new THREE.MeshStandardMaterial({
    map: createTurfTexture(),
    roughness: 0.92,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3
  });

  const courtBlue = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3c6e8f'),
    roughness: 0.78,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3
  });

  const contextBldg = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d8cab0'),
    roughness: 0.86,
    metalness: 0.02
  });

  const bronze = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#6b4d2e'),
    roughness: 0.36,
    metalness: 0.78
  });

  const goldSign = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#e8be5a'),
    emissive: new THREE.Color('#c9942a'),
    emissiveIntensity: 0.22,
    roughness: 0.28,
    metalness: 0.82
  });

  const darkSteel = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3a3e44'),
    roughness: 0.45,
    metalness: 0.72
  });

  const emissiveMaterials = [splitBrick, splitBrickWarm, taupeTower, dormFacade, glassCurtain];

  return {
    sandstone,
    sandstoneDark,
    splitBrick,
    splitBrickWarm,
    taupeTower,
    dormFacade,
    dormRoofCharcoal,
    redBrick,
    oldlacePlaster,
    glassCurtain,
    glassSkylight,
    roofConcrete,
    roofGreen,
    roofMetal,
    plazaStone,
    asphalt,
    asphaltMarked,
    footpath,
    trackRed,
    turfGreen,
    courtBlue,
    contextBldg,
    bronze,
    goldSign,
    darkSteel,
    emissiveMaterials,
    setNightIntensity(factor: number) {
      // factor in [0, 1] where 1 is deep night
      splitBrick.emissiveIntensity = factor * 0.92;
      splitBrickWarm.emissiveIntensity = factor * 0.86;
      taupeTower.emissiveIntensity = factor * 0.95;
      dormFacade.emissiveIntensity = factor * 1.05;
      glassCurtain.emissiveIntensity = factor * 0.48;
      goldSign.emissiveIntensity = 0.22 + factor * 0.72;
    }
  };
}
