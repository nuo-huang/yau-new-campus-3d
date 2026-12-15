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
 * Crisp high-res golden/crimson Chinese calligraphy signboard
 */
function createSignboardMesh(
  text: string,
  width: number,
  height: number,
  bgHex = '#7c241b',
  textHex = '#f5d278'
): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = textHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

  ctx.fillStyle = textHex;
  ctx.font = 'bold 72px "Microsoft YaHei", "KaiTi", "STKaiti", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(textHex),
    emissiveMap: tex,
    emissiveIntensity: 0.22,
    roughness: 0.35,
    metalness: 0.32
  });

  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.35), mat);
  mesh.castShadow = true;
  return mesh;
}

/**
 * TRUE 3D SEMICIRCULAR CAVE-DWELLING ARCH WALL (真三维黄砂岩窑洞圆拱长廊 + 十字花格女儿墙)!
 * Extrudes an actual wall with real semicircular absarc() arch voids + perforated parapet blocks!
 */
function createTrueArchedWallGeometry(
  len: number,
  archHeight: number,
  depth: number,
  bayWidth: number
): THREE.BufferGeometry {
  const count = Math.max(2, Math.floor(len / bayWidth));
  const step = len / count;
  const pierW = Math.min(1.15, step * 0.24);
  const archW = Math.max(1.2, step - pierW);
  const r = archW * 0.5;
  const springY = Math.max(1.2, archHeight - r - 0.95);

  const shape = new THREE.Shape();
  shape.moveTo(-len * 0.5, 0);
  shape.lineTo(len * 0.5, 0);
  shape.lineTo(len * 0.5, archHeight);
  shape.lineTo(-len * 0.5, archHeight);
  shape.closePath();

  // Cut TRUE semicircular Yan'an cave-dwelling arches!
  for (let i = 0; i < count; i++) {
    const cx = -len * 0.5 + (i + 0.5) * step;
    const hole = new THREE.Path();
    hole.moveTo(cx - r, 0.08);
    hole.lineTo(cx - r, springY);
    hole.absarc(cx, springY, r, Math.PI, 0, true);
    hole.lineTo(cx + r, 0.08);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 10
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  normalizeExtrudeUVs(geo);
  return geo;
}

/**
 * Wrap a building perimeter in TRUE 3D semicircular yellow-sandstone cave arches + perforated parapet!
 */
function addTruePerimeterArchedColonnade(
  parent: THREE.Group,
  ring: Vec2[],
  baseY: number,
  archHeight: number,
  bayWidth: number,
  pierMat: THREE.Material,
  recessMat: THREE.Material,
  addPerforatedParapet = true
) {
  const n = ring.length;
  const parapetGeos: THREE.BufferGeometry[] = [];

  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < bayWidth * 1.15) continue;

    const angle = Math.atan2(-dz, dx);
    const mx = (a[0] + b[0]) * 0.5;
    const mz = (a[1] + b[1]) * 0.5;

    // 1. TRUE 3D extruded semicircular arch wall!
    const wallGeo = createTrueArchedWallGeometry(len + 0.3, archHeight, 1.45, bayWidth);
    const wallMesh = new THREE.Mesh(wallGeo, pierMat);
    wallMesh.position.set(mx, baseY, mz);
    wallMesh.rotation.y = angle;
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    parent.add(wallMesh);

    // 2. Recessed dark vaulted arcade interior behind the arches
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(len - 0.3, archHeight - 0.4, 0.32), recessMat);
    backWall.position.set(mx, baseY + (archHeight - 0.4) * 0.5, mz);
    backWall.rotation.y = angle;
    parent.add(backWall);

    // 3. Sculpted cornice ledge + iconic Yan'an perforated cross-block parapet (十字花格女儿墙)
    const ledge = new THREE.BoxGeometry(len + 0.65, 0.38, 1.85);
    ledge.rotateY(angle);
    ledge.translate(mx, baseY + archHeight + 0.16, mz);
    parapetGeos.push(ledge);

    if (addPerforatedParapet) {
      const dentilCount = Math.min(36, Math.max(4, Math.floor(len / 1.55)));
      const dStep = len / dentilCount;
      for (let d = 0; d < dentilCount; d++) {
        const t = (d + 0.5) / dentilCount;
        const px = a[0] + dx * t;
        const pz = a[1] + dz * t;
        const block = new THREE.BoxGeometry(dStep * 0.52, 0.68, 0.55);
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
 * Add REAL 3D architectural articulation to upper stories:
 * - Horizontal protruding floor-slab stringcourse ledges (层间腰线挑檐)
 * - Vertical rhythmic pilasters/fins (立面竖向肋柱) casting real crisp sunlight shadows!
 * - Optional projecting student dormitory balconies!
 * All merged into ONE fast draw call per building for 60fps performance!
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

    // 1. Horizontal floor-slab stringcourse cornices at every story + top crown
    for (let s = 1; s <= stories; s++) {
      const sy = yStart + s * stepH;
      const isCrown = s === stories;
      const ledge = new THREE.BoxGeometry(len + 0.45, isCrown ? 0.55 : 0.26, isCrown ? 1.15 : 0.72);
      ledge.rotateY(angle);
      ledge.translate(mx, sy, mz);
      geos.push(ledge);
    }

    // 2. Vertical architectural pilasters/fins along the facade!
    if (len >= baySpacing * 1.4) {
      const bays = Math.min(28, Math.max(2, Math.floor(len / baySpacing)));
      for (let k = 0; k <= bays; k++) {
        const t = k / bays;
        const px = a[0] + dx * t;
        const pz = a[1] + dz * t;
        const pil = new THREE.BoxGeometry(0.42, totalHeight + 0.35, 0.78);
        pil.rotateY(angle);
        pil.translate(px, yStart + totalHeight * 0.5, pz);
        geos.push(pil);

        // 3. Projecting dormitory balcony slabs & parapet panels!
        if (addBalconies && k < bays && len > 18) {
          const bx = a[0] + dx * ((k + 0.5) / bays);
          const bz = a[1] + dz * ((k + 0.5) / bays);
          const bw = (len / bays) * 0.72;
          for (let s = 0; s < stories; s++) {
            const by = yStart + s * stepH + 0.95;
            const bal = new THREE.BoxGeometry(bw, 0.85, 1.35);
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

/**
 * Crisp rooftop parapet coping + oriented mechanical penthouse
 */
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
    const p = new THREE.BoxGeometry(len + 0.3, 0.95, 0.55);
    p.rotateY(Math.atan2(-dz, dx));
    p.translate((a[0] + b[0]) * 0.5, roofY + 0.48, (a[1] + b[1]) * 0.5);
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
      const pw = Math.min(9.5, bounds.w * 0.18);
      const pd = Math.min(7.0, bounds.d * 0.18);
      const ph = 2.5;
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
 * HERO LANDMARK 1: 延安大学新城校区图书馆
 * 6-story THAD stepped cave-dwelling architecture with TRUE 3D semicircular sandstone arches,
 * perforated cross-block parapets, 3D floor cornices & pilasters, zig-zag entrance buttresses,
 * recessed blue-glass atrium & grand ceremonial staircase!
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

  // 1F Grand Yellow Sandstone Podium + TRUE 3D Semicircular Cave Arches & Cross-Block Parapet!
  const f1H = 5.6;
  const f1Inner = scaleRingAroundCentroid(b.ring, b.centroid, 0.96);
  const f1Core = extrudeRing(f1Inner, [], f1H + skirt, baseY - skirt, mats.sandstoneDark, mats.plazaStone);
  if (f1Core) g.add(f1Core);
  // Solid sandstone foundation terrace below 1F arches
  const f1Base = extrudeRing(b.ring, [], skirt + 0.4, baseY - skirt, mats.sandstone, mats.plazaStone);
  if (f1Base) g.add(f1Base);

  const warmArcadeRecess = new THREE.MeshStandardMaterial({
    color: '#2d231a',
    emissive: '#e8a24e',
    emissiveIntensity: 0.16,
    roughness: 0.85
  });
  mats.emissiveMaterials.push(warmArcadeRecess);
  addTruePerimeterArchedColonnade(g, b.ring, baseY + 0.2, f1H, 6.2, mats.sandstone, warmArcadeRecess, true);

  // 2F–4F Symmetrical Twin Stepped Wings (North & South wings framing the iconic central entrance recess!)
  const wingW = bounds.w * 0.90;
  const wingD = bounds.d * 0.36;
  const f2H = 10.8;
  const f3H = 7.4;

  for (const dir of [-1, 1]) {
    const wz = b.centroid[1] + dir * (bounds.d * 0.27);
    const wingRing2: Vec2[] = [
      [b.centroid[0] - wingW * 0.5, wz - wingD * 0.5],
      [b.centroid[0] + wingW * 0.5, wz - wingD * 0.5],
      [b.centroid[0] + wingW * 0.5, wz + wingD * 0.5],
      [b.centroid[0] - wingW * 0.5, wz + wingD * 0.5]
    ];
    const w2 = extrudeRing(wingRing2, [], f2H, baseY + f1H, mats.splitBrick, mats.roofGreen);
    if (w2) g.add(w2);
    addUpperFacade3DArticulation(g, wingRing2, baseY + f1H, f2H, 3, mats.sandstone, 5.2, false);
    addRoofDetails(g, wingRing2, [b.centroid[0], wz], baseY + f1H + f2H, mats.sandstone, false);

    // 5F–6F Upper Stepped Loess Cave Terrace on each twin wing (teal-slate roof deck!)
    const wingRing3 = scaleRingAroundCentroid(wingRing2, [b.centroid[0], wz], 0.84);
    const w3 = extrudeRing(wingRing3, [], f3H, baseY + f1H + f2H, mats.splitBrickWarm, mats.roofGreen);
    if (w3) g.add(w3);
    addUpperFacade3DArticulation(g, wingRing3, baseY + f1H + f2H, f3H, 2, mats.sandstone, 5.0, false);
    addRoofDetails(g, wingRing3, [b.centroid[0], wz], baseY + f1H + f2H + f3H, mats.sandstone, false);
  }

  // Central Recessed Atrium Bridge linking the North & South Wings (creating the famous H-shaped Library courtyard!)
  const bridgeW = bounds.w * 0.58;
  const bridgeD = bounds.d * 0.30;
  const bridgeCore = new THREE.Mesh(
    new THREE.BoxGeometry(bridgeW, f2H + f3H - 1.0, bridgeD),
    mats.splitBrick
  );
  bridgeCore.position.set(b.centroid[0] - bounds.w * 0.08, baseY + f1H + (f2H + f3H - 1.0) * 0.5, b.centroid[1]);
  bridgeCore.castShadow = true;
  bridgeCore.receiveShadow = true;
  g.add(bridgeCore);

  // Central Gridded Glass Atrium Skylight spanning the link atrium
  const totalTop = baseY + f1H + f2H + f3H;
  const skylight = new THREE.Mesh(new THREE.BoxGeometry(bridgeW * 0.86, 2.2, bridgeD * 0.92), mats.glassSkylight);
  skylight.position.set(b.centroid[0] - bounds.w * 0.08, totalTop + 0.6, b.centroid[1]);
  g.add(skylight);
  for (let i = -3; i <= 3; i++) {
    const m1 = new THREE.Mesh(new THREE.BoxGeometry(bridgeW * 0.88, 2.4, 0.42), mats.sandstoneDark);
    m1.position.set(b.centroid[0] - bounds.w * 0.08, totalTop + 0.65, b.centroid[1] + i * (bridgeD * 0.14));
    g.add(m1);
  }

  // Deeply recessed East Central Blue-Tinted Glass Atrium Portal inside the courtyard slot!
  const portalX = b.centroid[0] + bridgeW * 0.42;
  const portalGlass = new THREE.Mesh(new THREE.BoxGeometry(2.4, f2H + f3H - 1.2, bridgeD * 0.96), mats.glassCurtain);
  portalGlass.position.set(portalX, baseY + f1H + (f2H + f3H) * 0.5, b.centroid[1]);
  g.add(portalGlass);
  for (let m = -3; m <= 3; m++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(2.8, f2H + f3H - 0.8, 0.42), mats.sandstone);
    fin.position.set(portalX + 0.25, baseY + f1H + (f2H + f3H) * 0.5, b.centroid[1] + m * (bridgeD * 0.14));
    g.add(fin);
  }

  // THAD iconic zig-zag stepped sandstone buttress piers flanking the grand central staircase!
  for (const dir of [-1, 1]) {
    const bz = b.centroid[1] + dir * 14.2;
    for (let tier = 0; tier < 4; tier++) {
      const bw = 10.2 - tier * 2.0;
      const bh = 4.8;
      const buttress = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 3.4), mats.sandstone);
      buttress.position.set(bounds.maxX - 3.2 + bw * 0.38, baseY + f1H + tier * 4.5 + bh * 0.5, bz);
      buttress.castShadow = true;
      buttress.receiveShadow = true;
      g.add(buttress);
    }
  }

  // Broad Grand Central Exterior Staircase descending East with cheek walls
  for (let s = 0; s < 9; s++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.58, 26 - s * 0.5), mats.plazaStone);
    step.position.set(bounds.maxX + 0.5 + s * 1.3, baseY + 4.8 - s * 0.54, b.centroid[1]);
    step.receiveShadow = true;
    step.castShadow = true;
    g.add(step);
  }

  const sign = createSignboardMesh('延安大学图书馆', 16, 3.8, '#6b221a', '#f7d57c');
  sign.position.set(bounds.maxX - 0.6, baseY + f1H + f2H - 1.2, b.centroid[1]);
  sign.rotation.y = Math.PI / 2;
  g.add(sign);

  const pt = new THREE.PointLight('#ffbb66', 0, 125, 1.4);
  pt.position.set(bounds.maxX + 14, baseY + 14, b.centroid[1]);
  g.add(pt);
  nightLights.push(pt);

  return g;
}

/**
 * HERO LANDMARK 2: 延安大学体育中心 (14th National Games Venue — TRUE 3D arched podium,
 * ribbed loess-wave upper facade, circular South skylights + linear North skylight bays!)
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

  // 1F TRUE 3D Yellow Sandstone Semicircular Arched Colonnade Podium
  const baseH = 6.6;
  const f1Base = extrudeRing(b.ring, [], skirt + 0.3, baseY - skirt, mats.sandstone, mats.plazaStone);
  if (f1Base) g.add(f1Base);
  const f1Inner = scaleRingAroundCentroid(b.ring, b.centroid, 0.96);
  const podium = extrudeRing(f1Inner, [], baseH, baseY, mats.sandstoneDark, mats.roofConcrete);
  if (podium) g.add(podium);

  const warmRecess = new THREE.MeshStandardMaterial({
    color: '#3c3024',
    emissive: '#c88c42',
    emissiveIntensity: 0.14,
    roughness: 0.85
  });
  addTruePerimeterArchedColonnade(g, b.ring, baseY + 0.2, baseH, 8.2, mats.sandstone, warmRecess, true);

  // Upper Ochre-Yellow Striated "Loess-Wave" Horizontal Main Hall Mass + 3D Ribs
  const upperRing = scaleRingAroundCentroid(b.ring, b.centroid, 0.91);
  const upperH = 12.2;
  const upper = extrudeRing(upperRing, [], upperH, baseY + baseH, mats.splitBrickWarm, mats.roofMetal);
  if (upper) g.add(upper);
  addUpperFacade3DArticulation(g, upperRing, baseY + baseH, upperH, 3, mats.sandstone, 7.2, false);
  addRoofDetails(g, upperRing, b.centroid, baseY + baseH + upperH, mats.sandstone, false);

  const roofY = baseY + baseH + upperH;
  const spanW = bounds.w * 0.72;
  const spanD = bounds.d * 0.72;

  // Area A (South): 16 Framed Circular Tubular Skylights on the Table Tennis Arena roof!
  const tubeGeo = new THREE.CylinderGeometry(2.6, 2.8, 1.4, 16);
  const rimGeo = new THREE.CylinderGeometry(3.0, 3.0, 0.45, 16);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const sx = b.centroid[0] + (c - 1.5) * (spanW * 0.19);
      const sz = b.centroid[1] + spanD * 0.08 + r * (spanD * 0.11);
      const tube = new THREE.Mesh(tubeGeo, mats.glassSkylight);
      tube.position.set(sx, roofY + 0.75, sz);
      g.add(tube);
      const rim = new THREE.Mesh(rimGeo, mats.sandstone);
      rim.position.set(sx, roofY + 0.25, sz);
      g.add(rim);
    }
  }

  // Area B (North): 8 Framed Parallel Linear Skylight Bays crowning the Natatorium!
  for (let i = 0; i < 8; i++) {
    const lz = b.centroid[1] - spanD * 0.1 - i * (spanD * 0.048);
    const bay = new THREE.Mesh(new THREE.BoxGeometry(spanW * 0.72, 1.4, 2.1), mats.glassSkylight);
    bay.position.set(b.centroid[0], roofY + 0.72, lz);
    g.add(bay);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(spanW * 0.74, 0.45, 2.5), mats.sandstone);
    frame.position.set(b.centroid[0], roofY + 0.25, lz);
    g.add(frame);
  }

  // Grand Glazed South Entrance Portico + Unobstructed Signboard + Exterior Stairs
  const lobbyZ = bounds.maxZ - 1.2;
  const lobbyFrame = new THREE.Mesh(new THREE.BoxGeometry(30, 12.4, 5.0), mats.sandstone);
  lobbyFrame.position.set(b.centroid[0], baseY + 6.2, lobbyZ);
  lobbyFrame.castShadow = true;
  g.add(lobbyFrame);

  const lobbyGlass = new THREE.Mesh(new THREE.BoxGeometry(26, 9.6, 5.4), mats.glassCurtain);
  lobbyGlass.position.set(b.centroid[0], baseY + 5.1, lobbyZ + 0.15);
  g.add(lobbyGlass);

  for (let i = -2; i <= 2; i++) {
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.72, 10.2, 5.7), mats.sandstone);
    mullion.position.set(b.centroid[0] + i * 5.2, baseY + 5.1, lobbyZ + 0.25);
    g.add(mullion);
  }

  const fascia = new THREE.Mesh(new THREE.BoxGeometry(32, 3.8, 6.0), mats.sandstone);
  fascia.position.set(b.centroid[0], baseY + 14.2, lobbyZ + 0.4);
  fascia.castShadow = true;
  g.add(fascia);

  const sign = createSignboardMesh('延安大学体育中心', 21, 3.6, '#7b231b', '#f8d880');
  sign.position.set(b.centroid[0], baseY + 14.3, lobbyZ + 3.55);
  g.add(sign);

  for (let s = 0; s < 5; s++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(28 - s * 1.2, 0.5, 1.3), mats.plazaStone);
    step.position.set(b.centroid[0], baseY + 2.2 - s * 0.45, lobbyZ + 3.2 + s * 1.2);
    step.receiveShadow = true;
    g.add(step);
  }

  const pt = new THREE.PointLight('#ffe0a3', 0, 140, 1.3);
  pt.position.set(b.centroid[0], baseY + 22, lobbyZ + 14);
  g.add(pt);
  nightLights.push(pt);

  return g;
}

/**
 * HERO LANDMARK 3: 行政楼 (9-story symmetrical monumental slab tower with 3D floor cornices & pilasters!)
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

  const f1H = 4.8;
  const f1 = extrudeRing(b.ring, b.holes, f1H + skirt, baseY - skirt, mats.sandstone, mats.roofConcrete);
  if (f1) g.add(f1);

  const mainH = 8 * FLOOR_HEIGHT;
  const main = extrudeRing(b.ring, b.holes, mainH, baseY + f1H, mats.splitBrick, mats.roofConcrete);
  if (main) g.add(main);
  addUpperFacade3DArticulation(g, b.ring, baseY + f1H, mainH, 8, mats.sandstone, 5.2, false);
  addRoofDetails(g, b.ring, b.centroid, baseY + f1H + mainH, mats.sandstone, true);

  // Monumental South Entrance Portico with 6 sandstone columns & steps
  const porticoW = Math.min(26, bounds.w * 0.45);
  const porticoZ = bounds.maxZ + 3.2;
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(porticoW + 3.4, 1.5, 7.6), mats.sandstone);
  canopy.position.set(b.centroid[0], baseY + f1H + 4.8, porticoZ);
  canopy.castShadow = true;
  g.add(canopy);

  for (let i = 0; i < 6; i++) {
    const cx = b.centroid[0] + (i / 5 - 0.5) * porticoW;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.54, f1H + 4.6, 12), mats.sandstone);
    col.position.set(cx, baseY + (f1H + 4.6) * 0.5, porticoZ + 2.6);
    col.castShadow = true;
    g.add(col);
  }

  const atriumW = porticoW * 0.68;
  const atrium = new THREE.Mesh(new THREE.BoxGeometry(atriumW, mainH - 3.0, 2.0), mats.glassCurtain);
  atrium.position.set(b.centroid[0], baseY + f1H + mainH * 0.5, bounds.maxZ + 0.3);
  g.add(atrium);
  for (let i = -2; i <= 2; i++) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.55, mainH - 2.2, 2.5), mats.sandstone);
    pil.position.set(b.centroid[0] + (i / 2) * (atriumW * 0.48), baseY + f1H + mainH * 0.5, bounds.maxZ + 0.45);
    g.add(pil);
  }

  const sign = createSignboardMesh('延安大学行政楼', 16, 3.8, '#7a221b', '#f8d77a');
  sign.position.set(b.centroid[0], baseY + f1H + mainH + 2.4, bounds.maxZ - 0.5);
  g.add(sign);

  const pt = new THREE.PointLight('#ffd280', 0, 105, 1.5);
  pt.position.set(b.centroid[0], baseY + 14, porticoZ + 8);
  g.add(pt);
  nightLights.push(pt);

  return g;
}

/**
 * HERO LANDMARK 4: 延安大学新城校区正校门（东门）— Real THAD Open Ceremonial Threshold:
 * Sculpted granite "延安大学" School-Name Boulder + Symmetric Yellow-Sandstone Gate Pavilions
 * with TRUE 3D semicircular inward arch cutouts + 4 recessed vertical slit windows!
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

  const skirt = 5.0;
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(56, 0.7 + skirt, 16), mats.plazaStone);
  plinth.position.set(0, -skirt * 0.5, 0);
  plinth.receiveShadow = true;
  g.add(plinth);

  // 1. Centerpiece: Monumental Rough-Hewn Granite School-Name Boulder (校名石)
  const boulderBase1 = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.65, 5.4), mats.plazaStone);
  boulderBase1.position.set(0, 0.65, 1.5);
  boulderBase1.receiveShadow = true;
  g.add(boulderBase1);

  const boulderBase2 = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.55, 4.2), mats.sandstoneDark);
  boulderBase2.position.set(0, 1.25, 1.5);
  g.add(boulderBase2);

  const boulderGeo = new THREE.DodecahedronGeometry(3.8, 1);
  boulderGeo.scale(2.2, 1.05, 0.56);
  const boulderMat = new THREE.MeshStandardMaterial({ color: '#cbc3b4', roughness: 0.9, metalness: 0.04 });
  const boulder = new THREE.Mesh(boulderGeo, boulderMat);
  boulder.position.set(0, 4.1, 1.5);
  boulder.castShadow = true;
  boulder.receiveShadow = true;
  g.add(boulder);

  const rockSignFront = createSignboardMesh('延 安 大 学', 11.4, 3.0, '#cfc7b7', '#b61e1a');
  rockSignFront.position.set(0, 4.2, 3.65);
  g.add(rockSignFront);

  const rockSignBack = createSignboardMesh('立身为公 · 学以致用', 11.4, 2.6, '#cfc7b7', '#b61e1a');
  rockSignBack.position.set(0, 4.2, -0.65);
  rockSignBack.rotation.y = Math.PI;
  g.add(rockSignBack);

  // 2. Symmetric North & South Yellow-Sandstone Gate Pavilions with TRUE 3D semicircular arch portal!
  for (const dir of [-1, 1]) {
    const px = dir * 19.0;
    const pav = new THREE.Group();
    pav.position.set(px, 0.35, 0);

    // Main monolithic yellow-sandstone gate pavilion
    const body = new THREE.Mesh(new THREE.BoxGeometry(11.6, 7.8, 9.8), mats.sandstone);
    body.position.y = 3.9;
    body.castShadow = true;
    body.receiveShadow = true;
    pav.add(body);

    const coping = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.65, 10.6), mats.sandstoneDark);
    coping.position.y = 8.1;
    coping.castShadow = true;
    pav.add(coping);

    // TRUE 3D Semicircular Arched Portal Frame facing inward across the gate axis!
    const archPortalGeo = createTrueArchedWallGeometry(9.6, 7.6, 1.2, 7.5);
    const archPortal = new THREE.Mesh(archPortalGeo, mats.sandstone);
    archPortal.rotation.y = Math.PI / 2;
    archPortal.position.set(-dir * 5.9, 0, 0);
    archPortal.castShadow = true;
    pav.add(archPortal);

    // Dark recessed arch interior
    const archDark = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 5.8, 4.4),
      new THREE.MeshStandardMaterial({ color: '#261e17', roughness: 0.9 })
    );
    archDark.position.set(-dir * 5.72, 2.9, 0);
    pav.add(archDark);

    // 4 signature deeply-framed narrow vertical slit windows on the East street-facing facade!
    for (let s = 0; s < 4; s++) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.05, 4.8, 0.55), mats.sandstoneDark);
      frame.position.set(-3.15 + s * 2.1, 3.9, 4.78);
      pav.add(frame);
      const slit = new THREE.Mesh(new THREE.BoxGeometry(0.72, 4.4, 0.62), mats.glassCurtain);
      slit.position.set(-3.15 + s * 2.1, 3.9, 4.82);
      pav.add(slit);
    }

    // Extending sandstone wing-wall
    const wing = new THREE.Mesh(new THREE.BoxGeometry(9.5, 4.0, 1.4), mats.sandstone);
    wing.position.set(dir * 10.2, 2.0, 1.2);
    wing.castShadow = true;
    pav.add(wing);

    g.add(pav);
  }

  const gateLight = new THREE.PointLight('#ffcf78', 0, 95, 1.3);
  gateLight.position.set(0, 9.5, 8);
  g.add(gateLight);
  nightLights.push(gateLight);

  g.userData.buildingInfo = {
    id: 'main_east_gate',
    name: '延安大学新城校区正校门（东门）',
    heroType: 'gate',
    desc: '坐落于延安市新区公学北路1号，采用清华大学建筑设计研究院开敞式礼仪门区设计：中轴矗立巨型花岗岩“延安大学”红字校名石，南北对称布置带真圆拱门洞与四道竖向窄窗的黄砂岩门房，直通红星广场与图书馆大台阶。',
    levels: 1,
    area: 540,
    centroid: pt,
    groundY: baseY
  };

  return g;
}

/**
 * Animated Chinese Five-Star Red Flag on a tall stainless-steel flagpole
 */
export function buildFlagpole(pt: Vec2, baseY: number, mats: MaterialPalette): { group: THREE.Group; flag: THREE.Mesh } {
  const g = new THREE.Group();
  g.position.set(pt[0], baseY, pt[1]);

  for (let i = 0; i < 3; i++) {
    const s = 6.2 - i * 1.3;
    const step = new THREE.Mesh(new THREE.BoxGeometry(s, 0.45, s), mats.plazaStone);
    step.position.y = i * 0.45 + 0.22;
    step.receiveShadow = true;
    g.add(step);
  }

  const poleH = 19;
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.22, poleH, 12),
    new THREE.MeshStandardMaterial({ color: '#e2e6ea', metalness: 0.85, roughness: 0.22 })
  );
  pole.position.y = 1.35 + poleH * 0.5;
  pole.castShadow = true;
  g.add(pole);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 12), mats.goldSign);
  finial.position.y = 1.35 + poleH + 0.2;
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
  flag.position.set(0.15, 1.35 + poleH - 1.5, 0);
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
  } else if (parentHeroType === 'dorm') {
    wallMat = mats.dormFacade;
    // Real 720yun drone color: dark charcoal-gray pitched/sloped roof finish on Huiyuan dorms!
    if ((part.levels || 0) >= 5) roofMat = mats.dormRoofCharcoal;
  } else if (parentHeroType === 'info_tower') {
    // Real 720yun drone color: darker warm taupe stone on 11F twin towers, pale cream on lower podium!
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

/**
 * Multi-part OSM Simple 3D Building with TRUE 3D sandstone arches + 3D floor cornices/pilasters + dorm balconies!
 */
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
      // Real-photo Luxun Art Academy semicircular stepped grass-and-stone amphitheater (台地剧场)!
      const bounds = ringBounds(part.ring);
      const stepCount = 9;
      for (let s = 0; s < stepCount; s++) {
        const sw = bounds.w * (1 - s * 0.06);
        const step = new THREE.Mesh(
          new THREE.BoxGeometry(sw, 0.56, bounds.d / stepCount),
          s % 2 === 0 ? mats.plazaStone : mats.roofGreen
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

    // TRUE 3D Semicircular Sandstone Arches on 1F sandstone podium parts!
    if (minLvl === 0 && (part.material === 'sandstone' || part.color === 'khaki') && h <= 8) {
      const darkArch = new THREE.MeshStandardMaterial({ color: '#2b221a', roughness: 0.9 });
      addTruePerimeterArchedColonnade(g, part.ring, baseY + 0.1, h, 5.8, mats.sandstone, darkArch, true);
    }

    // 3D Floor Ledges, Vertical Pilasters & Projecting Dorm Balconies!
    if (maxLvl - minLvl >= 2 && part.material !== 'mirror' && part.roofMaterial !== 'glass') {
      const isDormMain = b.heroType === 'dorm' && maxLvl >= 5 && minLvl <= 1;
      addUpperFacade3DArticulation(
        g,
        part.ring,
        y0,
        h,
        Math.round(maxLvl - minLvl),
        mats.sandstone,
        isDormMain ? 6.2 : 5.6,
        isDormMain
      );
    }

    if (maxLvl >= 3 && part.roofMaterial !== 'glass') {
      addRoofDetails(g, part.ring, part.centroid, y0 + h, mats.sandstone, false);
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
    const sign = createSignboardMesh('信息大厦', 16, 3.8, '#6e231a', '#f7d57c');
    sign.position.set(towerCenter[0], baseY + 11.2 * FLOOR_HEIGHT + 2.4, towerCenter[1] + 9.5);
    g.add(sign);

    const pt = new THREE.PointLight('#ffca72', 0, 120, 1.4);
    pt.position.set(towerCenter[0], baseY + 46, towerCenter[1] + 10);
    g.add(pt);
    nightLights.push(pt);
  } else if (b.heroType === 'student_center') {
    const sign = createSignboardMesh('大学生活动中心', 14, 3.2, '#7c251c', '#f7d57c');
    const bounds = ringBounds(b.ring);
    sign.position.set(bounds.minX + 2, baseY + 12.5, b.centroid[1]);
    sign.rotation.y = -Math.PI / 2;
    g.add(sign);
  } else if (b.heroType === 'dorm') {
    // Real 720yun aerial panorama: sleek dark charcoal-gray stepped/hipped roof crown inset cleanly inside roof!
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
 * Single-footprint campus buildings with TRUE 3D arches, pilasters & articulated facades!
 */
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
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 3.6, 8), mats.redBrick);
      col.position.set(b.centroid[0] + Math.cos(a) * (r - 0.3), baseY + 2.6, b.centroid[1] + Math.sin(a) * (r - 0.3));
      col.castShadow = true;
      g.add(col);
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(r + 1.4, 2.5, 6), mats.sandstoneDark);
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
    const mesh = extrudeRing(b.ring, b.holes, 7.5 + skirt, baseY - skirt, mats.sandstone, mats.plazaStone);
    if (mesh) g.add(mesh);
    const canopy = extrudeRing(b.ring, b.holes, 0.7, baseY + 10.5, mats.roofMetal, mats.roofMetal);
    if (canopy) g.add(canopy);
    return g;
  }

  if (b.heroType === 'podium') {
    const h = 4.5;
    const mesh = extrudeRing(b.ring, b.holes, h + skirt, baseY - skirt, mats.sandstone, mats.plazaStone);
    if (mesh) g.add(mesh);
    const darkArch = new THREE.MeshStandardMaterial({ color: '#2b241d', roughness: 0.92 });
    addTruePerimeterArchedColonnade(g, b.ring, baseY + 0.1, h, 5.8, mats.sandstone, darkArch, true);
    return g;
  }

  if (b.heroType === 'museum' || b.heroType === 'wenhui') {
    const f1H = 5.2;
    const f1Base = extrudeRing(b.ring, [], skirt + 0.3, baseY - skirt, mats.sandstone, mats.plazaStone);
    if (f1Base) g.add(f1Base);
    const f1Inner = scaleRingAroundCentroid(b.ring, b.centroid, 0.95);
    const f1 = extrudeRing(f1Inner, [], f1H, baseY, mats.sandstoneDark, mats.plazaStone);
    if (f1) g.add(f1);
    const darkArch = new THREE.MeshStandardMaterial({ color: '#2a221b', roughness: 0.9 });
    addTruePerimeterArchedColonnade(g, b.ring, baseY + 0.15, f1H, 6.2, mats.sandstone, darkArch, true);

    const upperRing = scaleRingAroundCentroid(b.ring, b.centroid, 0.89);
    const upperLevels = Math.max(2, b.levels - 1);
    const upperH = upperLevels * FLOOR_HEIGHT + 1.0;
    const upper = extrudeRing(upperRing, [], upperH, baseY + f1H, mats.splitBrickWarm, mats.roofConcrete);
    if (upper) g.add(upper);
    addUpperFacade3DArticulation(g, upperRing, baseY + f1H, upperH, upperLevels, mats.sandstone, 5.4, false);
    addRoofDetails(g, upperRing, b.centroid, baseY + f1H + upperH, mats.sandstone, true);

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

  // College buildings, dining halls, Wenyuan dorms, faculty apartments
  const levels = Math.max(1, b.levels || 4);
  const f1H = levels >= 3 ? 4.4 : 3.8;
  const upperLevels = Math.max(0, levels - 1);
  const upperH = upperLevels * FLOOR_HEIGHT;

  const baseMesh = extrudeRing(b.ring, b.holes, f1H + skirt, baseY - skirt, mats.sandstone, mats.roofConcrete);
  if (baseMesh) g.add(baseMesh);

  // Add TRUE 3D sandstone arches on Dining Halls & College Ground Floors!
  if (b.heroType === 'dining' || b.heroType === 'college') {
    const darkArch = new THREE.MeshStandardMaterial({ color: '#2b221a', roughness: 0.9 });
    addTruePerimeterArchedColonnade(g, b.ring, baseY + 0.1, f1H, 6.0, mats.sandstone, darkArch, false);
  }

  if (upperH > 0.5) {
    const wallMat =
      b.heroType === 'dorm' || b.heroType === 'faculty_apt'
        ? mats.dormFacade
        : b.heroType === 'dining'
          ? mats.splitBrickWarm
          : mats.splitBrick;
    const roofMat = b.roofColor === 'green' || b.roofMaterial === 'grass' ? mats.roofGreen : mats.roofConcrete;
    const upper = extrudeRing(b.ring, b.holes, upperH, baseY + f1H, wallMat, roofMat);
    if (upper) g.add(upper);
    addUpperFacade3DArticulation(
      g,
      b.ring,
      baseY + f1H,
      upperH,
      upperLevels,
      mats.sandstone,
      5.8,
      b.heroType === 'dorm' || b.heroType === 'faculty_apt'
    );
    addRoofDetails(g, b.ring, b.centroid, baseY + f1H + upperH, mats.sandstone, b.area > 600);
  }

  return g;
}

/**
 * Build ALL 86 real buildings + Main East Gate + Flagpoles seated cleanly on terraced pads!
 */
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
    // Sample exact pad terrain elevation at centroid (pad-leveled in terrain.ts!)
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
      const gate = buildMainEastGate(poi.pt, gy, mats, nightLights);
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
    const pt: Vec2 = [494, 38];
    const gate = buildMainEastGate(pt, terrain.getHeight(pt[0], pt[1]), mats, nightLights);
    group.add(gate);
  }

  return { group, interactables, nightLights, animatedFlags };
}
