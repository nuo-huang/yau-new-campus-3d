import * as THREE from 'three';

export interface MaterialPalette {
  sandstone: THREE.MeshStandardMaterial;
  sandstoneDark: THREE.MeshStandardMaterial;
  thadPlainStone: THREE.MeshStandardMaterial;
  libraryWall: THREE.MeshStandardMaterial;
  teachingLatticeWall: THREE.MeshStandardMaterial;
  splitBrick: THREE.MeshStandardMaterial;
  splitBrickWarm: THREE.MeshStandardMaterial;
  taupeTower: THREE.MeshStandardMaterial;
  dormFacade: THREE.MeshStandardMaterial;
  dormRoofCharcoal: THREE.MeshStandardMaterial;
  greyBrick: THREE.MeshStandardMaterial;
  redBrick: THREE.MeshStandardMaterial;
  darkTimber: THREE.MeshStandardMaterial;
  oldlacePlaster: THREE.MeshStandardMaterial;
  glassCurtain: THREE.MeshStandardMaterial;
  glassSkylight: THREE.MeshPhysicalMaterial;
  roofConcrete: THREE.MeshStandardMaterial;
  roofSage: THREE.MeshStandardMaterial;
  roofGreen: THREE.MeshStandardMaterial;
  roofMetal: THREE.MeshStandardMaterial;
  plazaStone: THREE.MeshStandardMaterial;
  plazaCream: THREE.MeshStandardMaterial;
  terracottaPath: THREE.MeshStandardMaterial;
  asphalt: THREE.MeshStandardMaterial;
  asphaltMarked: THREE.MeshStandardMaterial;
  asphaltJunction: THREE.MeshStandardMaterial;
  cycleway: THREE.MeshStandardMaterial;
  footpath: THREE.MeshStandardMaterial;
  fenceMesh: THREE.MeshStandardMaterial;
  trackRed: THREE.MeshStandardMaterial;
  turfGreen: THREE.MeshStandardMaterial;
  courtBlue: THREE.MeshStandardMaterial;
  contextBldg: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial;
  goldSign: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  terrainDetail: THREE.CanvasTexture;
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
 * Rich golden-ochre Yan'an native chiseled yellow sandstone (Photos 1, 2, 3, 5)
 */
function createSandstoneTextures() {
  const w = 512, h = 512;
  const [cCol, ctx] = makeCanvas(w, h);
  const [cBump, bCtx] = makeCanvas(w, h);
  const rand = seededRand(101);

  ctx.fillStyle = '#9a7842';
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#383838';
  bCtx.fillRect(0, 0, w, h);

  const rows = 14;
  const rowH = h / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const offset = (r % 2) * 42;
    let x = -offset;
    while (x < w) {
      const bw = 54 + Math.floor(rand() * 48);
      const tone = (rand() - 0.5) * 34;
      const cr = Math.min(255, Math.max(0, 196 + tone));
      const cg = Math.min(255, Math.max(0, 155 + tone * 0.85));
      const cb = Math.min(255, Math.max(0, 88 + tone * 0.6));

      ctx.fillStyle = `rgb(${cr | 0},${cg | 0},${cb | 0})`;
      ctx.fillRect(x + 1.5, y + 1.5, bw - 3, rowH - 3);

      // Hand-chiseled stone grain
      for (let g = 0; g < 22; g++) {
        const gx = x + 3 + rand() * (bw - 6);
        const gy = y + 3 + rand() * (rowH - 6);
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,240,200,0.16)' : 'rgba(92,66,28,0.18)';
        ctx.fillRect(gx, gy, 5 + rand() * 9, 2);
      }

      const bh = 165 + Math.floor((rand() - 0.5) * 70);
      bCtx.fillStyle = `rgb(${bh},${bh},${bh})`;
      bCtx.fillRect(x + 2, y + 2, bw - 4, rowH - 4);
      x += bw;
    }
  }
  return {
    map: toTexture(cCol, 0.16, 0.16, true),
    bumpMap: toTexture(cBump, 0.16, 0.16, false)
  };
}

/**
 * Plain horizontal split-face grey-beige THAD stone block texture (Photos 1, 3, 5)
 * Used on Library portal, buttresses, parapets, and solid masonry surfaces.
 */
function createThadSplitStoneTextures() {
  const w = 512, h = 512;
  const [cCol, ctx] = makeCanvas(w, h);
  const [cBump, bCtx] = makeCanvas(w, h);
  const rand = seededRand(118);

  ctx.fillStyle = '#9a9180';
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#484848';
  bCtx.fillRect(0, 0, w, h);

  const rows = 24;
  const rowH = h / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const off = (r % 2) * 32;
    for (let x = -64; x < w + 64; x += 64) {
      const v = (rand() - 0.5) * 18;
      ctx.fillStyle = `rgb(${(184 + v) | 0},${(174 + v * 0.95) | 0},${(153 + v * 0.85) | 0})`;
      ctx.fillRect(x + off + 1, y + 1, 62, rowH - 2);
      const bh = (175 + v) | 0;
      bCtx.fillStyle = `rgb(${bh},${bh},${bh})`;
      bCtx.fillRect(x + off + 1.5, y + 1.5, 61, rowH - 3);
    }
  }
  return {
    map: toTexture(cCol, 0.14, 0.14, true),
    bumpMap: toTexture(cBump, 0.14, 0.14, false)
  };
}

/**
 * Photo 1 & 3 exact Library upper-story facade:
 * Muted grey-beige split-stone courses with rhythmic clusters of 3-4 small deeply recessed dark square punch-windows!
 */
function createLibraryFacadeTextures() {
  const w = 512, h = 512;
  const [cCol, ctx] = makeCanvas(w, h);
  const [cBump, bCtx] = makeCanvas(w, h);
  const [cEmit, eCtx] = makeCanvas(w, h);
  const rand = seededRand(211);

  ctx.fillStyle = '#b9ae98';
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#959595';
  bCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  // Horizontal split-face stone courses
  for (let y = 0; y < h; y += 8) {
    const v = (rand() - 0.5) * 12;
    ctx.fillStyle = `rgb(${(184 + v) | 0},${(174 + v) | 0},${(152 + v) | 0})`;
    ctx.fillRect(0, y, w, 7);
    bCtx.fillStyle = '#707070';
    bCtx.fillRect(0, y + 7, w, 1);
  }

  const stories = 4;
  const sh = h / stories;
  for (let r = 0; r < stories; r++) {
    const fy = r * sh;
    // Crisp stone belt course between floors
    ctx.fillStyle = '#a59b86';
    ctx.fillRect(0, fy, w, 6);
    ctx.fillStyle = '#cfc6b3';
    ctx.fillRect(0, fy + 6, w, 4);

    // 4 rhythmic clusters of 3 narrow deeply recessed punch-windows (EXACTLY Photo 3!)
    const clusters = 4;
    const cw = w / clusters;
    for (let c = 0; c < clusters; c++) {
      const cx = c * cw + 18;
      for (let k = 0; k < 3; k++) {
        const wx = cx + k * 28;
        const wy = fy + sh * 0.24;
        const ww = 20;
        const wh = sh * 0.38;
        // Deep recessed shadow reveal
        ctx.fillStyle = '#242220';
        ctx.fillRect(wx - 2, wy - 3, ww + 4, wh + 4);
        ctx.fillStyle = '#2d3a45';
        ctx.fillRect(wx, wy, ww, wh);
        // Stone sill
        ctx.fillStyle = '#d4cbb8';
        ctx.fillRect(wx - 2, wy + wh + 1, ww + 4, 4);
        bCtx.fillStyle = '#181818';
        bCtx.fillRect(wx, wy, ww, wh);

        if (rand() > 0.35) {
          eCtx.fillStyle = rand() > 0.5 ? '#ffd485' : '#ffbe62';
          eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        }
      }
    }
  }

  return {
    map: toTexture(cCol, 0.055, 0.072, true),
    bumpMap: toTexture(cBump, 0.055, 0.072, false),
    emissiveMap: toTexture(cEmit, 0.055, 0.072, true)
  };
}

/**
 * Photo 5 exact 4#/5#/1#/2# Teaching Building facade:
 * Warm grey-beige split-stone with signature 5x5 perforated square lattice screens (方格花窗)
 * alternating with recessed dark vertical window strips!
 */
function createTeachingLatticeTextures() {
  const w = 512, h = 512;
  const [cCol, ctx] = makeCanvas(w, h);
  const [cBump, bCtx] = makeCanvas(w, h);
  const [cEmit, eCtx] = makeCanvas(w, h);
  const rand = seededRand(229);

  ctx.fillStyle = '#c5ba9f';
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#909090';
  bCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y += 8) {
    const v = (rand() - 0.5) * 12;
    ctx.fillStyle = `rgb(${(196 + v) | 0},${(185 + v) | 0},${(160 + v) | 0})`;
    ctx.fillRect(0, y, w, 7);
  }

  const rows = 4;
  const rh = h / rows;
  const cols = 4;
  const cw = w / cols;
  for (let r = 0; r < rows; r++) {
    const fy = r * rh;
    ctx.fillStyle = 'rgba(130,118,95,0.28)';
    ctx.fillRect(0, fy, w, 6);

    for (let c = 0; c < cols; c++) {
      const fx = c * cw;
      if ((r + c) % 2 === 0) {
        // Signature 5x5 perforated square concrete lattice screen (Photo 5!)
        const padX = 16, padY = 18;
        const gw = cw - padX * 2, gh = rh - padY * 2;
        const gx = gw / 5, gy = gh / 5;
        for (let lr = 0; lr < 5; lr++) {
          for (let lc = 0; lc < 5; lc++) {
            const hx = fx + padX + lc * gx + 2.5;
            const hy = fy + padY + lr * gy + 2.5;
            ctx.fillStyle = '#2b2824';
            ctx.fillRect(hx, hy, gx - 5, gy - 5);
            bCtx.fillStyle = '#151515';
            bCtx.fillRect(hx, hy, gx - 5, gy - 5);
            if (rand() > 0.55) {
              eCtx.fillStyle = '#ffcc70';
              eCtx.fillRect(hx + 1, hy + 1, gx - 7, gy - 7);
            }
          }
        }
      } else {
        // Recessed vertical dark classroom window bay
        const wx = fx + 18, wy = fy + 20, ww = cw - 36, wh = rh * 0.62;
        ctx.fillStyle = '#252628';
        ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
        ctx.fillStyle = '#2f4150';
        ctx.fillRect(wx, wy, ww, wh);
        ctx.fillStyle = '#4e4c48';
        ctx.fillRect(wx + ww * 0.33, wy, 3, wh);
        ctx.fillRect(wx + ww * 0.66, wy, 3, wh);
        bCtx.fillStyle = '#222222';
        bCtx.fillRect(wx, wy, ww, wh);
        if (rand() > 0.35) {
          eCtx.fillStyle = '#ffd588';
          eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        }
      }
    }
  }

  return {
    map: toTexture(cCol, 0.055, 0.072, true),
    bumpMap: toTexture(cBump, 0.055, 0.072, false),
    emissiveMap: toTexture(cEmit, 0.055, 0.072, true)
  };
}

/**
 * Clean architectural stone facade for Colleges, Admin, Information Tower & Dorms (Photos 6 & 7)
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

  ctx.fillStyle = `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`;
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#929292';
  bCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  // Subtle horizontal stone panel joints
  for (let y = 0; y < h; y += 16) {
    const delta = (rand() - 0.5) * 10;
    ctx.fillStyle = `rgba(${delta > 0 ? 255 : 70},${delta > 0 ? 248 : 60},${delta > 0 ? 232 : 45},${Math.abs(delta) / 140})`;
    ctx.fillRect(0, y, w, 14);
    bCtx.fillStyle = '#757575';
    bCtx.fillRect(0, y + 14, w, 1.5);
  }

  const cellW = w / windowCols;
  const cellH = h / windowRows;

  for (let r = 0; r < windowRows; r++) {
    const fy = r * cellH;
    // Crisp recessed floor shadow & belt band
    ctx.fillStyle = 'rgba(110,100,82,0.22)';
    ctx.fillRect(0, fy, w, 6);
    ctx.fillStyle = 'rgba(255,250,238,0.26)';
    ctx.fillRect(0, fy + 6, w, 3);

    for (let c = 0; c < windowCols; c++) {
      const fx = c * cellW;
      const padX = cellW * (hasBalcony ? 0.14 : 0.19);
      const padTop = cellH * 0.18;
      const winW = cellW - padX * 2;
      const winH = cellH * (hasBalcony ? 0.54 : 0.54);

      // Deep dark recessed reveal (matching Photos 6 & 7!)
      ctx.fillStyle = '#252627';
      ctx.fillRect(fx + padX - 2, fy + padTop - 3, winW + 4, winH + 4);

      const grad = ctx.createLinearGradient(fx + padX, fy + padTop, fx + padX, fy + padTop + winH);
      grad.addColorStop(0, '#27343f');
      grad.addColorStop(0.55, '#354857');
      grad.addColorStop(1, '#1f2830');
      ctx.fillStyle = grad;
      ctx.fillRect(fx + padX, fy + padTop, winW, winH);

      // Crisp dark mullion
      ctx.fillStyle = '#4c4944';
      ctx.fillRect(fx + padX + winW * 0.5 - 1.5, fy + padTop, 3, winH);
      ctx.fillRect(fx + padX, fy + padTop + winH * 0.36, winW, 2.5);

      ctx.fillStyle = '#ded6c4';
      ctx.fillRect(fx + padX - 3, fy + padTop + winH + 1, winW + 6, 4);
      bCtx.fillStyle = '#252525';
      bCtx.fillRect(fx + padX, fy + padTop, winW, winH);

      if (hasBalcony) {
        const railY = fy + padTop + winH * 0.56;
        ctx.fillStyle = 'rgba(218,210,192,0.9)';
        ctx.fillRect(fx + padX - 2, railY, winW + 4, 4);
        ctx.fillStyle = 'rgba(52,50,48,0.45)';
        ctx.fillRect(fx + padX, railY + 4, winW, winH * 0.44);
      }

      const litRoll = rand();
      if (litRoll > 0.38) {
        eCtx.fillStyle = litRoll > 0.72 ? '#ffd98a' : '#ffbf66';
        eCtx.fillRect(fx + padX + 2, fy + padTop + 2, winW - 4, winH - 4);
        eCtx.fillStyle = '#181008';
        eCtx.fillRect(fx + padX + winW * 0.5 - 1.5, fy + padTop, 3, winH);
      }
    }
  }

  return {
    map: toTexture(cCol, 0.058, 0.075, true),
    bumpMap: toTexture(cBump, 0.058, 0.075, false),
    emissiveMap: toTexture(cEmit, 0.058, 0.075, true)
  };
}

/**
 * Northern Shaanxi weathered grey-brick masonry (Photo 5 — 1941 Second Gate piers!)
 */
function createBrickTextures(baseR: number, baseG: number, baseB: number, seed: number) {
  const w = 512, h = 512;
  const [cCol, ctx] = makeCanvas(w, h);
  const [cBump, bCtx] = makeCanvas(w, h);
  const rand = seededRand(seed);

  ctx.fillStyle = '#a29b90';
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#383838';
  bCtx.fillRect(0, 0, w, h);

  const rows = 26;
  const rowH = h / rows;
  const bw = 46;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const off = (r % 2) * (bw * 0.5);
    for (let x = -bw; x < w + bw; x += bw) {
      const v = (rand() - 0.5) * 30;
      ctx.fillStyle = `rgb(${(baseR + v) | 0},${(baseG + v * 0.85) | 0},${(baseB + v * 0.75) | 0})`;
      ctx.fillRect(x + off + 1.5, y + 1.5, bw - 3, rowH - 3);
      const bh = (180 + v) | 0;
      bCtx.fillStyle = `rgb(${bh},${bh},${bh})`;
      bCtx.fillRect(x + off + 2, y + 2, bw - 4, rowH - 4);
    }
  }
  return {
    map: toTexture(cCol, 0.18, 0.18, true),
    bumpMap: toTexture(cBump, 0.18, 0.18, false)
  };
}

/**
 * Architectural Blue-Tinted Reflective Curtain Glass (Photos 1 & 3 — Library Atrium!)
 */
function createCurtainGlassTextures() {
  const w = 512, h = 512;
  const [cCol, ctx] = makeCanvas(w, h);
  const [cEmit, eCtx] = makeCanvas(w, h);
  const rand = seededRand(404);

  ctx.fillStyle = '#2d4e6e';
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
      g.addColorStop(0, `rgb(${(72 + shift) | 0},${(112 + shift) | 0},${(148 + shift) | 0})`);
      g.addColorStop(1, `rgb(${(42 + shift) | 0},${(72 + shift) | 0},${(104 + shift) | 0})`);
      ctx.fillStyle = g;
      ctx.fillRect(gx + 2, gy + 2, cw - 4, ch - 4);

      if (rand() > 0.45) {
        eCtx.fillStyle = rand() > 0.5 ? '#ffdf9e' : '#ffe9be';
        eCtx.fillRect(gx + 4, gy + 10, cw - 8, ch - 18);
      }
    }
  }
  for (let r = 0; r < rows; r++) {
    ctx.fillStyle = '#233547';
    ctx.fillRect(0, r * ch, w, 7);
  }
  return {
    map: toTexture(cCol, 0.08, 0.1, true),
    emissiveMap: toTexture(cEmit, 0.08, 0.1, true)
  };
}

/**
 * Photo 1 & 2 exact Granite Plaza Paving (slate-grey outer tiles OR warm cream-tan central carpet!)
 */
function createPlazaStoneTexture(baseRgb: [number, number, number], seed: number) {
  const w = 512, h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const rand = seededRand(seed);
  // Crisp dark stone grout joints
  ctx.fillStyle = `rgb(${(baseRgb[0] - 42) | 0},${(baseRgb[1] - 42) | 0},${(baseRgb[2] - 42) | 0})`;
  ctx.fillRect(0, 0, w, h);

  const rows = 8, cols = 8;
  const sw = w / cols, sh = h / rows;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (sw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const v = (rand() - 0.5) * 20;
      ctx.fillStyle = `rgb(${(baseRgb[0] + v) | 0},${(baseRgb[1] + v) | 0},${(baseRgb[2] + v) | 0})`;
      ctx.fillRect(col * sw + off + 1.5, r * sh + 1.5, sw - 3, sh - 3);
      // Natural granite speckle
      for (let k = 0; k < 14; k++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(40,40,40,0.08)';
        ctx.fillRect(col * sw + off + 3 + rand() * (sw - 6), r * sh + 3 + rand() * (sh - 6), 4, 3);
      }
    }
  }
  return toTexture(c, 0.14, 0.14, true);
}

/**
 * Subtle organic terrain grass/soil grain texture so campus lawns NEVER look like flat plastic!
 */
function createTerrainDetailTexture() {
  const w = 512, h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const rand = seededRand(909);
  ctx.fillStyle = '#dcdcdc';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 18000; i++) {
    const x = rand() * w, y = rand() * h;
    const g = 192 + Math.floor((rand() - 0.5) * 64);
    ctx.fillStyle = `rgb(${g},${g + 4},${g - 2})`;
    ctx.fillRect(x, y, 2 + rand() * 3, 2 + rand() * 3);
  }
  return toTexture(c, 160, 160, false);
}

function createAsphaltTexture(withLine: boolean) {
  const w = 512, h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const rand = seededRand(606);
  ctx.fillStyle = '#2a2e34';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) {
    const x = rand() * w, y = rand() * h;
    const g = 34 + Math.floor(rand() * 26);
    ctx.fillStyle = `rgb(${g},${g + 2},${g + 5})`;
    ctx.fillRect(x, y, 2.5, 2.5);
  }
  // Light-grey concrete curbstones
  ctx.fillStyle = '#c2bdb2';
  ctx.fillRect(0, 0, 18, h);
  ctx.fillRect(w - 18, 0, 18, h);
  ctx.fillStyle = '#737068';
  ctx.fillRect(18, 0, 3, h);
  ctx.fillRect(w - 21, 0, 3, h);

  if (withLine) {
    ctx.fillStyle = 'rgba(246,246,242,0.92)';
    ctx.fillRect(28, 0, 7, h);
    ctx.fillRect(w - 35, 0, 7, h);
    ctx.fillStyle = 'rgba(240,240,236,0.75)';
    for (let y = 20; y < h; y += 96) {
      ctx.fillRect(w * 0.27, y, 5, 48);
      ctx.fillRect(w * 0.73 - 5, y, 5, 48);
    }
    ctx.fillStyle = 'rgba(246,196,58,0.95)';
    ctx.fillRect(w / 2 - 9, 0, 6, h);
    ctx.fillRect(w / 2 + 3, 0, 6, h);
  } else {
    // Clean campus internal asphalt road: crisp stone curbs, NO bright highway dashed center lines (Photos 6 & 7!)
    ctx.fillStyle = 'rgba(215,212,205,0.42)';
    ctx.fillRect(24, 0, 3, h);
    ctx.fillRect(w - 27, 0, 3, h);
  }
  return toTexture(c, 1, 1, true);
}

function createAsphaltPlainTexture() {
  const w = 512, h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const rand = seededRand(606);
  ctx.fillStyle = '#2a2e34';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) {
    const x = rand() * w, y = rand() * h;
    const g = 34 + Math.floor(rand() * 26);
    ctx.fillStyle = `rgb(${g},${g + 2},${g + 5})`;
    ctx.fillRect(x, y, 2.5, 2.5);
  }
  return toTexture(c, 1, 1, true);
}

function createFenceMeshTexture() {
  const w = 128, h = 128;
  const [c, ctx] = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(42, 74, 52, 0.88)';
  ctx.lineWidth = 3;
  const step = 16;
  for (let i = -h; i < w + h; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + h, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i, h);
    ctx.lineTo(i + h, 0);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWalkwayTexture(baseRgb: [number, number, number], seed: number) {
  const w = 256, h = 256;
  const [c, ctx] = makeCanvas(w, h);
  const rand = seededRand(seed);
  ctx.fillStyle = `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`;
  ctx.fillRect(0, 0, w, h);

  const rows = 12, cols = 6;
  const rw = w / cols, rh = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const v = (rand() - 0.5) * 20;
      ctx.fillStyle = `rgb(${(baseRgb[0] + v) | 0},${(baseRgb[1] + v * 0.9) | 0},${(baseRgb[2] + v * 0.85) | 0})`;
      ctx.fillRect(col * rw + 1.5, r * rh + 1.5, rw - 3, rh - 3);
    }
  }
  ctx.fillStyle = '#d6d2c8';
  ctx.fillRect(0, 0, 12, h);
  ctx.fillRect(w - 12, 0, 12, h);
  return toTexture(c, 1, 1, true);
}

function createTurfTexture() {
  const w = 512, h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const stripes = 12;
  const sh = h / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#3a7d3e' : '#4a944a';
    ctx.fillRect(0, i * sh, w, sh);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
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
  ctx.fillStyle = '#9e3b2e';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255,250,245,0.68)';
  ctx.lineWidth = 2;
  for (let i = 1; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo((w / 8) * i, 0);
    ctx.lineTo((w / 8) * i, h);
    ctx.stroke();
  }
  return toTexture(c, 0.08, 0.08, true);
}

/**
 * Clean natural waterproof/gravel roof texture (NO ugly repeating giant box lines!)
 */
function createCleanRoofTexture(baseRgb: [number, number, number], seed: number) {
  const w = 256, h = 256;
  const [c, ctx] = makeCanvas(w, h);
  const rand = seededRand(seed);
  ctx.fillStyle = `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 3500; i++) {
    const v = (rand() - 0.5) * 24;
    ctx.fillStyle = `rgba(${(baseRgb[0] + v) | 0},${(baseRgb[1] + v) | 0},${(baseRgb[2] + v) | 0},0.45)`;
    ctx.fillRect(rand() * w, rand() * h, 3, 3);
  }
  return toTexture(c, 0.08, 0.08, true);
}

export function createMaterialPalette(): MaterialPalette {
  const sand = createSandstoneTextures();
  const thadPlain = createThadSplitStoneTextures();
  const libTex = createLibraryFacadeTextures();
  const teachTex = createTeachingLatticeTextures();
  const split = createFacadeTextures([208, 200, 184], 5, 4, 201, false);
  const splitWarm = createFacadeTextures([198, 184, 158], 4, 4, 202, false);
  const taupe = createFacadeTextures([172, 148, 118], 5, 4, 205, false);
  const dorm = createFacadeTextures([224, 214, 192], 6, 4, 203, true);
  const greyBr = createBrickTextures(122, 120, 114, 301);
  const redBr = createBrickTextures(156, 76, 56, 303);
  const glass = createCurtainGlassTextures();

  const sandstone = new THREE.MeshStandardMaterial({
    map: sand.map,
    bumpMap: sand.bumpMap,
    bumpScale: 0.32,
    roughness: 0.88,
    metalness: 0.02
  });

  const sandstoneDark = new THREE.MeshStandardMaterial({
    map: sand.map,
    bumpMap: sand.bumpMap,
    bumpScale: 0.34,
    color: new THREE.Color('#c5ae82'),
    roughness: 0.92,
    metalness: 0.02
  });

  const thadPlainStone = new THREE.MeshStandardMaterial({
    map: thadPlain.map,
    bumpMap: thadPlain.bumpMap,
    bumpScale: 0.22,
    roughness: 0.86,
    metalness: 0.02
  });

  const libraryWall = new THREE.MeshStandardMaterial({
    map: libTex.map,
    bumpMap: libTex.bumpMap,
    bumpScale: 0.22,
    emissive: new THREE.Color('#ffcb77'),
    emissiveMap: libTex.emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.84,
    metalness: 0.03
  });

  const teachingLatticeWall = new THREE.MeshStandardMaterial({
    map: teachTex.map,
    bumpMap: teachTex.bumpMap,
    bumpScale: 0.24,
    emissive: new THREE.Color('#ffcb77'),
    emissiveMap: teachTex.emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.84,
    metalness: 0.03
  });

  const splitBrick = new THREE.MeshStandardMaterial({
    map: split.map,
    bumpMap: split.bumpMap,
    bumpScale: 0.16,
    emissive: new THREE.Color('#ffcb77'),
    emissiveMap: split.emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.82,
    metalness: 0.03
  });

  const splitBrickWarm = new THREE.MeshStandardMaterial({
    map: splitWarm.map,
    bumpMap: splitWarm.bumpMap,
    bumpScale: 0.18,
    emissive: new THREE.Color('#ffc46b'),
    emissiveMap: splitWarm.emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.82,
    metalness: 0.04
  });

  const taupeTower = new THREE.MeshStandardMaterial({
    map: taupe.map,
    bumpMap: taupe.bumpMap,
    bumpScale: 0.18,
    emissive: new THREE.Color('#ffc46b'),
    emissiveMap: taupe.emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.82,
    metalness: 0.04
  });

  const dormFacade = new THREE.MeshStandardMaterial({
    map: dorm.map,
    bumpMap: dorm.bumpMap,
    bumpScale: 0.16,
    emissive: new THREE.Color('#ffd38a'),
    emissiveMap: dorm.emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.82,
    metalness: 0.03
  });

  const dormRoofCharcoal = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3b4048'),
    roughness: 0.84,
    metalness: 0.12
  });

  const greyBrick = new THREE.MeshStandardMaterial({
    map: greyBr.map,
    bumpMap: greyBr.bumpMap,
    bumpScale: 0.28,
    roughness: 0.9,
    metalness: 0.02
  });

  const redBrick = new THREE.MeshStandardMaterial({
    map: redBr.map,
    bumpMap: redBr.bumpMap,
    bumpScale: 0.22,
    roughness: 0.86,
    metalness: 0.02
  });

  const darkTimber = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#4f2e22'),
    roughness: 0.78,
    metalness: 0.04
  });

  const oldlacePlaster = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#dfd7c5'),
    roughness: 0.84,
    metalness: 0.02
  });

  const glassCurtain = new THREE.MeshStandardMaterial({
    map: glass.map,
    color: new THREE.Color('#86b0d2'),
    emissive: new THREE.Color('#e8b462'),
    emissiveMap: glass.emissiveMap,
    emissiveIntensity: 0.0,
    roughness: 0.14,
    metalness: 0.42,
    envMapIntensity: 1.25
  });

  const glassSkylight = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#7ca8c4'),
    roughness: 0.12,
    metalness: 0.22,
    transmission: 0.4,
    transparent: true,
    opacity: 0.82
  });

  const roofConcrete = new THREE.MeshStandardMaterial({
    map: createCleanRoofTexture([198, 193, 180], 701),
    roughness: 0.92,
    metalness: 0.02
  });

  const roofSage = new THREE.MeshStandardMaterial({
    map: createCleanRoofTexture([126, 148, 128], 703),
    roughness: 0.92,
    metalness: 0.0
  });

  const roofGreen = new THREE.MeshStandardMaterial({
    map: createCleanRoofTexture([62, 102, 95], 707),
    roughness: 0.9,
    metalness: 0.0
  });

  const roofMetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#c2bdb1'),
    roughness: 0.46,
    metalness: 0.35
  });

  // Photo 1 & 2 exact slate-grey granite outer paving + warm cream-tan central carpet!
  const plazaStone = new THREE.MeshStandardMaterial({
    map: createPlazaStoneTexture([166, 168, 170], 505),
    roughness: 0.86,
    metalness: 0.02,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });

  const plazaCream = new THREE.MeshStandardMaterial({
    map: createPlazaStoneTexture([218, 204, 174], 512),
    roughness: 0.84,
    metalness: 0.02,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });

  // Photo 7 exact terracotta-red curved garden footpaths!
  const terracottaPath = new THREE.MeshStandardMaterial({
    map: createWalkwayTexture([172, 106, 86], 625),
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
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

  // Clean seamless curb-less, line-less asphalt for road intersections & Y-merges (zero crossing curbs or Z-fighting!)
  const asphaltJunction = new THREE.MeshStandardMaterial({
    map: createAsphaltPlainTexture(),
    roughness: 0.87,
    metalness: 0.04,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6
  });

  const cycleway = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#5a5d60'),
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });

  const footpath = new THREE.MeshStandardMaterial({
    map: createWalkwayTexture([194, 186, 172], 619),
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });

  const fenceMesh = new THREE.MeshStandardMaterial({
    map: createFenceMeshTexture(),
    transparent: true,
    alphaTest: 0.18,
    roughness: 0.65,
    metalness: 0.35,
    side: THREE.DoubleSide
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
    color: new THREE.Color('#d2c096'),
    roughness: 0.86,
    metalness: 0.02
  });

  const bronze = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#473b30'),
    roughness: 0.42,
    metalness: 0.72
  });

  const goldSign = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#e8be5a'),
    emissive: new THREE.Color('#c9942a'),
    emissiveIntensity: 0.2,
    roughness: 0.28,
    metalness: 0.82
  });

  const darkSteel = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3a3e44'),
    roughness: 0.45,
    metalness: 0.72
  });

  const terrainDetail = createTerrainDetailTexture();

  const emissiveMaterials = [
    libraryWall,
    teachingLatticeWall,
    splitBrick,
    splitBrickWarm,
    taupeTower,
    dormFacade,
    glassCurtain
  ];

  return {
    sandstone,
    sandstoneDark,
    thadPlainStone,
    libraryWall,
    teachingLatticeWall,
    splitBrick,
    splitBrickWarm,
    taupeTower,
    dormFacade,
    dormRoofCharcoal,
    greyBrick,
    redBrick,
    darkTimber,
    oldlacePlaster,
    glassCurtain,
    glassSkylight,
    roofConcrete,
    roofSage,
    roofGreen,
    roofMetal,
    plazaStone,
    plazaCream,
    terracottaPath,
    asphalt,
    asphaltMarked,
    asphaltJunction,
    cycleway,
    footpath,
    fenceMesh,
    trackRed,
    turfGreen,
    courtBlue,
    contextBldg,
    bronze,
    goldSign,
    darkSteel,
    terrainDetail,
    emissiveMaterials,
    setNightIntensity(factor: number) {
      libraryWall.emissiveIntensity = factor * 0.88;
      teachingLatticeWall.emissiveIntensity = factor * 0.92;
      splitBrick.emissiveIntensity = factor * 0.92;
      splitBrickWarm.emissiveIntensity = factor * 0.86;
      taupeTower.emissiveIntensity = factor * 0.95;
      dormFacade.emissiveIntensity = factor * 1.05;
      glassCurtain.emissiveIntensity = factor * 0.48;
      goldSign.emissiveIntensity = 0.2 + factor * 0.72;
    }
  };
}
