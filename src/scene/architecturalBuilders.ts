import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingData, BuildingPartData, CampusData, Vec2 } from '../types/campus';
import type { MaterialPalette } from './textures';
import type { TerrainSystem } from './terrain';

export interface BuildingBuildResult {
  group: THREE.Group;
  interactables: THREE.Object3D[];
  nightLights: THREE.PointLight[];
  animatedFlags: THREE.Mesh[];
}

const FLOOR_HEIGHT = 3.55;

function ringToShape(ring: Vec2[], holes: Vec2[][] = []): THREE.Shape | null {
  if (!ring || ring.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(ring[0][0], -ring[0][1]);
  for (let i = 1; i < ring.length; i++) {
    shape.lineTo(ring[i][0], -ring[i][1]);
  }
  shape.closePath();

  for (const h of holes) {
    if (!h || h.length < 3) continue;
    const path = new THREE.Path();
    path.moveTo(h[0][0], -h[0][1]);
    for (let i = 1; i < h.length; i++) {
      path.lineTo(h[i][0], -h[i][1]);
    }
    path.closePath();
    shape.holes.push(path);
  }
  return shape;
}

function normalizeExtrudeUVs(geo: THREE.BufferGeometry) {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  if (!pos || !norm || !uv) return;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));

    if (ny > 0.7) {
      uv.setXY(i, x, z);
    } else if (nx > nz) {
      uv.setXY(i, z, y);
    } else {
      uv.setXY(i, x, y);
    }
  }
  uv.needsUpdate = true;
}

function extrudeRing(
  ring: Vec2[],
  holes: Vec2[][],
  height: number,
  yBottom: number,
  wallMat: THREE.Material,
  roofMat: THREE.Material
): THREE.Mesh | null {
  const shape = ringToShape(ring, holes);
  if (!shape || height <= 0.05) return null;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 6
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, yBottom, 0);
  geo.computeVertexNormals();
  normalizeExtrudeUVs(geo);

  const mesh = new THREE.Mesh(geo, [roofMat, wallMat]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function scaleRingAroundCentroid(ring: Vec2[], centroid: Vec2, scale: number): Vec2[] {
  return ring.map(([x, z]) => [
    centroid[0] + (x - centroid[0]) * scale,
    centroid[1] + (z - centroid[1]) * scale
  ]);
}

function ringBounds(ring: Vec2[]) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minZ, maxZ, w: maxX - minX, d: maxZ - minZ };
}

/**
 * Carved stone or signboard calligraphy texture (supports transparent/stone carved text like Photo 3 "圖書館"!)
 */
function createCarvedTextMesh(
  text: string,
  width: number,
  height: number,
  textHex = '#2f2a24',
  bgHex: string | null = null,
  borderHex: string | null = null
): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  if (bgHex) {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  if (borderHex) {
    ctx.strokeStyle = borderHex;
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
  }

  ctx.fillStyle = textHex;
  ctx.font = 'bold 78px "KaiTi", "STKaiti", "FangSong", "Microsoft YaHei", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    transparent: !bgHex,
    roughness: 0.72,
    metalness: 0.1
  });

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  return mesh;
}

/**
 * TRUE 3D SEMICIRCULAR CAVE-DWELLING ARCH WALL (真三维黄砂岩窑洞圆拱长廊)
 */
export function createTrueArchedWallGeometry(
  len: number,
  archHeight: number,
  depth: number,
  bayWidth: number
): THREE.BufferGeometry {
  const count = Math.max(1, Math.floor(len / bayWidth));
  const step = len / count;
  const pierW = Math.min(1.25, step * 0.28);
  const archW = Math.max(1.2, step - pierW);
  const r = archW * 0.5;
  const springY = Math.max(1.0, archHeight - r - 0.85);

  const shape = new THREE.Shape();
  shape.moveTo(-len * 0.5, 0);
  shape.lineTo(len * 0.5, 0);
  shape.lineTo(len * 0.5, archHeight);
  shape.lineTo(-len * 0.5, archHeight);
  shape.closePath();

  for (let i = 0; i < count; i++) {
    const cx = -len * 0.5 + (i + 0.5) * step;
    const hole = new THREE.Path();
    hole.moveTo(cx - r, 0.06);
    hole.lineTo(cx - r, springY);
    hole.absarc(cx, springY, r, Math.PI, 0, true);
    hole.lineTo(cx + r, 0.06);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 12
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  normalizeExtrudeUVs(geo);
  return geo;
}

function normalizeBoxUVs(geo: THREE.BoxGeometry, w: number, h: number, d: number) {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + w * 0.5;
    const y = pos.getY(i) + h * 0.5;
    const z = pos.getZ(i) + d * 0.5;
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));
    if (ny > 0.7) uv.setXY(i, x, z);
    else if (nx > nz) uv.setXY(i, z, y);
    else uv.setXY(i, x, y);
  }
  uv.needsUpdate = true;
}

/**
 * Wrap building perimeter in TRUE 3D semicircular yellow-sandstone cave arches + checkerboard perforated parapet!
 * Optional skipZone excludes a central entrance span (e.g. Library grand staircase opening!).
 */
export function addTruePerimeterArchedColonnade(
  parent: THREE.Group,
  ring: Vec2[],
  baseY: number,
  archHeight: number,
  bayWidth: number,
  pierMat: THREE.Material,
  recessMat: THREE.Material,
  addPerforatedParapet = true,
  eastOpening?: { minX: number; zMin: number; zMax: number }
) {
  const n = ring.length;
  const parapetGeos: THREE.BufferGeometry[] = [];

  const segments: [Vec2, Vec2][] = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    // Split east facade edge around grand entrance staircase opening if requested
    if (eastOpening && a[0] > eastOpening.minX && b[0] > eastOpening.minX && Math.abs(b[1] - a[1]) > 40) {
      const top = a[1] < b[1] ? a : b;
      const bot = a[1] < b[1] ? b : a;
      const xAvg = (a[0] + b[0]) * 0.5;
      segments.push([top, [xAvg, eastOpening.zMin]]);
      segments.push([[xAvg, eastOpening.zMax], bot]);
    } else {
      segments.push([a, b]);
    }
  }

  for (const [a, b] of segments) {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < bayWidth * 1.15) continue;

    const angle = Math.atan2(-dz, dx);
    const mx = (a[0] + b[0]) * 0.5;
    const mz = (a[1] + b[1]) * 0.5;

    const wallGeo = createTrueArchedWallGeometry(len + 0.3, archHeight, 1.45, bayWidth);
    const wallMesh = new THREE.Mesh(wallGeo, pierMat);
    wallMesh.position.set(mx, baseY, mz);
    wallMesh.rotation.y = angle;
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    parent.add(wallMesh);

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(len - 0.3, archHeight - 0.3, 0.32), recessMat);
    backWall.position.set(mx, baseY + (archHeight - 0.3) * 0.5, mz);
    backWall.rotation.y = angle;
    parent.add(backWall);

    // Molded cornice ledge + Photo 3 iconic double-row checkerboard perforated cross-brick parapet!
    const ledge = new THREE.BoxGeometry(len + 0.65, 0.36, 1.85);
    ledge.rotateY(angle);
    ledge.translate(mx, baseY + archHeight + 0.16, mz);
    parapetGeos.push(ledge);

    if (addPerforatedParapet) {
      const dentilCount = Math.min(36, Math.max(4, Math.floor(len / 1.45)));
      const dStep = len / dentilCount;
      for (let d = 0; d < dentilCount; d++) {
        const t = (d + 0.5) / dentilCount;
        const px = a[0] + dx * t;
        const pz = a[1] + dz * t;
        const block = new THREE.BoxGeometry(dStep * 0.5, 0.68, 0.55);
        block.rotateY(angle);
        block.translate(px, baseY + archHeight + 0.68, pz);
        parapetGeos.push(block);
      }
      const cap = new THREE.BoxGeometry(len + 0.5, 0.24, 0.85);
      cap.rotateY(angle);
      cap.translate(mx, baseY + archHeight + 1.12, mz);
      parapetGeos.push(cap);
    }
  }

  if (parapetGeos.length > 0) {
    const merged = mergeGeometries(parapetGeos, false);
    if (merged) {
      const mesh = new THREE.Mesh(merged, pierMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
  }
}

/**
 * 3D floor cornices, vertical pilasters & dorm balconies merged into 1 draw call
 */
function addUpperFacade3DArticulation(
  parent: THREE.Group,
  ring: Vec2[],
  yStart: number,
  totalHeight: number,
  storyCount: number,
  mat: THREE.Material,
  baySpacing = 5.4,
  addBalconies = false
) {
  const geos: THREE.BufferGeometry[] = [];
  const stories = Math.max(1, Math.round(storyCount));
  const stepH = totalHeight / stories;

  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 3.5) continue;

    const angle = Math.atan2(-dz, dx);
    const mx = (a[0] + b[0]) * 0.5;
    const mz = (a[1] + b[1]) * 0.5;

    for (let s = 1; s <= stories; s++) {
      const sy = yStart + s * stepH;
      const isCrown = s === stories;
      const ledge = new THREE.BoxGeometry(len + 0.42, isCrown ? 0.52 : 0.24, isCrown ? 1.05 : 0.62);
      ledge.rotateY(angle);
      ledge.translate(mx, sy, mz);
      geos.push(ledge);
    }

    if (len >= baySpacing * 1.4) {
      const bays = Math.min(26, Math.max(2, Math.floor(len / baySpacing)));
      for (let k = 0; k <= bays; k++) {
        const t = k / bays;
        const px = a[0] + dx * t;
        const pz = a[1] + dz * t;
        const pil = new THREE.BoxGeometry(0.38, totalHeight + 0.3, 0.68);
        pil.rotateY(angle);
        pil.translate(px, yStart + totalHeight * 0.5, pz);
        geos.push(pil);

        if (addBalconies && k < bays && len > 18) {
          const bx = a[0] + dx * ((k + 0.5) / bays);
          const bz = a[1] + dz * ((k + 0.5) / bays);
          const bw = (len / bays) * 0.7;
          for (let s = 0; s < stories; s++) {
            const by = yStart + s * stepH + 0.95;
            const bal = new THREE.BoxGeometry(bw, 0.82, 1.25);
            bal.rotateY(angle);
            bal.translate(bx, by, bz);
            geos.push(bal);
          }
        }
      }
    }
  }

  if (geos.length > 0) {
    const merged = mergeGeometries(geos, false);
    if (merged) {
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
    }
  }
}

function addRoofDetails(
  parent: THREE.Group,
  ring: Vec2[],
  centroid: Vec2,
  roofY: number,
  mat: THREE.Material,
  addPenthouse = true
) {
  const geos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 1.5) continue;
    const p = new THREE.BoxGeometry(len + 0.25, 0.9, 0.5);
    p.rotateY(Math.atan2(-dz, dx));
    p.translate((a[0] + b[0]) * 0.5, roofY + 0.45, (a[1] + b[1]) * 0.5);
    geos.push(p);
  }
  if (geos.length > 0) {
    const merged = mergeGeometries(geos, false);
    if (merged) {
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = true;
      parent.add(m);
    }
  }

  if (addPenthouse) {
    const bounds = ringBounds(ring);
    if (bounds.w > 22 && bounds.d > 18) {
      let bestLen = 0, bestAngle = 0;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len > bestLen) {
          bestLen = len;
          bestAngle = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
        }
      }
      const pw = Math.min(9.0, bounds.w * 0.16);
      const pd = Math.min(6.5, bounds.d * 0.16);
      const ph = 2.4;
      const box = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), mat);
      box.position.set(centroid[0], roofY + ph * 0.5, centroid[1]);
      box.rotation.y = bestAngle;
      box.castShadow = true;
      box.receiveShadow = true;
      parent.add(box);
    }
  }
}

/**
 * HERO LANDMARK 1: 延安大学新城校区图书馆 — PHOTO-EXACT REBUILD (Photos 1, 3, 6!)
 * - 1F Golden Yellow-Sandstone TRUE 3D Semicircular Arched Base + Checkerboard Cross-Brick Parapet
 * - 2F–6F Symmetrical Ziggurat Stepped Wings stepping INWARD at every floor (both front & courtyard!)
 * - 6F Top Row with TRUE Semicircular Arched Windows (Photo 1!)
 * - Recessed Full-Height Reflective Blue-Glass Central Atrium
 * - Monumental Central Stone Entrance Arch Pavilion ("圖 書 館" + 5 small attic square windows + multi-ringed semicircular arched glass door!)
 * - Broad 22-Step Granite Staircase flanked by 3-Tier Stepped Stone Planters & Boxwood Hedges (Photo 3!)
 */
function buildHeroLibrary(
  b: BuildingData,
  baseY: number,
  mats: MaterialPalette,
  nightLights: THREE.PointLight[]
): THREE.Group {
  const g = new THREE.Group();
  const skirt = 9.0;
  const bounds = ringBounds(b.ring);
  const cx = b.centroid[0];
  const cz = b.centroid[1];

  // 1. 1F Golden Yellow-Sandstone Arched Podium (exact OSM footprint, height 4.8m)
  const f1H = 4.8;
  const f1Base = extrudeRing(b.ring, [], skirt + 0.3, baseY - skirt, mats.sandstone, mats.plazaStone);
  if (f1Base) g.add(f1Base);
  const f1Core = extrudeRing(scaleRingAroundCentroid(b.ring, b.centroid, 0.96), [], f1H, baseY, mats.sandstoneDark, mats.plazaStone);
  if (f1Core) g.add(f1Core);

  const warmArcadeRecess = new THREE.MeshStandardMaterial({
    color: '#221b14',
    emissive: '#e8a24e',
    emissiveIntensity: 0.14,
    roughness: 0.88
  });
  mats.emissiveMaterials.push(warmArcadeRecess);
  // Leave a clean 28m central opening on the East 1F facade for the monumental 22-step Library Grand Staircase!
  addTruePerimeterArchedColonnade(g, b.ring, baseY + 0.15, f1H, 6.2, mats.sandstone, warmArcadeRecess, true, {
    minX: bounds.maxX - 8,
    zMin: cz - 14.5,
    zMax: cz + 14.5
  });

  // 2. 2F–6F Symmetrical ZIGGURAT STEPPED WINGS (Photo 1 & Photo 3 exact stepped pyramid massing!)
  const tierH = 3.8;
  const numUpperFloors = 5; // Floors 2, 3, 4, 5, 6
  const baseWingW = bounds.w * 0.88;

  for (const dir of [-1, 1]) {
    const outerZEdge = cz + dir * (bounds.d * 0.48);
    for (let fl = 0; fl < numUpperFloors; fl++) {
      const y0 = baseY + f1H + fl * tierH;
      const isTop = fl === numUpperFloors - 1;

      const eastPullback = fl * 2.2;
      const outerPullback = fl * 1.4;
      const innerPullback = fl * 2.4;

      const xMin = cx - baseWingW * 0.5 + fl * 0.6;
      const xMax = bounds.maxX - 3.0 - eastPullback;
      const zOuter = outerZEdge - dir * outerPullback;
      const zInner = cz + dir * (13.5 + innerPullback);

      const zMin = Math.min(zOuter, zInner);
      const zMax = Math.max(zOuter, zInner);
      const w = Math.max(12, xMax - xMin);
      const d = Math.max(10, zMax - zMin);
      const mx = (xMin + xMax) * 0.5;
      const mz = (zMin + zMax) * 0.5;

      const blockGeo = new THREE.BoxGeometry(w, tierH, d);
      normalizeBoxUVs(blockGeo, w, tierH, d);
      const block = new THREE.Mesh(blockGeo, [
        isTop ? mats.thadPlainStone : mats.libraryWall,
        mats.libraryWall,
        isTop ? mats.roofSage : mats.roofConcrete,
        mats.roofConcrete,
        mats.libraryWall,
        mats.libraryWall
      ]);
      block.position.set(mx, y0 + tierH * 0.5, mz);
      block.castShadow = true;
      block.receiveShadow = true;
      g.add(block);

      // Crisp horizontal stone parapet coping rim on every stepped terrace ledge!
      const rim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.38, d + 0.4), mats.thadPlainStone);
      rim.position.set(mx, y0 + tierH + 0.12, mz);
      rim.castShadow = true;
      g.add(rim);

      // Photo 1 iconic 6F TOP ROW SEMICIRCULAR ARCHED WINDOWS on East facade of both wings!
      if (isTop) {
        const archStripGeo = createTrueArchedWallGeometry(d - 2.0, tierH - 0.5, 0.7, 3.6);
        const archStrip = new THREE.Mesh(archStripGeo, mats.thadPlainStone);
        archStrip.rotation.y = Math.PI / 2;
        archStrip.position.set(xMax + 0.15, y0 + 0.25, mz);
        archStrip.castShadow = true;
        g.add(archStrip);

        const darkBack = new THREE.Mesh(
          new THREE.BoxGeometry(0.25, tierH - 0.9, d - 2.4),
          new THREE.MeshStandardMaterial({ color: '#1f2b36', roughness: 0.4, metalness: 0.3 })
        );
        darkBack.position.set(xMax - 0.05, y0 + tierH * 0.5, mz);
        g.add(darkBack);
      }
    }

    // Photo 3 iconic staggered vertical stepped buttress cubes flanking the inner courtyard wall!
    for (let st = 0; st < 4; st++) {
      const sh = (4 - st) * 3.8 + 1.8;
      const bw = 3.2;
      const bd = 2.4;
      const bx = bounds.maxX - 9.5 + st * 2.4;
      const bz = cz + dir * (12.2 + st * 2.3);
      const butt = new THREE.Mesh(new THREE.BoxGeometry(bw, sh, bd), mats.thadPlainStone);
      butt.position.set(bx, baseY + f1H + sh * 0.5, bz);
      butt.castShadow = true;
      butt.receiveShadow = true;
      g.add(butt);
    }
  }

  // 3. Central Recessed Full-Height Reflective Blue-Glass Atrium Curtain Wall (Photos 1 & 3!)
  const atriumH = numUpperFloors * tierH - 0.8;
  const atriumW = bounds.w * 0.54;
  const atriumD = 32;
  const atriumCore = new THREE.Mesh(new THREE.BoxGeometry(atriumW, atriumH, atriumD), mats.thadPlainStone);
  atriumCore.position.set(cx - 8, baseY + f1H + atriumH * 0.5, cz);
  atriumCore.castShadow = true;
  g.add(atriumCore);

  const glassWallX = cx - 8 + atriumW * 0.5 + 0.2;
  const blueGlassGeo = new THREE.BoxGeometry(0.6, atriumH - 0.4, atriumD);
  normalizeBoxUVs(blueGlassGeo, 0.6, atriumH - 0.4, atriumD);
  const blueGlass = new THREE.Mesh(blueGlassGeo, mats.glassCurtain);
  blueGlass.position.set(glassWallX, baseY + f1H + atriumH * 0.5, cz);
  g.add(blueGlass);

  // Gridded Atrium Skylight on the central roof
  const skylight = new THREE.Mesh(new THREE.BoxGeometry(atriumW * 0.85, 1.4, atriumD * 0.82), mats.glassSkylight);
  skylight.position.set(cx - 8, baseY + f1H + atriumH + 0.7, cz);
  g.add(skylight);

  // 4. PHOTO 3 ICONIC CENTRAL STONE ENTRANCE ARCH PAVILION ("圖 書 館")!
  // Pale warm-grey split-stone monumental cube projecting forward in front of the blue glass wall
  const pavW = 10.5;
  const pavH = 14.5;
  const pavD = 17.5;
  const pavX = glassWallX + pavW * 0.5 - 1.0;
  const pavBaseY = baseY + f1H;

  // Back box of pavilion
  const pavBack = new THREE.Mesh(new THREE.BoxGeometry(pavW - 1.8, pavH, pavD), mats.thadPlainStone);
  pavBack.position.set(pavX - 0.8, pavBaseY + pavH * 0.5, cz);
  pavBack.castShadow = true;
  pavBack.receiveShadow = true;
  g.add(pavBack);

  // Front monumental arched face with TRUE 3D tall semicircular archway cutout!
  const portalShape = new THREE.Shape();
  portalShape.moveTo(-pavD * 0.5, 0);
  portalShape.lineTo(pavD * 0.5, 0);
  portalShape.lineTo(pavD * 0.5, pavH);
  portalShape.lineTo(-pavD * 0.5, pavH);
  portalShape.closePath();

  const doorR = 3.2;
  const doorSpringY = 5.4;
  const archHole = new THREE.Path();
  archHole.moveTo(-doorR, 0.05);
  archHole.lineTo(-doorR, doorSpringY);
  archHole.absarc(0, doorSpringY, doorR, Math.PI, 0, true);
  archHole.lineTo(doorR, 0.05);
  archHole.closePath();
  portalShape.holes.push(archHole);

  const portalGeo = new THREE.ExtrudeGeometry(portalShape, { depth: 2.2, bevelEnabled: false, curveSegments: 18 });
  portalGeo.rotateY(Math.PI / 2);
  portalGeo.computeVertexNormals();
  normalizeExtrudeUVs(portalGeo);
  const portalMesh = new THREE.Mesh(portalGeo, mats.thadPlainStone);
  portalMesh.position.set(pavX + pavW * 0.5 - 2.2, pavBaseY, cz);
  portalMesh.castShadow = true;
  portalMesh.receiveShadow = true;
  g.add(portalMesh);

  // Recessed gridded arched glass entrance door inside the monumental arch!
  const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.4, doorSpringY + doorR + 0.2, doorR * 2.1), mats.glassCurtain);
  doorGlass.position.set(pavX + pavW * 0.5 - 1.8, pavBaseY + (doorSpringY + doorR) * 0.5, cz);
  g.add(doorGlass);

  // Concentric stepped stone archivolt molding ring framing the arch (Photo 3!)
  const archMold = new THREE.Mesh(
    new THREE.TorusGeometry(doorR + 0.35, 0.32, 8, 22, Math.PI),
    mats.thadPlainStone
  );
  archMold.rotation.y = Math.PI / 2;
  archMold.position.set(pavX + pavW * 0.5 + 0.05, pavBaseY + doorSpringY, cz);
  g.add(archMold);

  // 5 small deeply recessed dark square attic windows across top of portal box (EXACTLY Photo 3!)
  const darkWinMat = new THREE.MeshStandardMaterial({ color: '#1c232b', roughness: 0.4 });
  for (let w = -2; w <= 2; w++) {
    const sw = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.05, 1.05), darkWinMat);
    sw.position.set(pavX + pavW * 0.5 + 0.02, pavBaseY + pavH - 1.8, cz + w * 2.6);
    g.add(sw);
  }

  // Carved dark stone "圖 書 館" calligraphy directly above the arch (EXACTLY Photo 3!)
  const carvedTitle = createCarvedTextMesh('圖 書 館', 7.4, 2.2, '#2d261e', null, null);
  carvedTitle.position.set(pavX + pavW * 0.5 + 0.14, pavBaseY + doorSpringY + doorR + 1.65, cz);
  carvedTitle.rotation.y = Math.PI / 2;
  g.add(carvedTitle);

  // 5. PHOTO 3 BROAD 22-STEP MONUMENTAL GRANITE STAIRCASE + 3-TIER STEPPED BOXWOOD PLANTERS!
  // Starts flush at the East front of the "圖書館" portal and extends cleanly PAST the 1F arcade opening!
  const stairStartX = bounds.maxX - 3.5;
  const stairRun = 19.0;
  const stepCount = 20;
  const stairW = 25.0;
  // Flat stone landing bridge connecting the arched portal doorway out to top of grand stairs
  const landingGeo = new THREE.BoxGeometry(Math.max(4, stairStartX - (pavX + pavW * 0.5) + 4), f1H, stairW + 2);
  normalizeBoxUVs(landingGeo, 12, f1H, stairW + 2);
  const landing = new THREE.Mesh(landingGeo, mats.plazaStone);
  landing.position.set((stairStartX + pavX + pavW * 0.5) * 0.5, baseY + f1H * 0.5, cz);
  landing.receiveShadow = true;
  g.add(landing);

  for (let s = 0; s < stepCount; s++) {
    const t = s / stepCount;
    const stepH = f1H * (1 - t);
    const sx = stairStartX + (s + 0.5) * (stairRun / stepCount);
    const step = new THREE.Mesh(
      new THREE.BoxGeometry(stairRun / stepCount + 0.12, stepH + 0.35, stairW),
      s % 2 === 0 ? mats.plazaStone : mats.thadPlainStone
    );
    step.position.set(sx, baseY + stepH * 0.5 - 0.1, cz);
    step.receiveShadow = true;
    step.castShadow = true;
    g.add(step);
  }

  // 3-Tier Stepped Pale-Stone Planter Walls with Lush Green Boxwood Hedges flanking BOTH sides of the staircase (Photo 3!)
  const hedgeMat = new THREE.MeshStandardMaterial({ color: '#4c7a2f', roughness: 0.9 });
  for (const dir of [-1, 1]) {
    for (let tier = 0; tier < 3; tier++) {
      const pw = 5.4;
      const pd = 16.0 + tier * 2.8;
      const ph = 1.0 + (2 - tier) * 1.15;
      const px = stairStartX + 3.2 + tier * 5.2;
      const pz = cz + dir * (stairW * 0.5 + pd * 0.5 + 0.35);
      const planter = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), mats.thadPlainStone);
      planter.position.set(px, baseY + ph * 0.5, pz);
      planter.castShadow = true;
      planter.receiveShadow = true;
      g.add(planter);

      const boxwood = new THREE.Mesh(new THREE.BoxGeometry(pw - 0.85, 0.9, pd - 0.85), hedgeMat);
      boxwood.position.set(px, baseY + ph + 0.35, pz);
      boxwood.castShadow = true;
      g.add(boxwood);
    }
  }

  // 6. LIBRARY WEST BACK ENTRANCE ("图书馆后门") opening flush onto the 14.8m Rear Promenade (w1454957658 at x=247)!
  const backDoorY = baseY + 4.3; // 10.5 + 4.3 = 14.8m exact rear promenade terrace!
  const backX = bounds.minX + 1.5;
  const backCanopy = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.85, 18.0), mats.thadPlainStone);
  backCanopy.position.set(backX - 2.2, backDoorY + 4.4, cz);
  backCanopy.castShadow = true;
  g.add(backCanopy);

  for (const bz of [cz - 7.5, cz - 2.8, cz + 2.8, cz + 7.5]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.65, 4.4, 0.65), mats.thadPlainStone);
    col.position.set(backX - 4.4, backDoorY + 2.2, bz);
    col.castShadow = true;
    g.add(col);
  }
  const backGlass = new THREE.Mesh(new THREE.BoxGeometry(0.6, 4.2, 13.5), mats.glassCurtain);
  backGlass.position.set(backX - 0.5, backDoorY + 2.1, cz);
  g.add(backGlass);

  const backTitle = createCarvedTextMesh('圖書館 · 西門', 7.2, 1.8, '#2d261e', '#cfc7b7', '#8a7e68');
  backTitle.position.set(backX - 5.05, backDoorY + 4.45, cz);
  backTitle.rotation.y = -Math.PI / 2;
  g.add(backTitle);

  // Paved landing apron extending cleanly from Library Back Door (bounds.minX) onto the 14.8m rear promenade (x=247)!
  const backBridgeGeo = new THREE.BoxGeometry(15, 5.2, 16);
  normalizeBoxUVs(backBridgeGeo, 15, 5.2, 16);
  const backBridge = new THREE.Mesh(backBridgeGeo, mats.plazaStone);
  backBridge.position.set(backX - 7.5, backDoorY - 2.55, cz);
  backBridge.receiveShadow = true;
  backBridge.castShadow = true;
  g.add(backBridge);

  const pt = new THREE.PointLight('#ffbb66', 0, 125, 1.4);
  pt.position.set(stairStartX + 12, baseY + 14, cz);
  g.add(pt);
  nightLights.push(pt);

  return g;
}

/**
 * HERO LANDMARK 2: 延安大学体育中心 (Photo 6 exact clean flat-roofed buff-sandstone two-hall complex!)
 */
function buildHeroSportsCenter(
  b: BuildingData,
  baseY: number,
  mats: MaterialPalette,
  nightLights: THREE.PointLight[]
): THREE.Group {
  const g = new THREE.Group();
  const skirt = 9.0;
  const bounds = ringBounds(b.ring);

  const baseH = 6.2;
  const f1Base = extrudeRing(b.ring, [], skirt + 0.3, baseY - skirt, mats.sandstone, mats.plazaStone);
  if (f1Base) g.add(f1Base);
  const f1Inner = scaleRingAroundCentroid(b.ring, b.centroid, 0.96);
  const podium = extrudeRing(f1Inner, [], baseH, baseY, mats.sandstoneDark, mats.roofConcrete);
  if (podium) g.add(podium);

  const warmRecess = new THREE.MeshStandardMaterial({
    color: '#34291e',
    emissive: '#c88c42',
    emissiveIntensity: 0.14,
    roughness: 0.85
  });
  addTruePerimeterArchedColonnade(g, b.ring, baseY + 0.15, baseH, 8.2, mats.sandstone, warmRecess, true);

  // Two clean flat-roofed rectangular halls matching Photo 6!
  const upperRing = scaleRingAroundCentroid(b.ring, b.centroid, 0.91);
  const upperH = 12.0;
  const upper = extrudeRing(upperRing, [], upperH, baseY + baseH, mats.splitBrickWarm, mats.roofMetal);
  if (upper) g.add(upper);
  addUpperFacade3DArticulation(g, upperRing, baseY + baseH, upperH, 3, mats.thadPlainStone, 7.2, false);
  addRoofDetails(g, upperRing, b.centroid, baseY + baseH + upperH, mats.thadPlainStone, false);

  const roofY = baseY + baseH + upperH;
  const spanW = bounds.w * 0.72;
  const spanD = bounds.d * 0.72;

  // Area A (South): Subtle circular tubular skylight array
  const tubeGeo = new THREE.CylinderGeometry(2.2, 2.4, 0.9, 14);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const sx = b.centroid[0] + (c - 1.5) * (spanW * 0.18);
      const sz = b.centroid[1] + spanD * 0.08 + r * (spanD * 0.105);
      const tube = new THREE.Mesh(tubeGeo, mats.glassSkylight);
      tube.position.set(sx, roofY + 0.45, sz);
      g.add(tube);
    }
  }

  // Area B (North): 8 Dark-framed parallel linear skylight bays (Photo 6!)
  for (let i = 0; i < 8; i++) {
    const lz = b.centroid[1] - spanD * 0.1 - i * (spanD * 0.048);
    const bay = new THREE.Mesh(new THREE.BoxGeometry(spanW * 0.7, 1.0, 2.0), mats.glassSkylight);
    bay.position.set(b.centroid[0], roofY + 0.5, lz);
    g.add(bay);
  }

  // Clean South Entrance Portico with carved fascia title
  const lobbyZ = bounds.maxZ - 1.2;
  const lobbyFrame = new THREE.Mesh(new THREE.BoxGeometry(30, 12.2, 4.8), mats.thadPlainStone);
  lobbyFrame.position.set(b.centroid[0], baseY + 6.1, lobbyZ);
  lobbyFrame.castShadow = true;
  g.add(lobbyFrame);

  const lobbyGlass = new THREE.Mesh(new THREE.BoxGeometry(26, 9.4, 5.2), mats.glassCurtain);
  lobbyGlass.position.set(b.centroid[0], baseY + 5.0, lobbyZ + 0.15);
  g.add(lobbyGlass);

  for (let i = -2; i <= 2; i++) {
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.68, 10.0, 5.5), mats.thadPlainStone);
    mullion.position.set(b.centroid[0] + i * 5.2, baseY + 5.0, lobbyZ + 0.25);
    g.add(mullion);
  }

  const title = createCarvedTextMesh('延安大学体育中心', 18, 3.2, '#f8d880', '#7b231b', '#f8d880');
  title.position.set(b.centroid[0], baseY + 13.8, lobbyZ + 2.55);
  g.add(title);

  const pt = new THREE.PointLight('#ffe0a3', 0, 140, 1.3);
  pt.position.set(b.centroid[0], baseY + 20, lobbyZ + 14);
  g.add(pt);
  nightLights.push(pt);

  return g;
}

/**
 * HERO LANDMARK 3: 行政楼 — PHOTO 6 EXACT REBUILD!
 * Wider 3-story U-shaped grey-beige/sandstone courtyard podium with a grand central arched entrance portal,
 * topped by a narrower 6-story rectangular tower (9 stories total) in clean THAD stone!
 */
function buildHeroAdmin(
  b: BuildingData,
  baseY: number,
  mats: MaterialPalette,
  nightLights: THREE.PointLight[]
): THREE.Group {
  const g = new THREE.Group();
  const skirt = 9.0;
  const bounds = ringBounds(b.ring);
  const cx = b.centroid[0];
  const cz = b.centroid[1];

  // 1F–3F Wider Courtyard Podium (Photo 6!)
  const podH = 11.2;
  const pod = extrudeRing(b.ring, b.holes, podH + skirt, baseY - skirt, mats.splitBrick, mats.roofConcrete);
  if (pod) g.add(pod);
  addUpperFacade3DArticulation(g, b.ring, baseY, podH, 3, mats.thadPlainStone, 5.4, false);
  addRoofDetails(g, b.ring, b.centroid, baseY + podH, mats.thadPlainStone, false);

  // Monumental South Central Semicircular Arched Entrance Portal on the Podium (Photo 6!)
  const archW = 14.5;
  const archH = 11.8;
  const archPortalGeo = createTrueArchedWallGeometry(archW, archH, 3.2, archW - 2.0);
  const archPortal = new THREE.Mesh(archPortalGeo, mats.thadPlainStone);
  archPortal.position.set(cx, baseY, bounds.maxZ + 1.2);
  archPortal.castShadow = true;
  g.add(archPortal);

  const archGlass = new THREE.Mesh(new THREE.BoxGeometry(archW - 3.6, archH - 2.0, 0.5), mats.glassCurtain);
  archGlass.position.set(cx, baseY + (archH - 2.0) * 0.5, bounds.maxZ + 0.5);
  g.add(archGlass);

  // 4F–9F Narrower Upper Rectangular Tower rising from the podium (Photo 6!)
  const towerW = bounds.w * 0.62;
  const towerD = bounds.d * 0.72;
  const towerH = 6 * FLOOR_HEIGHT;
  const towerRing: Vec2[] = [
    [cx - towerW * 0.5, cz - towerD * 0.5],
    [cx + towerW * 0.5, cz - towerD * 0.5],
    [cx + towerW * 0.5, cz + towerD * 0.5],
    [cx - towerW * 0.5, cz + towerD * 0.5]
  ];
  const tower = extrudeRing(towerRing, [], towerH, baseY + podH, mats.splitBrickWarm, mats.roofConcrete);
  if (tower) g.add(tower);
  addUpperFacade3DArticulation(g, towerRing, baseY + podH, towerH, 6, mats.thadPlainStone, 5.0, false);
  addRoofDetails(g, towerRing, b.centroid, baseY + podH + towerH, mats.thadPlainStone, true);

  const pt = new THREE.PointLight('#ffd280', 0, 105, 1.5);
  pt.position.set(cx, baseY + 14, bounds.maxZ + 10);
  g.add(pt);
  nightLights.push(pt);

  return g;
}

/**
 * HERO LANDMARK 4: 延安大学新城校区正校门（东门）— PHOTO 2 EXACT REBUILD!
 * - Center: Rugged natural chiseled grey-white granite School-Name Boulder ("延安大学") inside a curbed green lawn island!
 * - Left & Right symmetrically: Two-tier yellow-sandstone gate pavilions (taller inner semicircular-arched tower + lower outer wing with 4 tall vertical slit windows)!
 */
export function buildMainEastGate(
  pt: Vec2,
  baseY: number,
  mats: MaterialPalette,
  nightLights: THREE.PointLight[]
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(pt[0], baseY, pt[1]);
  g.rotation.y = Math.PI / 2;

  const skirt = 4.5;
  // Granite threshold apron
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(58, 0.5 + skirt, 16), mats.plazaStone);
  plinth.position.set(0, -skirt * 0.5, 0);
  plinth.receiveShadow = true;
  g.add(plinth);

  // 1. Center Rectangular Curbed Manicured Green Lawn Island (Photo 2!)
  const islandCurb = new THREE.Mesh(new THREE.BoxGeometry(15.5, 0.42, 6.2), mats.thadPlainStone);
  islandCurb.position.set(0, 0.32, 0.6);
  islandCurb.receiveShadow = true;
  g.add(islandCurb);

  const islandGrass = new THREE.Mesh(
    new THREE.BoxGeometry(14.5, 0.48, 5.2),
    new THREE.MeshStandardMaterial({ color: '#4c7a35', roughness: 0.92 })
  );
  islandGrass.position.set(0, 0.34, 0.6);
  g.add(islandGrass);

  // Sculpted Rugged Angular Chiseled Granite Boulder ("校名石" — NOT a smooth egg!)
  const rockGeo = new THREE.IcosahedronGeometry(3.2, 1);
  const rPos = rockGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rPos.count; i++) {
    let rx = rPos.getX(i), ry = rPos.getY(i), rz = rPos.getZ(i);
    // Flatten front & back faces slightly for natural quarry-slab look + jagged top ridge
    const jag = 1 + 0.14 * Math.sin(rx * 2.1 + ry * 1.7) * Math.cos(rz * 2.3);
    rx *= 2.35 * jag;
    ry *= (ry > 0 ? 0.92 : 0.72) * jag;
    rz *= 0.42;
    rPos.setXYZ(i, rx, ry, rz);
  }
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshStandardMaterial({
    color: '#c4beb2',
    roughness: 0.92,
    metalness: 0.03,
    flatShading: true
  });
  const boulder = new THREE.Mesh(rockGeo, rockMat);
  boulder.position.set(0, 2.35, 0.6);
  boulder.castShadow = true;
  boulder.receiveShadow = true;
  g.add(boulder);

  // Carved Red Calligraphic "延安大学" directly onto the granite face (transparent background!)
  const rockTextFront = createCarvedTextMesh('延 安 大 学', 9.2, 2.5, '#b61e1a', null, null);
  rockTextFront.position.set(0, 2.45, 2.02);
  g.add(rockTextFront);

  const rockTextBack = createCarvedTextMesh('延 安 大 学', 9.2, 2.5, '#b61e1a', null, null);
  rockTextBack.position.set(0, 2.45, -0.82);
  rockTextBack.rotation.y = Math.PI;
  g.add(rockTextBack);

  // 2. Symmetric North & South Two-Tier Yellow-Sandstone Gate Pavilions (EXACTLY Photo 2!)
  for (const dir of [-1, 1]) {
    const pav = new THREE.Group();
    pav.position.set(dir * 16.5, 0.25, 0);

    // Inner Taller Arched Tower Block (height 6.6m) with TRUE 3D tall semicircular cave arch!
    const towerW = 6.2;
    const towerH = 6.6;
    const towerD = 7.4;
    const towerFrontGeo = createTrueArchedWallGeometry(towerW, towerH, towerD, towerW - 0.6);
    const towerMesh = new THREE.Mesh(towerFrontGeo, mats.sandstone);
    towerMesh.position.set(0, 0, 0);
    towerMesh.castShadow = true;
    towerMesh.receiveShadow = true;
    pav.add(towerMesh);

    const towerCap = new THREE.Mesh(new THREE.BoxGeometry(towerW + 0.5, 0.45, towerD + 0.5), mats.sandstoneDark);
    towerCap.position.set(0, towerH + 0.22, 0);
    towerCap.castShadow = true;
    pav.add(towerCap);

    // Outer Stepped-Down Wing (height 4.8m) with 4 tall narrow vertical slit windows!
    const wingW = 10.6;
    const wingH = 4.8;
    const wingD = 6.2;
    const wingX = dir * (towerW * 0.5 + wingW * 0.5 - 0.1);
    const wingBody = new THREE.Mesh(new THREE.BoxGeometry(wingW, wingH, wingD), mats.sandstone);
    wingBody.position.set(wingX, wingH * 0.5, 0);
    wingBody.castShadow = true;
    wingBody.receiveShadow = true;
    pav.add(wingBody);

    const wingCap = new THREE.Mesh(new THREE.BoxGeometry(wingW + 0.4, 0.4, wingD + 0.4), mats.sandstoneDark);
    wingCap.position.set(wingX, wingH + 0.2, 0);
    pav.add(wingCap);

    // 4 recessed vertical slit windows on both front (+Z) and back (-Z) faces of the wing (Photo 2!)
    for (let s = 0; s < 4; s++) {
      const sx = wingX - 3.3 + s * 2.2;
      for (const fz of [wingD * 0.5 + 0.04, -wingD * 0.5 - 0.04]) {
        const slit = new THREE.Mesh(new THREE.BoxGeometry(0.85, 3.2, 0.22), mats.glassCurtain);
        slit.position.set(sx, wingH * 0.52, fz);
        pav.add(slit);
      }
    }

    g.add(pav);
  }

  const gateLight = new THREE.PointLight('#ffcf78', 0, 95, 1.3);
  gateLight.position.set(0, 9.0, 7);
  g.add(gateLight);
  nightLights.push(gateLight);

  g.userData.buildingInfo = {
    id: 'main_east_gate',
    name: '延安大学新城校区正校门（东门）',
    heroType: 'gate',
    desc: '坐落于公学北路1号：中轴草坪岛矗立自然花岗岩红字「延安大学」校名石，南北对称布置两级跌落黄砂岩圆拱门房（内侧高拱塔+外侧四窄窗翼房），后方大台阶直登中心广场。',
    levels: 1,
    area: 540,
    centroid: pt,
    groundY: baseY
  };

  return g;
}

/**
 * Animated Chinese Five-Star Red Flag on Flagpole (centered at top of Grand Terrace Stairs, Photo 1!)
 */
export function buildFlagpole(pt: Vec2, baseY: number, mats: MaterialPalette): { group: THREE.Group; flag: THREE.Mesh } {
  const g = new THREE.Group();
  g.position.set(pt[0], baseY, pt[1]);

  for (let i = 0; i < 3; i++) {
    const s = 5.4 - i * 1.1;
    const step = new THREE.Mesh(new THREE.BoxGeometry(s, 0.35, s), mats.plazaStone);
    step.position.y = i * 0.35 + 0.17;
    step.receiveShadow = true;
    g.add(step);
  }

  const poleH = 20;
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.22, poleH, 12),
    new THREE.MeshStandardMaterial({ color: '#e2e6ea', metalness: 0.85, roughness: 0.22 })
  );
  pole.position.y = 1.05 + poleH * 0.5;
  pole.castShadow = true;
  g.add(pole);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 12), mats.goldSign);
  finial.position.y = 1.05 + poleH + 0.2;
  g.add(finial);

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 170;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#d6231d';
  ctx.fillRect(0, 0, 256, 170);

  function drawStar(cx: number, cy: number, r: number) {
    ctx.fillStyle = '#ffde38';
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = ((i * 72 - 90) * Math.PI) / 180;
      const b = (((i * 72 + 36) - 90) * Math.PI) / 180;
      if (i === 0) ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      else ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.lineTo(cx + Math.cos(b) * r * 0.4, cy + Math.sin(b) * r * 0.4);
    }
    ctx.closePath();
    ctx.fill();
  }
  drawStar(44, 46, 22);
  drawStar(86, 22, 7.5);
  drawStar(102, 40, 7.5);
  drawStar(102, 62, 7.5);
  drawStar(86, 80, 7.5);

  const flagTex = new THREE.CanvasTexture(canvas);
  flagTex.colorSpace = THREE.SRGBColorSpace;

  const flagGeo = new THREE.PlaneGeometry(4.2, 2.8, 16, 8);
  flagGeo.translate(2.1, 0, 0);
  const flagMat = new THREE.MeshStandardMaterial({
    map: flagTex,
    side: THREE.DoubleSide,
    roughness: 0.65
  });
  const flag = new THREE.Mesh(flagGeo, flagMat);
  flag.position.set(0.15, 1.05 + poleH - 1.5, 0);
  flag.castShadow = true;
  g.add(flag);

  return { group: g, flag };
}

function pickPartMaterials(part: BuildingPartData, parentHeroType: string, mats: MaterialPalette) {
  let wallMat: THREE.Material = mats.splitBrick;
  let roofMat: THREE.Material = mats.roofConcrete;

  if (part.material === 'mirror') {
    wallMat = mats.glassCurtain;
  } else if (part.material === 'sandstone' || part.color === 'khaki') {
    wallMat = mats.sandstone;
  } else if (part.color === 'oldlace') {
    wallMat = mats.oldlacePlaster;
  } else if (parentHeroType === 'teaching') {
    // Photo 5 exact 5x5 square lattice & recessed window teaching facade!
    wallMat = mats.teachingLatticeWall;
  } else if (parentHeroType === 'dorm') {
    wallMat = mats.dormFacade;
    if ((part.levels || 0) >= 5) roofMat = mats.dormRoofCharcoal;
  } else if (parentHeroType === 'info_tower') {
    wallMat = (part.levels || 0) >= 8 ? mats.taupeTower : mats.splitBrick;
  } else if (parentHeroType === 'luxun_art') {
    wallMat = mats.splitBrickWarm;
  }

  if (part.roofMaterial === 'glass' || (part.partType === 'roof' && part.roofMaterial === 'glass')) {
    roofMat = mats.glassSkylight;
    wallMat = mats.glassSkylight;
  } else if (part.roofColor === 'green' || part.roofMaterial === 'grass') {
    roofMat = mats.roofGreen;
  } else if (part.roofColor === 'white') {
    roofMat = mats.plazaStone;
  }

  return { wallMat, roofMat };
}

function buildMultiPartBuilding(
  b: BuildingData,
  baseY: number,
  mats: MaterialPalette,
  nightLights: THREE.PointLight[]
): THREE.Group {
  const g = new THREE.Group();
  const skirt = 9.0;

  for (const part of b.parts) {
    if (part.partType === 'steps') {
      const bounds = ringBounds(part.ring);
      const stepCount = 9;
      for (let s = 0; s < stepCount; s++) {
        const sw = bounds.w * (1 - s * 0.06);
        const step = new THREE.Mesh(
          new THREE.BoxGeometry(sw, 0.56, bounds.d / stepCount),
          s % 2 === 0 ? mats.plazaStone : mats.roofSage
        );
        step.position.set(
          part.centroid[0],
          baseY + s * 0.52 + 0.25,
          bounds.minZ + ((s + 0.5) * bounds.d) / stepCount
        );
        step.receiveShadow = true;
        step.castShadow = true;
        g.add(step);
      }
      continue;
    }

    const minLvl = Math.max(0, part.minLevel || 0);
    const maxLvl = Math.max(minLvl + 0.4, part.levels || 3);
    const y0 = baseY + minLvl * FLOOR_HEIGHT;
    const h = (maxLvl - minLvl) * FLOOR_HEIGHT;
    const { wallMat, roofMat } = pickPartMaterials(part, b.heroType, mats);

    const extraBottom = minLvl === 0 ? skirt : 0;
    const mesh = extrudeRing(part.ring, part.holes, h + extraBottom, y0 - extraBottom, wallMat, roofMat);
    if (mesh) g.add(mesh);

    if (minLvl === 0 && (part.material === 'sandstone' || part.color === 'khaki') && h <= 8) {
      const darkArch = new THREE.MeshStandardMaterial({ color: '#241c15', roughness: 0.9 });
      addTruePerimeterArchedColonnade(g, part.ring, baseY + 0.1, h, 5.8, mats.sandstone, darkArch, true);
    }

    if (maxLvl - minLvl >= 2 && part.material !== 'mirror' && part.roofMaterial !== 'glass') {
      const isDormMain = b.heroType === 'dorm' && maxLvl >= 5 && minLvl <= 1;
      addUpperFacade3DArticulation(
        g,
        part.ring,
        y0,
        h,
        Math.round(maxLvl - minLvl),
        mats.thadPlainStone,
        isDormMain ? 6.2 : 5.6,
        isDormMain
      );
    }

    if (maxLvl >= 3 && part.roofMaterial !== 'glass') {
      addRoofDetails(g, part.ring, part.centroid, y0 + h, mats.thadPlainStone, false);
    }
  }

  if (b.heroType === 'info_tower') {
    const tallParts = b.parts.filter(p => (p.levels || 0) >= 10);
    const towerCenter: Vec2 =
      tallParts.length > 0
        ? [
            tallParts.reduce((s, p) => s + p.centroid[0], 0) / tallParts.length,
            tallParts.reduce((s, p) => s + p.centroid[1], 0) / tallParts.length
          ]
        : b.centroid;
    const pt = new THREE.PointLight('#ffca72', 0, 120, 1.4);
    pt.position.set(towerCenter[0], baseY + 46, towerCenter[1] + 10);
    g.add(pt);
    nightLights.push(pt);
  } else if (b.heroType === 'dorm') {
    const topParts = b.parts.filter(p => (p.levels || 0) >= 6 && (p.minLevel || 0) === 0);
    for (const tp of topParts) {
      const inset = scaleRingAroundCentroid(tp.ring, tp.centroid, 0.88);
      const cap = extrudeRing(inset, [], 1.35, baseY + (tp.levels || 6) * FLOOR_HEIGHT, mats.dormRoofCharcoal, mats.dormRoofCharcoal);
      if (cap) g.add(cap);
    }
  }

  return g;
}

/**
 * Photo 6 & Real-Campus Exact Stadium Grandstands:
 * - East Grandstand (w1452925880, right side beside Museum/Library): 体育学院（田径场东看台）
 *   16-tier stepped yellow-stone bleachers facing West toward the pitch + 3 dark vomitory portals +
 *   2-3 story 体育学院 sandstone & glass teaching/office building integrated along its East facade!
 * - West Grandstand (w1452925881, left side): 田径场主席台（西看台）
 *   12-tier open stepped bleachers + Photo 6 exact center-only curved silver-grey cantilevered rostrum canopy!
 */
function buildHeroGrandstand(b: BuildingData, baseY: number, mats: MaterialPalette): THREE.Group {
  const g = new THREE.Group();
  const bounds = ringBounds(b.ring);
  const cx = b.centroid[0], cz = b.centroid[1];
  const isEastSportsCollege = cx > 130;

  // Deep solid sandstone foundation skirt (cleanly bridges terrace drop on East side!)
  const skirtMesh = extrudeRing(b.ring, [], 9.5, baseY - 9.0, mats.sandstone, mats.plazaStone);
  if (skirtMesh) g.add(skirtMesh);

  // Find longest edge direction and guarantee local +Z ALWAYS faces the stadium pitch (160.7, -72.0)!
  let bestLen = 0, bestAngle = 0;
  for (let i = 0; i < b.ring.length; i++) {
    const a = b.ring[i], p = b.ring[(i + 1) % b.ring.length];
    const len = Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (len > bestLen) {
      bestLen = len;
      bestAngle = Math.atan2(-(p[1] - a[1]), p[0] - a[0]);
    }
  }
  const toPitchX = 160.7 - cx;
  const toPitchZ = -72.0 - cz;
  // In Three.js rotation.y = theta maps local +Z (0,0,1) to (sin(theta), 0, cos(theta))
  const dotPitch = Math.sin(bestAngle) * toPitchX + Math.cos(bestAngle) * toPitchZ;
  if (dotPitch < 0) bestAngle += Math.PI;

  const length = Math.max(bounds.w, bounds.d) * 0.96;
  const depth = Math.min(bounds.w, bounds.d) * 0.92;
  const bleacherMat = new THREE.MeshStandardMaterial({ color: '#d8cb90', roughness: 0.86 });
  const aisleMat = new THREE.MeshStandardMaterial({ color: '#c4b898', roughness: 0.9 });
  const darkVomitoryMat = new THREE.MeshStandardMaterial({ color: '#24201c', roughness: 0.95 });

  const container = new THREE.Group();
  container.position.set(cx, baseY, cz);
  container.rotation.y = bestAngle;

  // Bleachers step UP from +Z (front/pitch edge, low) toward -Z (back/outer wall, high)!
  const tiers = isEastSportsCollege ? 16 : 12;
  const stepD = depth / tiers;
  const rise = isEastSportsCollege ? 10.2 : 7.4;

  for (let i = 0; i < tiers; i++) {
    const h = 0.85 + (i / (tiers - 1)) * rise;
    const zPos = depth * 0.5 - (i + 0.5) * stepD;
    const step = new THREE.Mesh(new THREE.BoxGeometry(length, h, stepD + 0.08), i % 2 === 0 ? bleacherMat : aisleMat);
    step.position.set(0, h * 0.5, zPos);
    step.castShadow = true;
    step.receiveShadow = true;
    container.add(step);
  }

  // Front low track-side safety parapet (+Z)
  const frontWall = new THREE.Mesh(new THREE.BoxGeometry(length + 0.4, 1.35, 0.45), mats.thadPlainStone);
  frontWall.position.set(0, 0.68, depth * 0.5 + 0.15);
  frontWall.castShadow = true;
  container.add(frontWall);

  // Sloped sandstone gable end walls sealing North & South ends (matching Photo 6 wedge silhouette!)
  const endShape = new THREE.Shape();
  endShape.moveTo(-depth * 0.5, 0);
  endShape.lineTo(depth * 0.5, 0);
  endShape.lineTo(depth * 0.5, 1.4);
  endShape.lineTo(-depth * 0.5, rise + 1.15);
  endShape.closePath();
  const endGeo = new THREE.ExtrudeGeometry(endShape, { depth: 0.9, bevelEnabled: false });
  endGeo.rotateY(-Math.PI / 2); // maps shape X->+Z, shape Y->+Y, extrude Z->-X
  for (const side of [-1, 1]) {
    const endWall = new THREE.Mesh(endGeo, mats.thadPlainStone);
    endWall.position.set(side * (length * 0.5) + (side > 0 ? 0.45 : -0.45), 0, 0);
    endWall.castShadow = true;
    endWall.receiveShadow = true;
    container.add(endWall);
  }

  if (isEastSportsCollege) {
    // 1. Three dark recessed entrance vomitories along the East Grandstand bleachers (Photo 6!)
    for (const vx of [-length * 0.28, 0, length * 0.28]) {
      const portal = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.8, 1.6), darkVomitoryMat);
      portal.position.set(vx, rise * 0.58 + 1.2, -depth * 0.08);
      container.add(portal);
      const hood = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.45, 2.2), mats.thadPlainStone);
      hood.position.set(vx, rise * 0.58 + 2.7, -depth * 0.08);
      container.add(hood);
    }

    // 2. Full 2-3 story 体育学院 academic/office building integrated cleanly flush behind the East (-Z) back wall!
    const collegeH = rise + 0.85;
    const backWallDepth = depth * 0.28;
    const collegeGeo = new THREE.BoxGeometry(length * 0.98, collegeH, backWallDepth);
    normalizeBoxUVs(collegeGeo, length * 0.98, collegeH, backWallDepth);
    const collegeBody = new THREE.Mesh(collegeGeo, [
      mats.splitBrick,
      mats.splitBrick,
      mats.roofConcrete,
      mats.roofConcrete,
      mats.splitBrick,
      mats.splitBrick
    ]);
    collegeBody.position.set(0, collegeH * 0.5, -depth * 0.5 + backWallDepth * 0.5 - 0.15);
    collegeBody.castShadow = true;
    collegeBody.receiveShadow = true;
    container.add(collegeBody);

    // 1F sandstone arched entrance colonnade on the East (-Z) academic facade facing Museum & Library!
    const archBackGeo = createTrueArchedWallGeometry(length * 0.94, 4.4, 1.1, 6.2);
    const archBack = new THREE.Mesh(archBackGeo, mats.sandstone);
    archBack.position.set(0, 0.05, -depth * 0.5 - 0.65);
    archBack.castShadow = true;
    container.add(archBack);

    // Upper horizontal stone cornice & roof parapet along East rim
    const topRim = new THREE.Mesh(new THREE.BoxGeometry(length + 0.6, 0.9, 1.2), mats.thadPlainStone);
    topRim.position.set(0, collegeH + 0.35, -depth * 0.5);
    topRim.castShadow = true;
    container.add(topRim);

    // Carved gold-on-crimson "体 育 学 院" plaques on BOTH East entrance facade & West upper rim!
    const peTitleEast = createCarvedTextMesh('体 育 学 院', 13, 2.6, '#f8d880', '#7b231b', '#f8d880');
    peTitleEast.position.set(0, collegeH - 1.5, -depth * 0.5 - 0.85);
    peTitleEast.rotation.y = Math.PI;
    container.add(peTitleEast);

    const peTitleWest = createCarvedTextMesh('延安大学体育学院', 15, 2.4, '#f8d880', '#7b231b', '#f8d880');
    peTitleWest.position.set(0, collegeH + 0.35, -depth * 0.5 + 0.66);
    container.add(peTitleWest);
  } else {
    // Photo 6 EXACT West Rostrum Grandstand (田径场主席台):
    // Clean sandstone + window back facade + 1F arched entrances facing West Stadium Plaza!
    const backH = rise + 0.9;
    const backWallGeo = new THREE.BoxGeometry(length * 0.96, backH, depth * 0.28);
    normalizeBoxUVs(backWallGeo, length * 0.96, backH, depth * 0.28);
    const backWall = new THREE.Mesh(backWallGeo, mats.splitBrick);
    backWall.position.set(0, backH * 0.5, -depth * 0.36);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    container.add(backWall);

    const westArchGeo = createTrueArchedWallGeometry(length * 0.92, 4.0, 0.9, 6.4);
    const westArch = new THREE.Mesh(westArchGeo, mats.sandstone);
    westArch.position.set(0, 0.05, -depth * 0.5 - 0.15);
    westArch.castShadow = true;
    container.add(westArch);

    const rostrumLen = length * 0.34;
    // White broadcast / VIP rostrum box under center canopy
    const vipBox = new THREE.Mesh(new THREE.BoxGeometry(rostrumLen * 0.86, 3.6, depth * 0.42), mats.oldlacePlaster);
    vipBox.position.set(0, rise + 1.4, -depth * 0.26);
    vipBox.castShadow = true;
    container.add(vipBox);

    const vipGlass = new THREE.Mesh(new THREE.BoxGeometry(rostrumLen * 0.72, 2.0, 0.35), mats.glassCurtain);
    vipGlass.position.set(0, rise + 1.7, -depth * 0.04);
    container.add(vipGlass);

    // Sleek curved silver-white cantilevered roof shell covering ONLY the central rostrum (Photo 6!)
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#d8dde2', roughness: 0.36, metalness: 0.45 });
    const segments = 5;
    const canopySpanZ = depth * 1.12;
    const segD = canopySpanZ / segments;
    for (let s = 0; s < segments; s++) {
      const t = (s + 0.5) / segments; // 0 = back (-Z), 1 = front (+Z)
      const archY = Math.sin(t * Math.PI) * 1.35 + (1 - t) * 0.55;
      const tilt = Math.cos(t * Math.PI) * 0.22;
      const panel = new THREE.Mesh(new THREE.BoxGeometry(rostrumLen, 0.38, segD + 0.18), canopyMat);
      panel.position.set(0, rise + 4.3 + archY, -depth * 0.52 + t * canopySpanZ);
      panel.rotation.x = tilt;
      panel.castShadow = true;
      panel.receiveShadow = true;
      container.add(panel);
    }

    // Slim dark-steel diagonal support struts for the cantilevered canopy
    for (const sx of [-rostrumLen * 0.44, -rostrumLen * 0.16, rostrumLen * 0.16, rostrumLen * 0.44]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 5.4, 8), mats.darkSteel);
      strut.position.set(sx, rise + 2.4, -depth * 0.38);
      strut.rotation.x = 0.26;
      strut.castShadow = true;
      container.add(strut);
    }
  }

  g.add(container);
  return g;
}

function buildSingleFootprintBuilding(
  b: BuildingData,
  baseY: number,
  mats: MaterialPalette,
  nightLights: THREE.PointLight[]
): THREE.Group {
  const g = new THREE.Group();
  const skirt = 9.0;

  if (b.heroType === 'gazebo') {
    const r = 3.2;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.6, r + 0.9, 0.8 + skirt, 6), mats.plazaStone);
    base.position.set(b.centroid[0], baseY + 0.4 - skirt * 0.5, b.centroid[1]);
    g.add(base);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 3.6, 8), mats.darkTimber);
      col.position.set(b.centroid[0] + Math.cos(a) * (r - 0.3), baseY + 2.6, b.centroid[1] + Math.sin(a) * (r - 0.3));
      col.castShadow = true;
      g.add(col);
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(r + 1.4, 2.5, 6), mats.dormRoofCharcoal);
    roof.position.set(b.centroid[0], baseY + 5.6, b.centroid[1]);
    roof.castShadow = true;
    g.add(roof);
    return g;
  }

  if (b.heroType === 'shed') {
    const bounds = ringBounds(b.ring);
    const roof = extrudeRing(b.ring, [], 0.35, baseY + 2.7, mats.darkSteel, mats.glassSkylight);
    if (roof) g.add(roof);
    for (const [px, pz] of [
      [bounds.minX + 1, bounds.minZ + 1],
      [bounds.maxX - 1, bounds.minZ + 1],
      [bounds.minX + 1, bounds.maxZ - 1],
      [bounds.maxX - 1, bounds.maxZ - 1]
    ]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.8, 6), mats.darkSteel);
      post.position.set(px, baseY + 1.4, pz);
      g.add(post);
    }
    return g;
  }

  if (b.heroType === 'grandstand') {
    return buildHeroGrandstand(b, baseY, mats);
  }

  if (b.heroType === 'podium') {
    // Photo 5 EXACT Open See-Through Yellow-Sandstone Arched Corridor Bridge (拱券连廊) between 4#/5# & 1#/2# Teaching Buildings!
    // Open walk-through arches with sky & trees visible behind them (NO solid black core!)
    const h = 4.6;
    const roofDeck = extrudeRing(b.ring, [], 0.65, baseY + h - 0.55, mats.sandstone, mats.plazaStone);
    if (roofDeck) g.add(roofDeck);
    const openArchMat = new THREE.MeshStandardMaterial({ visible: false });
    addTruePerimeterArchedColonnade(g, b.ring, baseY, h, 5.6, mats.sandstone, openArchMat, true);
    return g;
  }

  if (b.heroType === 'museum' || b.heroType === 'wenhui') {
    const f1H = 4.8;
    const f1Base = extrudeRing(b.ring, [], skirt + 0.3, baseY - skirt, mats.sandstone, mats.plazaStone);
    if (f1Base) g.add(f1Base);
    const f1Inner = scaleRingAroundCentroid(b.ring, b.centroid, 0.95);
    const f1 = extrudeRing(f1Inner, [], f1H, baseY, mats.sandstoneDark, mats.plazaStone);
    if (f1) g.add(f1);
    const darkArch = new THREE.MeshStandardMaterial({ color: '#241c15', roughness: 0.9 });
    addTruePerimeterArchedColonnade(g, b.ring, baseY + 0.15, f1H, 6.2, mats.sandstone, darkArch, true);

    const upperRing = scaleRingAroundCentroid(b.ring, b.centroid, 0.9);
    const upperLevels = Math.max(2, b.levels - 1);
    const upperH = upperLevels * FLOOR_HEIGHT + 0.8;
    // Photo 6: Museum & History Hall have clean pale sage-green roof decks + muted THAD stone walls!
    const upper = extrudeRing(upperRing, [], upperH, baseY + f1H, mats.libraryWall, mats.roofSage);
    if (upper) g.add(upper);
    addUpperFacade3DArticulation(g, upperRing, baseY + f1H, upperH, upperLevels, mats.thadPlainStone, 5.4, false);
    addRoofDetails(g, upperRing, b.centroid, baseY + f1H + upperH, mats.thadPlainStone, true);

    const pt = new THREE.PointLight('#ffbf6a', 0, 85, 1.5);
    pt.position.set(b.centroid[0], baseY + f1H + upperH + 5, b.centroid[1]);
    g.add(pt);
    nightLights.push(pt);
    return g;
  }

  if (b.heroType === 'context') {
    const h = Math.max(8, b.levels * 3.3);
    const mesh = extrudeRing(b.ring, b.holes, h + skirt * 2.0, baseY - skirt * 2.0, mats.contextBldg, mats.roofConcrete);
    if (mesh) {
      mesh.castShadow = false;
      g.add(mesh);
    }
    return g;
  }

  // College buildings (Photo 7!), dining halls, Wenyuan dorms, faculty apartments
  const levels = Math.max(1, b.levels || 4);
  const f1H = levels >= 3 ? 4.4 : 3.8;
  const upperLevels = Math.max(0, levels - 1);
  const upperH = upperLevels * FLOOR_HEIGHT;

  const baseMesh = extrudeRing(b.ring, b.holes, f1H + skirt, baseY - skirt, mats.sandstone, mats.roofConcrete);
  if (baseMesh) g.add(baseMesh);

  if (b.heroType === 'dining' || b.heroType === 'college') {
    const darkArch = new THREE.MeshStandardMaterial({ color: '#241c15', roughness: 0.9 });
    addTruePerimeterArchedColonnade(g, b.ring, baseY + 0.1, f1H, 6.0, mats.sandstone, darkArch, false);
  }

  if (upperH > 0.5) {
    const wallMat =
      b.heroType === 'dorm' || b.heroType === 'faculty_apt'
        ? mats.dormFacade
        : b.heroType === 'dining'
          ? mats.splitBrickWarm
          : mats.splitBrick;
    const roofMat =
      b.heroType === 'dorm'
        ? mats.dormRoofCharcoal
        : b.roofColor === 'green' || b.roofMaterial === 'grass'
          ? mats.roofGreen
          : mats.roofConcrete;
    const upper = extrudeRing(b.ring, b.holes, upperH, baseY + f1H, wallMat, roofMat);
    if (upper) g.add(upper);
    addUpperFacade3DArticulation(
      g,
      b.ring,
      baseY + f1H,
      upperH,
      upperLevels,
      mats.thadPlainStone,
      5.8,
      b.heroType === 'dorm' || b.heroType === 'faculty_apt'
    );
    addRoofDetails(g, b.ring, b.centroid, baseY + f1H + upperH, mats.thadPlainStone, b.area > 600);
  }

  return g;
}

export function buildCampusBuildings(
  data: CampusData,
  terrain: TerrainSystem,
  mats: MaterialPalette
): BuildingBuildResult {
  const group = new THREE.Group();
  group.name = 'CampusBuildings';
  const interactables: THREE.Object3D[] = [];
  const nightLights: THREE.PointLight[] = [];
  const animatedFlags: THREE.Mesh[] = [];

  for (const b of data.buildings) {
    const baseY = terrain.getHeight(b.centroid[0], b.centroid[1]);
    let bldgGroup: THREE.Group;

    if (b.heroType === 'library') {
      bldgGroup = buildHeroLibrary(b, baseY, mats, nightLights);
    } else if (b.heroType === 'sports_center') {
      bldgGroup = buildHeroSportsCenter(b, baseY, mats, nightLights);
    } else if (b.heroType === 'admin') {
      bldgGroup = buildHeroAdmin(b, baseY, mats, nightLights);
    } else if (b.parts && b.parts.length > 0) {
      bldgGroup = buildMultiPartBuilding(b, baseY, mats, nightLights);
    } else {
      bldgGroup = buildSingleFootprintBuilding(b, baseY, mats, nightLights);
    }

    bldgGroup.name = b.name || b.id;

    if (b.inCampus && b.heroType !== 'shed') {
      const info = {
        id: b.id,
        name: b.name,
        heroType: b.heroType,
        desc: b.desc,
        levels: b.levels,
        area: b.area,
        centroid: b.centroid,
        groundY: baseY
      };
      bldgGroup.userData.buildingInfo = info;
      bldgGroup.traverse(obj => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.userData.buildingInfo = info;
          interactables.push(obj);
        }
      });
    }

    group.add(bldgGroup);
  }

  let hasMainGate = false;
  for (const poi of data.pois) {
    const gy = terrain.getHeight(poi.pt[0], poi.pt[1]);
    if (poi.kind === 'main_gate') {
      hasMainGate = true;
      // Align East Main Gate dead-center on the true Library -> Flagpole -> Front Central Plaza ceremonial axis (z = 22.2)!
      const axisGatePt: Vec2 = [496, 22.2];
      const gateY = terrain.getHeight(axisGatePt[0], axisGatePt[1]);
      const gate = buildMainEastGate(axisGatePt, gateY, mats, nightLights);
      gate.traverse(obj => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.userData.buildingInfo = gate.userData.buildingInfo;
          interactables.push(obj);
        }
      });
      group.add(gate);
    } else if (poi.kind === 'flagpole') {
      const { group: fpGroup, flag } = buildFlagpole(poi.pt, gy, mats);
      group.add(fpGroup);
      animatedFlags.push(flag);
    }
  }

  if (!hasMainGate) {
    const pt: Vec2 = [496, 22.2];
    const gate = buildMainEastGate(pt, terrain.getHeight(pt[0], pt[1]), mats, nightLights);
    group.add(gate);
  }

  return { group, interactables, nightLights, animatedFlags };
}
