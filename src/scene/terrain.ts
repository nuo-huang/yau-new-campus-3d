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
 * Multi-tier terraced elevation engine for Yan'an University New Campus:
 * - Authentic >30m East-to-West & South-to-North "削山填沟" architectural terrace steps:
 *   East Gongxue Rd (2.5m) -> Front Plaza (6.5m) -> Library/Museum (12.0m)
 *   -> Stadium & 4#/5# Teaching (18.5m) -> 1#/2# Teaching & Dining (25.0m) -> Huiyuan Dorms (32.0m)
 *   North Campus: Sunken Xuanyuan Ave road cut (6.5m-10m) bridged by Twin Skybridges at ~13.5m
 *   -> Sports Center & Admin/Zhizhi Garden (13.0m) -> Wenyuan Dorms (21.5m) -> Luxun Art Academy (26.5m)
 * - Exact pad-leveling beneath hero buildings & sports fields so ZERO buildings float or clip.
 * - Uses a single high-res 280x280 cached heightfield shared by both the terrain mesh and getHeight(x,z)
 *   so roads, plazas, and buildings sit 100% flush with terrain triangles!
 */
export function createTerrainSystem(data: CampusData): TerrainSystem {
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

  /**
   * Analytic terraced campus base elevation before local pad leveling
   */
  function computeTerracedCampusHeight(x: number, z: number): number {
    // 1. Primary East-to-West multi-tier staircase (>30m climb from Gongxue North Rd up to Huiyuan Dorms!)
    let h = 2.4; // East Avenue baseline (x > 500)
    // Tier 1: East Gate -> Front Central Plaza / Wenhui / Student Center / Info Tower plinth
    h += (1 - smoothstep(450, 505, x)) * 4.2; // -> 6.6m
    // Tier 2: Front Plaza -> Library & Museum Core Terrace
    h += (1 - smoothstep(340, 385, x)) * 5.4; // -> 12.0m
    // Tier 3: Library -> Stadium / Second Gate / 4# & 5# Teaching / Law & Marxism Colleges
    h += (1 - smoothstep(200, 245, x)) * 6.5; // -> 18.5m
    // Tier 4: Mid Teaching -> 1# & 2# Teaching / Foreign Lang / Petroleum / Dining Halls
    h += (1 - smoothstep(-65, -15, x)) * 6.5; // -> 25.0m
    // Tier 5: Dining -> Southwest Huiyuan Dormitory High Plateau
    h += (1 - smoothstep(-310, -255, x)) * 7.2; // -> 32.2m

    // 2. North Campus (z < -175) architectural vertical zoning:
    const isNorthWeight = 1 - smoothstep(-230, -165, z);
    if (isNorthWeight > 0.001) {
      // North Zone Terrace A: Sports Center (x~436), Admin (x~294), Faculty Apt (x~182) sit on a unified ~13m platform
      let northH = 12.8;
      // Step down slightly toward Gongxue North Rd on far east edge (x > 492)
      northH -= smoothstep(488, 528, x) * 9.5;
      // North Zone Terrace B: Wenyuan Dorms 1#-4# & Wenyuan Dining (z in [-615, -455]) climb to ~21.5m
      northH += (1 - smoothstep(-490, -410, z)) * 8.5;
      // North Zone Terrace C: Luxun Academy of Arts (音乐楼/美术楼/文学院, z < -610) climbs to ~26.5m!
      northH += (1 - smoothstep(-650, -580, z)) * 5.2;

      h = h * (1 - isNorthWeight) + northH * isNorthWeight;
    }

    // 3. Carved sunken corridor for Xuanyuan Ave (轩辕大道, z around -200, x in [80, 530])
    // So the twin pedestrian skybridges (at z=-202, x=346 & 372) span cleanly OVER the road with ~6.2m clearance!
    const roadZDist = Math.abs(z + 200);
    if (roadZDist < 36 && x > 60 && x < 545) {
      const roadCut = (1 - smoothstep(10, 34, roadZDist)) * smoothstep(60, 120, x);
      const roadBedTarget = 6.2 + (1 - smoothstep(140, 490, x)) * 4.2;
      h = h * (1 - roadCut) + roadBedTarget * roadCut;
    }

    // 4. Sunken Zhizhi Garden reflective pond basin north of Admin Building (x~270, z~-354)
    const pondDist = Math.hypot((x - 270) / 38, (z + 354) / 30);
    if (pondDist < 1.2) {
      h -= (1 - smoothstep(0.4, 1.15, pondDist)) * 1.9;
    }

    return h;
  }

  // Build local flat pads for all major campus buildings & sports fields so each sits 100% level on its terrace!
  const pads: FlatPad[] = [];
  for (const b of data.buildings) {
    if (!b.inCampus || b.heroType === 'shed' || b.heroType === 'gazebo') continue;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [px, pz] of b.ring) {
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
    }
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const rx = Math.max(8, (maxX - minX) * 0.5 + 3.5);
    const rz = Math.max(8, (maxZ - minZ) * 0.5 + 3.5);
    // Keep Info Tower, Library, Sports Center, Admin on exact crisp terrace heights
    let targetY = computeTerracedCampusHeight(cx, cz);
    if (b.heroType === 'library') targetY = 12.0;
    else if (b.heroType === 'museum') targetY = 12.0;
    else if (b.heroType === 'wenhui') targetY = 6.8;
    else if (b.heroType === 'student_center') targetY = 7.2;
    else if (b.heroType === 'info_tower') targetY = 8.0;
    else if (b.heroType === 'sports_center') targetY = 12.8;
    else if (b.heroType === 'admin') targetY = 13.0;

    pads.push({ cx, cz, rx, rz, blend: 12, targetY });
  }

  // Level pads for sports pitches & 400m running track!
  for (const sp of data.sports) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [px, pz] of sp.ring) {
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
    }
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const rx = Math.max(12, (maxX - minX) * 0.5 + 6);
    const rz = Math.max(12, (maxZ - minZ) * 0.5 + 6);
    // Main 400m track & soccer field sits cleanly on Tier 3 (18.5m)
    const isMainTrack = Math.hypot(cx - 120, cz + 72) < 95;
    const targetY = isMainTrack ? 18.5 : computeTerracedCampusHeight(cx, cz);
    pads.push({ cx, cz, rx, rz, blend: 15, targetY });
  }

  // Analytic full terrain height (graded campus + pads + real outer Loess DEM)
  function computeRawHeight(x: number, z: number): number {
    let graded = computeTerracedCampusHeight(x, z);

    // Blend toward flat building/sport pads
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

    const blend = smoothstep(0, 320, dOut);
    const realDemRelative = (sampleRealDem(x, z) - 1090) * 0.58;
    const radialDist = Math.hypot(x, z);
    const farRidge =
      smoothstep(1050, 1700, radialDist) *
      (34 + Math.sin(x * 0.0045) * 20 + Math.cos(z * 0.0042) * 20);

    return graded * (1 - blend) + (realDemRelative + farRidge) * blend;
  }

  // Bake onto a high-resolution 280x280 heightfield (12.1m per cell across 3400m)
  const size = 3400;
  const half = size * 0.5;
  const segments = 280;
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

  // Exact triangle-interpolated height query matching PlaneGeometry's exact diagonal triangulation!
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

    // PlaneGeometry splits each quad along (1,0)-(0,1) diagonal
    if (fx + fz <= 1) {
      return h00 + fx * (h10 - h00) + fz * (h01 - h00);
    } else {
      return h11 + (1 - fx) * (h01 - h11) + (1 - fz) * (h10 - h11);
    }
  }

  function isInsideCampus(x: number, z: number): boolean {
    return pointInPoly(x, z, campusBoundary);
  }

  // Rich slope-aware vertex colors (Campus manicured grass vs Loess yellow-earth terraced embankments)
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const cCampusLawn = new THREE.Color('#4f783e');
  const cCampusLush = new THREE.Color('#668c4a');
  const cTerraceSlope = new THREE.Color('#7a9456');
  const cPlateauGrass = new THREE.Color('#5f7d47');
  const cLoessOchre = new THREE.Color('#6c844c');
  const cLoessCliff = new THREE.Color('#b68c58');
  const cValleyFloor = new THREE.Color('#4d6b3b');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const slope = 1 - norm.getY(i);
    const dOut = distFromPlateau(x, z);
    const inCampus = dOut <= 0 && isInsideCampus(x, z);
    const noise = (Math.sin(x * 0.035 + z * 0.027) * 0.5 + 0.5) * 0.35;

    if (inCampus) {
      tmpColor.copy(cCampusLawn).lerp(cCampusLush, noise);
      // Manicured green turf embankments inside campus with subtle loess tint only on steep cuts
      if (slope > 0.03) {
        tmpColor.lerp(cTerraceSlope, clamp((slope - 0.03) * 6, 0, 0.72));
      }
      if (slope > 0.14) {
        tmpColor.lerp(cLoessCliff, clamp((slope - 0.14) * 4, 0, 0.55));
      }
    } else if (dOut < 160) {
      tmpColor.copy(cPlateauGrass).lerp(cCampusLush, 0.35 + noise * 0.3);
      if (slope > 0.07) {
        tmpColor.lerp(cLoessCliff, clamp((slope - 0.07) * 5, 0, 0.65));
      }
    } else {
      // Real Yan'an New District vegetated green Loess hills (绿山丘陵) with warm loess cliff reveals!
      const hBlend = clamp((y + 35) / 115, 0, 1);
      tmpColor.copy(cValleyFloor).lerp(cLoessOchre, hBlend * 0.75 + noise * 0.25);
      if (slope > 0.075) {
        const strata = Math.sin(y * 0.42) * 0.14 + 0.5;
        tmpColor.lerp(cLoessCliff, clamp((slope - 0.075) * 5.2, 0, 0.8) * (0.7 + strata * 0.3));
      }
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'YanAnTerrain';

  return { mesh, getHeight, isInsideCampus };
}
