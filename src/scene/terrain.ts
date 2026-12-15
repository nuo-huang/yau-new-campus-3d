import * as THREE from 'three';
import type { CampusData, Vec2 } from '../types/campus';

export interface TerrainSystem {
  mesh: THREE.Mesh;
  getHeight: (x: number, z: number) => number;
  isInsideCampus: (x: number, z: number) => boolean;
}

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function pointInPoly(x: number, z: number, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = (yi > z) !== (yj > z) && x < ((xj - xi) * (z - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

interface FlatPad {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  blend: number;
  targetY: number;
}

/**
 * Photo-calibrated crisp multi-tier terraced terrain for Yan'an University New Campus:
 *   Tier 0 (x > 480):         Gongxue North Rd & East Main Gate street apron    ->  2.0 m
 *   Stairs (x: 480 -> 460):   Grand East Gate Staircase (Photo 2)               ->  2.0 -> 6.5 m
 *   Tier 1 (x: 390..460):     Front Central Plaza / Wenhui / Student Center     ->  6.5 m
 *   Arched Wall + Stairs (x: 390 -> 374): Grand Library Terrace Wall (Photo 1)  ->  6.5 -> 10.5 m
 *   Tier 2 (x: 248..374):     Library Upper Plaza / Flagpole / Library / Museum / History Hall -> 10.5 m
 *   Rear Wall (x: 248 -> 230): Terrace drop behind Library & Museum (Photo 6)   -> 10.5 -> 17.5 m
 *   Tier 3 (x: -10..230):     400m Track Stadium / Second Gate / 4# & 5# Teach  -> 17.5 m
 *   Tier 4 (x: -260..-10):    Central Sunken Garden -> 1# & 2# Teach -> Dining  -> 20.5 -> 25.5 m (SE College Ridge +2.8 m higher!)
 *   Tier 5 (x < -260):        Huiyuan 5#-18# Dormitory High Plateau             -> 31.0 m
 *   North Campus (z < -172):  Sunken Xuanyuan Ave (5.8-10.5m) -> Skybridge at 11.6m -> Sports (11.6m) / Admin (12.8m) -> Wenyuan (20.5m) -> Luxun (25.5m)
 */
export function createTerrainSystem(
  data: CampusData,
  detailMap?: THREE.Texture
): TerrainSystem {
  const { elevGrid, campusBoundary } = data;

  function sampleRealDem(x: number, z: number): number {
    const u = clamp((x - elevGrid.minX) / (elevGrid.maxX - elevGrid.minX), 0, 1);
    const v = clamp((elevGrid.maxZ - z) / (elevGrid.maxZ - elevGrid.minZ), 0, 1);
    const fx = u * (elevGrid.cols - 1);
    const fz = v * (elevGrid.rows - 1);
    const c0 = Math.floor(fx), c1 = Math.min(elevGrid.cols - 1, c0 + 1);
    const r0 = Math.floor(fz), r1 = Math.min(elevGrid.rows - 1, r0 + 1);
    const tx = fx - c0, tz = fz - r0;
    const v00 = elevGrid.values[r0 * elevGrid.cols + c0];
    const v10 = elevGrid.values[r0 * elevGrid.cols + c1];
    const v01 = elevGrid.values[r1 * elevGrid.cols + c0];
    const v11 = elevGrid.values[r1 * elevGrid.cols + c1];
    return (v00 * (1 - tx) + v10 * tx) * (1 - tz) + (v01 * (1 - tx) + v11 * tx) * tz;
  }

  function distFromPlateau(x: number, z: number): number {
    const dx = Math.max(0, -580 - x, x - 565);
    const dz = Math.max(0, -785 - z, z - 745);
    return Math.hypot(dx, dz);
  }

  function computeTerracedCampusHeight(x: number, z: number): number {
    // 1. Crisp stepped East-to-West architectural terraces (South/Main Campus)
    let h = 2.0; // Tier 0: Gongxue North Rd & East Main Gate
    h += (1 - smoothstep(462, 480, x)) * 4.5; // -> 6.5m Front Central Plaza (Photo 2 stairs!)
    h += (1 - smoothstep(374, 390, x)) * 4.0; // -> 10.5m Library Upper Plaza (Photo 1 arched retaining wall + 22 steps!)
    h += (1 - smoothstep(232, 248, x)) * 7.0; // -> 17.5m Stadium / Second Gate / 4#-5# Teaching (Photo 6!)
    h += (1 - smoothstep(-45, -15, x)) * 5.5; // -> 23.0m 1#-2# Teaching & Colleges
    h += (1 - smoothstep(-290, -255, x)) * 7.5; // -> 30.5m Huiyuan Dormitory High Plateau

    // Photo 7: Central sunken garden spine slightly lower than SE College Ridge (建工/石工/外语/历史)
    if (x > -240 && x < 160 && z > 120 && z < 440) {
      const seRidge = smoothstep(245, 315, z + x * 0.55);
      h += seRidge * 2.6;
    }

    // 2. North Campus (z < -172)
    const isNorthWeight = 1 - smoothstep(-226, -172, z);
    if (isNorthWeight > 0.001) {
      // North Terrace A: Sports Center (11.6m) & Admin/Faculty (12.8m)
      let northH = 11.6 + (1 - smoothstep(330, 385, x)) * 1.2;
      // Step down to Gongxue North Rd on far east (x > 484)
      northH -= smoothstep(478, 514, x) * 9.4;
      // North Terrace B: Wenyuan Dorms 1#-4# & Wenyuan Dining (z < -420)
      northH += (1 - smoothstep(-475, -410, z)) * 8.2;
      // North Terrace C: Luxun Academy of Arts (z < -595)
      northH += (1 - smoothstep(-645, -585, z)) * 5.2;

      h = h * (1 - isNorthWeight) + northH * isNorthWeight;
    }

    // 3. Carved sunken corridor for Xuanyuan Ave (轩辕大道, z around -202, x in [70, 540])
    const roadZDist = Math.abs(z + 202);
    if (roadZDist < 32 && x > 65 && x < 545) {
      const roadCut = (1 - smoothstep(10, 30, roadZDist)) * smoothstep(65, 115, x);
      const roadBedTarget = 5.6 + (1 - smoothstep(140, 480, x)) * 4.8;
      h = h * (1 - roadCut) + roadBedTarget * roadCut;
    }

    // 4. Sunken Zhizhi Garden reflective pond basin north of Admin Building (x~270, z~-354)
    const pondDist = Math.hypot((x - 270) / 36, (z + 354) / 28);
    if (pondDist < 1.2) {
      h -= (1 - smoothstep(0.4, 1.15, pondDist)) * 1.8;
    }

    return h;
  }

  // Exact flat pads for hero buildings & plazas so zero buildings tilt or clip
  const pads: FlatPad[] = [
    // Front Central Plaza (Photo 1 & 2) — flat 6.5m
    { cx: 426, cz: 22, rx: 32, rz: 46, blend: 8, targetY: 6.5 },
    // Library Upper Plaza + Flagpole (Photo 1 & 3) — flat 10.5m
    { cx: 350, cz: 22, rx: 22, rz: 85, blend: 7, targetY: 10.5 },
    // East Main Gate street apron — flat 2.0m
    { cx: 498, cz: 36, rx: 16, rz: 42, blend: 7, targetY: 2.0 }
  ];

  for (const b of data.buildings) {
    if (!b.inCampus || b.heroType === 'shed' || b.heroType === 'gazebo') continue;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [px, pz] of b.ring) {
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
    }
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const rx = Math.max(8, (maxX - minX) * 0.5 + 3.0);
    const rz = Math.max(8, (maxZ - minZ) * 0.5 + 3.0);
    let targetY = computeTerracedCampusHeight(cx, cz);
    if (b.heroType === 'library' || b.heroType === 'museum') targetY = 10.5;
    else if (b.heroType === 'wenhui' || b.heroType === 'student_center') targetY = 6.5;
    else if (b.heroType === 'info_tower') targetY = 8.0;
    else if (b.heroType === 'sports_center') targetY = 11.6;
    else if (b.heroType === 'admin') targetY = 12.8;

    pads.push({ cx, cz, rx, rz, blend: 10, targetY });
  }

  for (const sp of data.sports) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [px, pz] of sp.ring) {
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
    }
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const rx = Math.max(12, (maxX - minX) * 0.5 + 5);
    const rz = Math.max(12, (maxZ - minZ) * 0.5 + 5);
    const isMainTrack = Math.hypot(cx - 120, cz + 72) < 95;
    const targetY = isMainTrack ? 17.5 : computeTerracedCampusHeight(cx, cz);
    pads.push({ cx, cz, rx, rz, blend: 12, targetY });
  }

  function computeRawHeight(x: number, z: number): number {
    let graded = computeTerracedCampusHeight(x, z);

    let padW = 0;
    let padSum = 0;
    for (const p of pads) {
      const dx = Math.max(0, Math.abs(x - p.cx) - p.rx);
      const dz = Math.max(0, Math.abs(z - p.cz) - p.rz);
      const d = Math.hypot(dx, dz);
      if (d < p.blend) {
        const w = 1 - smoothstep(0, p.blend, d);
        padW += w;
        padSum += w * p.targetY;
      }
    }
    if (padW > 0) {
      const t = clamp(padW, 0, 1);
      graded = graded * (1 - t) + (padSum / padW) * t;
    }

    const dOut = distFromPlateau(x, z);
    if (dOut <= 0) return graded;

    const blend = smoothstep(0, 300, dOut);
    const realDemRelative = (sampleRealDem(x, z) - 1090) * 0.58;
    const radialDist = Math.hypot(x, z);
    const farRidge =
      smoothstep(1050, 1700, radialDist) *
      (34 + Math.sin(x * 0.0045) * 20 + Math.cos(z * 0.0042) * 20);

    return graded * (1 - blend) + (realDemRelative + farRidge) * blend;
  }

  // High-resolution 320x320 heightfield (10.6m cell)
  const size = 3400;
  const half = size * 0.5;
  const segments = 320;
  const gridN = segments + 1;
  const heightField = new Float32Array(gridN * gridN);

  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = computeRawHeight(x, z);
    pos.setY(i, y);
    heightField[i] = y;
  }
  geo.computeVertexNormals();

  function getHeight(x: number, z: number): number {
    const gx = clamp(((x + half) / size) * segments, 0, segments - 0.0001);
    const gz = clamp(((z + half) / size) * segments, 0, segments - 0.0001);
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;

    const h00 = heightField[iz * gridN + ix];
    const h10 = heightField[iz * gridN + ix + 1];
    const h01 = heightField[(iz + 1) * gridN + ix];
    const h11 = heightField[(iz + 1) * gridN + ix + 1];

    if (fx + fz <= 1) {
      return h00 + fx * (h10 - h00) + fz * (h01 - h00);
    } else {
      return h11 + (1 - fx) * (h01 - h11) + (1 - fz) * (h10 - h11);
    }
  }

  function isInsideCampus(x: number, z: number): boolean {
    return pointInPoly(x, z, campusBoundary);
  }

  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  // Natural muted grass & vegetated Yan'an hill colors (never neon cartoon green!)
  const cCampusLawn = new THREE.Color('#4a6e38');
  const cCampusLush = new THREE.Color('#5f7d42');
  const cTerraceSlope = new THREE.Color('#6b7f48');
  const cPlateauGrass = new THREE.Color('#56713f');
  const cLoessHill = new THREE.Color('#5c7342');
  const cLoessCliff = new THREE.Color('#b08956');
  const cValleyFloor = new THREE.Color('#445e34');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const slope = 1 - norm.getY(i);
    const dOut = distFromPlateau(x, z);
    const inCampus = dOut <= 0 && isInsideCampus(x, z);
    const noise = (Math.sin(x * 0.035 + z * 0.027) * 0.5 + 0.5) * 0.4;

    if (inCampus) {
      tmpColor.copy(cCampusLawn).lerp(cCampusLush, noise);
      if (slope > 0.04) {
        tmpColor.lerp(cTerraceSlope, clamp((slope - 0.04) * 5, 0, 0.7));
      }
      if (slope > 0.16) {
        tmpColor.lerp(cLoessCliff, clamp((slope - 0.16) * 4, 0, 0.55));
      }
    } else if (dOut < 160) {
      tmpColor.copy(cPlateauGrass).lerp(cCampusLush, 0.35 + noise * 0.3);
      if (slope > 0.08) {
        tmpColor.lerp(cLoessCliff, clamp((slope - 0.08) * 5, 0, 0.65));
      }
    } else {
      const hBlend = clamp((y + 35) / 115, 0, 1);
      tmpColor.copy(cValleyFloor).lerp(cLoessHill, hBlend * 0.78 + noise * 0.22);
      if (slope > 0.08) {
        const strata = Math.sin(y * 0.42) * 0.14 + 0.5;
        tmpColor.lerp(cLoessCliff, clamp((slope - 0.08) * 5, 0, 0.78) * (0.7 + strata * 0.3));
      }
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: detailMap || null,
    roughness: 0.95,
    metalness: 0.0
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'YanAnTerrain';

  return { mesh, getHeight, isInsideCampus };
}
