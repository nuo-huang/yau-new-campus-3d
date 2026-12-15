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
 * Scientifically calibrated multi-tier terraced elevation model for Yan'an University New Campus:
 *
 * MAIN CEREMONIAL AXIS (z = 22.2, East -> West):
 *   x > 480           : Gongxue North Rd & East Main Gate (496, 22.2)        =  2.0 m
 *   x = 480 -> 462    : East Gate Grand Staircase (Photo 2)                  =  2.0 -> 6.5 m
 *   x = 390..462      : Front Central Plaza / Wenhui / Student Center        =  6.5 m
 *   x = 390 -> 374    : Arched Sandstone Retaining Wall + 22 Steps (Photo 1) =  6.5 -> 10.5 m
 *   x = 248..374      : Library Upper Plaza / Flagpole / Library / Museum / History Hall = 10.5 m
 *   x = 248 -> 232    : Rear Terrace Retaining Wall + North/South Stairs     = 10.5 -> 17.5 m
 *   x = 60..232       : 400m Track Stadium / Sports College / Library Back Door / 延大记忆 / Second Gate / 4#-5# Teaching = 17.5 m
 *
 * SOUTHWEST DIAGONAL ACADEMIC & LIVING SPINE (u = -(x-93)*0.82 + (z-110)*0.57):
 *   u = 0..100m       : 4# & 5# Teaching / Second Gate                       = 17.5 m
 *   u = 160m          : Central Sunken Garden (开学典礼)                     = 20.0 m  (SE College Ridge +2.8m higher!)
 *   u = 285m          : 1# & 2# Teaching Buildings                           = 23.0 m  (SE College Ridge +2.5m higher!)
 *   u = 390m          : 解放日报 / 汇苑餐厅 / 西餐厅 / 风味餐厅              = 26.2 m
 *   u = 480..680m     : 汇苑 5#-18# Dorms stepping up row-by-row             = 29.0 -> 35.5 m
 *
 * NORTH CAMPUS (z < -172):
 *   z = -220..-180    : Sunken Xuanyuan Ave (4.2m East -> 6.2m under bridges -> 14.0m West)
 *   z = -410..-228    : Sports Center (11.8m) / Admin & Faculty Apt (13.0m) / Zhizhi Pond (11.4m)
 *   z = -600..-430    : Wenyuan 1#-4# Dorms & Dining                         = 20.5 m
 *   z < -600          : Literature & Luxun Academy of Arts                   = 24.5 m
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
    // 1. East Ceremonial Core (x >= 200, z >= -172)
    let h = 2.0; // Tier 0: Gongxue North Rd & East Main Gate
    h += (1 - smoothstep(462, 480, x)) * 4.5; // -> 6.5m Front Central Plaza (Photo 2)
    h += (1 - smoothstep(374, 390, x)) * 4.0; // -> 10.5m Library / Museum / History Hall (Photo 1)
    h += (1 - smoothstep(232, 248, x)) * 7.0; // -> 17.5m Stadium / 延大记忆 / Second Gate / 4#-5# Teaching (Photo 4 & 6)

    // 2. Southwest Diagonal Academic & Dormitory Spine (climbing SW from Second Gate (93, 110)!)
    // u = distance SW along the true campus spine direction (-0.82, +0.57)
    const uSW = -(x - 93) * 0.82 + (z - 110) * 0.57;
    // vSE = perpendicular distance toward the SE College Ridge (positive = SE toward 建工/石工/外语/历史)
    const vSE = (x - 93) * 0.57 + (z - 110) * 0.82;

    if (uSW > 55 && z > -40) {
      // Stepped climb along the SW spine:
      // 17.5m (4#/5# Teach) -> 20.0m (开学典礼) -> 23.0m (1#/2# Teach) -> 26.2m (Dining) -> 29.0..35.5m (Huiyuan rows!)
      let swClimb = 0;
      swClimb += smoothstep(75, 135, uSW) * 2.5;  // -> 20.0m Central Sunken Garden (Photo 7)
      swClimb += smoothstep(195, 255, uSW) * 3.0; // -> 23.0m 1# & 2# Teaching Buildings
      swClimb += smoothstep(320, 375, uSW) * 3.2; // -> 26.2m Dining Halls & 解放日报
      swClimb += smoothstep(415, 475, uSW) * 3.0; // -> 29.2m Huiyuan East Front Row
      swClimb += smoothstep(480, 660, uSW) * 6.3; // -> 35.5m Huiyuan West Upper Rows (stepped hillside!)

      // Photo 7: SE College Ridge (建工/石工/外语/乡发/历史/经管/马院/政法) sits +2.6m above sunken central garden!
      const collegeRidgeLift =
        smoothstep(35, 95, vSE) * (1 - smoothstep(360, 440, uSW)) * 2.6;

      // Keep the Main 400m Track Stadium (z < 20) flat at 17.5m
      const swMask = smoothstep(-25, 45, z);
      h += (swClimb + collegeRidgeLift) * swMask;
    }

    // 3. North Campus (z < -172)
    const isNorthWeight = 1 - smoothstep(-226, -172, z);
    if (isNorthWeight > 0.001) {
      let northH = 11.8 + (1 - smoothstep(335, 385, x)) * 1.2; // Sports Center 11.8m, Admin/Faculty 13.0m
      northH -= smoothstep(478, 514, x) * 9.6; // Step down to Gongxue North Rd (2.2m)
      northH += (1 - smoothstep(-475, -410, z)) * 7.8; // -> ~20.5m Wenyuan Dorms & Dining
      northH += (1 - smoothstep(-645, -585, z)) * 4.2; // -> ~24.8m Literature & Luxun Art Academy
      h = h * (1 - isNorthWeight) + northH * isNorthWeight;
    }

    // 4. Sunken Xuanyuan Avenue road corridor (z around -202, x in [65, 545])
    const roadZDist = Math.abs(z + 202);
    if (roadZDist < 32 && x > 65 && x < 545) {
      const roadCut = (1 - smoothstep(10, 30, roadZDist)) * smoothstep(65, 115, x);
      const roadBedTarget = 4.5 + (1 - smoothstep(120, 500, x)) * 9.0; // ~6.2m under skybridges (x=358), 13.5m far West
      h = h * (1 - roadCut) + roadBedTarget * roadCut;
    }

    // 5. Sunken Zhizhi Garden Pond basin north of Admin Building (x~270, z~-354)
    const pondDist = Math.hypot((x - 270) / 36, (z + 354) / 28);
    if (pondDist < 1.2) {
      h -= (1 - smoothstep(0.4, 1.15, pondDist)) * 1.6;
    }

    return h;
  }

  // Exact flat pads for hero buildings, plazas & sports fields
  const pads: FlatPad[] = [
    // East Main Gate street apron (centered on true ceremonial axis z=22.2!)
    { cx: 498, cz: 22, rx: 16, rz: 44, blend: 7, targetY: 2.0 },
    // Front Central Plaza (Photo 1 & 2) — flat 6.5m
    { cx: 426, cz: 22, rx: 34, rz: 48, blend: 8, targetY: 6.5 },
    // Library Upper Plaza + Flagpole (Photo 1 & 3) — flat 10.5m
    { cx: 350, cz: 22, rx: 24, rz: 90, blend: 7, targetY: 10.5 },
    // Main 400m Track Stadium + Both Grandstands (Sports College & East Bleachers) — unified flat 17.5m pad!
    { cx: 156, cz: -72, rx: 78, rz: 96, blend: 16, targetY: 17.5 },
    // 延大记忆 + Second Gate (1941) level terrace — flat 17.5m
    { cx: 150, cz: 72, rx: 68, rz: 48, blend: 14, targetY: 17.5 }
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
    else if (b.heroType === 'sports_center') targetY = 11.8;
    else if (b.heroType === 'admin') targetY = 13.0;
    else if (b.heroType === 'grandstand') targetY = 17.5;

    pads.push({ cx, cz, rx, rz, blend: 10, targetY });
  }

  for (const sp of data.sports) {
    if (sp.kind === 'track' || sp.kind === 'bleachers') continue; // main track already covered by unified 17.5m stadium pad!
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [px, pz] of sp.ring) {
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
    }
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const rx = Math.max(10, (maxX - minX) * 0.5 + 4);
    const rz = Math.max(10, (maxZ - minZ) * 0.5 + 4);
    const isMainPitch = Math.hypot(cx - 160, cz + 72) < 95;
    pads.push({ cx, cz, rx, rz, blend: 12, targetY: isMainPitch ? 17.5 : computeTerracedCampusHeight(cx, cz) });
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
      if (slope > 0.04) tmpColor.lerp(cTerraceSlope, clamp((slope - 0.04) * 5, 0, 0.7));
      if (slope > 0.16) tmpColor.lerp(cLoessCliff, clamp((slope - 0.16) * 4, 0, 0.55));
    } else if (dOut < 160) {
      tmpColor.copy(cPlateauGrass).lerp(cCampusLush, 0.35 + noise * 0.3);
      if (slope > 0.08) tmpColor.lerp(cLoessCliff, clamp((slope - 0.08) * 5, 0, 0.65));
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
