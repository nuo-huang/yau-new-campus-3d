import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BridgeData, CampusData, Vec2 } from '../types/campus';
import type { MaterialPalette } from './textures';
import type { TerrainSystem } from './terrain';
import { createTrueArchedWallGeometry } from './architecturalBuilders';

export interface EnvironmentBuildResult {
  group: THREE.Group;
  waterMeshes: THREE.Mesh[];
  lampBulbMat: THREE.MeshStandardMaterial;
  lampGlowMat: THREE.MeshBasicMaterial;
  shuttles: { mesh: THREE.Group; path: Vec2[]; progress: number; speed: number }[];
  update: (elapsed: number, dt: number, nightFactor: number) => void;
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

function seededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Upward-facing (+Y normal) terrain-draped 3D road ribbon with 4m subdivision
 */
function buildRoadRibbonGeometry(
  pts: Vec2[],
  width: number,
  terrain: TerrainSystem,
  yOffset: number,
  elevated = false
): THREE.BufferGeometry | null {
  if (pts.length < 2) return null;

  const dense: Vec2[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(d / 2.4));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      dense.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const halfW = width * 0.5;
  let accLen = 0;

  // 3-vertex cross-section (Left, Center, Right), each strictly at terrain.getHeight + yOffset:
  // Guarantees exact vertical tier separation at EVERY crossing with zero sawtooth poke-through!
  for (let i = 0; i < dense.length; i++) {
    const p = dense[i];
    const prev = dense[Math.max(0, i - 1)];
    const next = dense[Math.min(dense.length - 1, i + 1)];
    if (i > 0) accLen += Math.hypot(p[0] - prev[0], p[1] - prev[1]);

    let dx = next[0] - prev[0];
    let dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;

    const nx = -dz;
    const nz = dx;

    const lx = p[0] + nx * halfW;
    const lz = p[1] + nz * halfW;
    const rx = p[0] - nx * halfW;
    const rz = p[1] - nz * halfW;

    const cy = elevated ? 11.7 : terrain.getHeight(p[0], p[1]) + yOffset;
    const ly = elevated ? 11.7 : terrain.getHeight(lx, lz) + yOffset;
    const ry = elevated ? 11.7 : terrain.getHeight(rx, rz) + yOffset;

    positions.push(lx, ly, lz, p[0], cy, p[1], rx, ry, rz);
    uvs.push(0, accLen * 0.06, 0.5, accLen * 0.06, 1, accLen * 0.06);

    if (i > 0) {
      const base = (i - 1) * 3;
      // Left half strip (L -> C) and Right half strip (C -> R), strictly upward +Y winding!
      indices.push(
        base, base + 3, base + 1,
        base + 1, base + 3, base + 4,
        base + 1, base + 4, base + 2,
        base + 2, base + 4, base + 5
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smooth terrain-conforming curb-less asphalt junction disk covering road intersections & Y-merges
 * so painted curbs and lane lines stop cleanly at junctions with zero Z-fighting!
 */
function buildJunctionApronMesh(
  cx: number,
  cz: number,
  radius: number,
  yOffset: number,
  terrain: TerrainSystem,
  mat: THREE.Material
): THREE.Mesh {
  const segs = 20;
  const positions: number[] = [cx, terrain.getHeight(cx, cz) + yOffset, cz];
  const uvs: number[] = [0.5, 0.5];
  const indices: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const px = cx + Math.cos(a) * radius;
    const pz = cz + Math.sin(a) * radius;
    positions.push(px, terrain.getHeight(px, pz) + yOffset, pz);
    uvs.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
    if (i > 0) {
      // Upward +Y winding: (center=0, prev=i, curr=i+1) with CCW in XZ -> check cross((prev-c),(curr-c))
      indices.push(0, i + 1, i);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Crisp 3D stepped granite staircase connecting two exact heights (yStart -> yEnd)
 */
function buildGrandStairFlight(
  xStart: number,
  zStart: number,
  yStart: number,
  xEnd: number,
  zEnd: number,
  yEnd: number,
  width: number,
  stepCount: number,
  mats: MaterialPalette
): THREE.Group {
  const g = new THREE.Group();
  const dx = xEnd - xStart;
  const dz = zEnd - zStart;
  const len = Math.hypot(dx, dz);
  const angle = Math.atan2(-dz, dx);
  const treadLen = len / stepCount;
  const dy = yEnd - yStart;
  const minY = Math.min(yStart, yEnd);

  for (let s = 0; s < stepCount; s++) {
    const t = (s + 0.5) / stepCount;
    const sx = xStart + dx * t;
    const sz = zStart + dz * t;
    const topY = yStart + dy * ((s + 1) / stepCount);
    const boxH = Math.max(0.35, topY - minY + 0.5);
    const tread = new THREE.Mesh(
      new THREE.BoxGeometry(treadLen + 0.08, boxH, width),
      s % 2 === 0 ? mats.plazaStone : mats.thadPlainStone
    );
    tread.position.set(sx, minY - 0.5 + boxH * 0.5, sz);
    tread.rotation.y = angle;
    tread.receiveShadow = true;
    tread.castShadow = true;
    g.add(tread);
  }

  // Crisp stone cheek walls flanking left & right edges of staircase (accurate slope direction!)
  const nx = -dz / len, nz = dx / len;
  const mx = (xStart + xEnd) * 0.5, mz = (zStart + zEnd) * 0.5;
  const my = (yStart + yEnd) * 0.5;
  // In local box space after rotation.y = angle, +X points from Start to End, so +Z rotation raises +X!
  const slopeAngle = Math.atan2(dy, len);
  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(
      new THREE.BoxGeometry(Math.hypot(len, dy) + 0.6, 0.9, 0.45),
      mats.sandstone
    );
    cheek.position.set(mx + nx * (width * 0.5 + 0.24) * side, my + 0.35, mz + nz * (width * 0.5 + 0.24) * side);
    cheek.rotation.order = 'YXZ';
    cheek.rotation.y = angle;
    cheek.rotation.z = slopeAngle;
    cheek.castShadow = true;
    g.add(cheek);
  }
  return g;
}

function makeMeterUVBox(w: number, h: number, d: number): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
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
  return geo;
}

/**
 * Real OSM highway=steps converted into crisp 3D stepped granite stairs
 */
function buildSteppedStaircase(
  pts: Vec2[],
  width: number,
  terrain: TerrainSystem,
  mats: MaterialPalette
): THREE.Group {
  const g = new THREE.Group();
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.35) continue;
    const yA = terrain.getHeight(a[0], a[1]);
    const yB = terrain.getHeight(b[0], b[1]);
    const steps = Math.max(3, Math.min(24, Math.ceil(Math.max(len / 0.85, Math.abs(yB - yA) / 0.24))));
    g.add(buildGrandStairFlight(a[0], a[1], yA, b[0], b[1], yB, width, steps, mats));
  }
  return g;
}

/**
 * Photo 6 EXACT Sleek Pale-Stone / White Flat-Deck Overpass Skybridge crossing 轩辕大道!
 * Clean low glass+aluminum guardrails, chamfered concrete piers, flush at-grade north/south terrace landings
 * (NO clunky overhead pergola scaffolding!)
 */
function buildHeroOverpassBridge(
  br: BridgeData,
  terrain: TerrainSystem,
  mats: MaterialPalette
): THREE.Group {
  const g = new THREE.Group();
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of br.ring) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const w = Math.max(9, maxX - minX);
  // EXACT OSM bridge span (z: -220.8 .. -184.8 -> ~36m) so the deck spans ONLY over sunken Xuanyuan Ave
  // and connects FLUSH AT-GRADE into South road w1444759745 (z=-175) & North road w1462108205 (z=-230)!
  const isXuanyuanBridge = Math.abs(cz + 202) < 30;
  const d = isXuanyuanBridge ? Math.max(30, maxZ - minZ) : Math.max(20, maxZ - minZ + 4);

  const roadGroundY = terrain.getHeight(cx, cz);
  const southRoadY = terrain.getHeight(cx, -175) + 0.36;
  const northRoadY = terrain.getHeight(cx, -230) + 0.36;
  const deckY = isXuanyuanBridge ? Math.max(11.3, (southRoadY + northRoadY) * 0.5 + 0.1) : roadGroundY + 5.4;
  const clearance = Math.max(4.6, deckY - roadGroundY);

  // Sleek pale-stone / white horizontal concrete box-girder bridge deck (Photo 6!)
  const deck = new THREE.Mesh(makeMeterUVBox(w, 0.85, d), mats.plazaStone);
  deck.position.set(cx, deckY - 0.38, cz);
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  // Smooth chamfered fascia side beams + crisp low translucent glass & dark-aluminum railings
  for (const side of [-1, 1]) {
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.05, d + 0.2), mats.thadPlainStone);
    fascia.position.set(cx + side * (w * 0.5 - 0.15), deckY - 0.32, cz);
    fascia.castShadow = true;
    g.add(fascia);

    const glassRail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.12, d - 0.4), mats.glassSkylight);
    glassRail.position.set(cx + side * (w * 0.5 - 0.22), deckY + 0.72, cz);
    g.add(glassRail);

    const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, d), mats.darkSteel);
    handrail.position.set(cx + side * (w * 0.5 - 0.22), deckY + 1.32, cz);
    g.add(handrail);
  }

  // Clean sculpted concrete piers seated on Xuanyuan Ave embankment shoulders (zero road blockage!)
  for (const end of [-1, 1]) {
    const pz = cz + end * (d * 0.44);
    const pier = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, clearance + 3.0, 2.2), mats.thadPlainStone);
    pier.position.set(cx, deckY - 0.8 - (clearance + 3.0) * 0.5, pz);
    pier.castShadow = true;
    pier.receiveShadow = true;
    g.add(pier);
  }

  // Flush at-grade stone bridgehead approaches connecting bridge ends (z=-185 & z=-221) DIRECTLY onto South road (z=-175) & North road (z=-230)!
  if (isXuanyuanBridge) {
    // South approach: maxZ (~-185) -> -175 (flush with w1444759745!)
    const sStart = maxZ, sEnd = -175.2;
    const sLen = Math.max(2, sEnd - sStart);
    const sY0 = deckY, sY1 = southRoadY;
    const sRamp = new THREE.Mesh(makeMeterUVBox(w - 0.3, 0.55, Math.hypot(sLen, sY0 - sY1) + 0.4), mats.plazaStone);
    sRamp.position.set(cx, (sY0 + sY1) * 0.5 - 0.26, (sStart + sEnd) * 0.5);
    sRamp.rotation.x = Math.atan2(sY0 - sY1, sLen);
    sRamp.receiveShadow = true;
    sRamp.castShadow = true;
    g.add(sRamp);

    // North approach: minZ (~-221) -> -229.8 (flush with w1462108205!)
    const nStart = minZ, nEnd = -229.8;
    const nLen = Math.max(2, nStart - nEnd);
    const nY0 = deckY, nY1 = northRoadY;
    const nRamp = new THREE.Mesh(makeMeterUVBox(w - 0.3, 0.55, Math.hypot(nLen, nY0 - nY1) + 0.4), mats.plazaStone);
    nRamp.position.set(cx, (nY0 + nY1) * 0.5 - 0.26, (nStart + nEnd) * 0.5);
    nRamp.rotation.x = -Math.atan2(nY0 - nY1, nLen);
    nRamp.receiveShadow = true;
    nRamp.castShadow = true;
    g.add(nRamp);
  }

  return g;
}

function buildGroundSlab(
  ring: Vec2[],
  holes: Vec2[][],
  terrain: TerrainSystem,
  yOffset: number,
  thickness: number,
  mat: THREE.Material,
  useLocalTerrainConform = false,
  sideMat?: THREE.Material,
  worldMeterUV = false
): THREE.Mesh | null {
  if (!ring || ring.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(ring[0][0], -ring[0][1]);
  for (let i = 1; i < ring.length; i++) shape.lineTo(ring[i][0], -ring[i][1]);
  shape.closePath();

  for (const h of holes) {
    if (!h || h.length < 3) continue;
    const path = new THREE.Path();
    path.moveTo(h[0][0], -h[0][1]);
    for (let i = 1; i < h.length; i++) path.lineTo(h[i][0], -h[i][1]);
    path.closePath();
    shape.holes.push(path);
  }

  let avgY = 0;
  let maxY = -Infinity;
  let cx = 0, cz = 0;
  for (const [x, z] of ring) {
    const hy = terrain.getHeight(x, z);
    avgY += hy;
    if (hy > maxY) maxY = hy;
    cx += x; cz += z;
  }
  avgY /= ring.length;
  const centerY = terrain.getHeight(cx / ring.length, cz / ring.length);
  if (centerY > maxY) maxY = centerY;
  // For flat granite plazas (worldMeterUV=true), anchor top to maxY (clamped within avgY+0.6) so grass NEVER pokes through!
  const slabTopBaseY = worldMeterUV ? Math.min(maxY, avgY + 0.65) : avgY;

  let geo: THREE.BufferGeometry;
  if (useLocalTerrainConform) {
    geo = new THREE.ShapeGeometry(shape, 4);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      pos.setY(i, terrain.getHeight(vx, vz) + yOffset);
      // True world-meter UVs for crisp stone tile joints!
      uv.setXY(i, vx, vz);
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    return mesh;
  } else {
    geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, slabTopBaseY + yOffset - thickness, 0);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    if (worldMeterUV) {
      for (let i = 0; i < pos.count; i++) {
        uv.setXY(i, pos.getX(i), pos.getZ(i));
      }
    } else {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      const spanX = Math.max(1, maxX - minX);
      const spanZ = Math.max(1, maxZ - minZ);
      for (let i = 0; i < pos.count; i++) {
        uv.setXY(i, (pos.getX(i) - minX) / spanX, (pos.getZ(i) - minZ) / spanZ);
      }
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, sideMat ? [mat, sideMat] : mat);
    mesh.receiveShadow = true;
    return mesh;
  }
}

/**
 * Slender, airy architectural campus tree crowns (Photos 1, 4, 5, 7 — NOT giant cartoon balls!)
 */
function createBroadTreeCrownGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const clusters: [number, number, number, number][] = [
    [0, 5.8, 0, 1.85],
    [1.05, 5.1, 0.6, 1.35],
    [-1.0, 5.2, 0.65, 1.4],
    [0.35, 5.2, -1.05, 1.3],
    [-0.75, 6.2, -0.55, 1.2]
  ];
  for (const [cx, cy, cz, r] of clusters) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.scale(1.0, 0.88, 1.0);
    g.translate(cx, cy, cz);
    parts.push(g);
  }
  return mergeGeometries(parts, false)!;
}

function createLayeredPineCrownGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tiers: [number, number, number][] = [
    [1.9, 2.8, 3.6],
    [1.5, 2.6, 5.2],
    [1.0, 2.3, 6.6]
  ];
  for (const [r, h, y] of tiers) {
    const g = new THREE.ConeGeometry(r, h, 8);
    g.translate(0, y, 0);
    parts.push(g);
  }
  return mergeGeometries(parts, false)!;
}

/**
 * Photo 5 EXACT 1941年校门复原 (二校门牌坊):
 * 4 weathered grey-brick piers on pale-stone plinths + dark reddish-brown timber crossbeams & wooden inner posts
 * + diagonal timber lattice side grilles + pale stone tablet inscribed right-to-left 「學 大 安 延」!
 */
function buildSecondGate1941(pt: Vec2, gy: number, mats: MaterialPalette): THREE.Group {
  const pg = new THREE.Group();
  pg.position.set(pt[0], gy, pt[1]);
  // Align 4 piers (+X axis) PARALLEL to road w1444759745 & arched bridge r19871571 (dx=+26, dz=+36 -> atan2(-36,26)=-0.945 rad),
  // so the gate spans ACROSS the walkway between 4# & 5# Teaching Buildings facing NE/SW (Photo 5 exact!)
  pg.rotation.y = Math.atan2(-36, 26);

  const pad = new THREE.Mesh(makeMeterUVBox(19.5, 0.35, 6.5), mats.plazaStone);
  pad.position.y = 0.15;
  pad.receiveShadow = true;
  pg.add(pad);

  // 4 Sturdy Grey-Brick Masonry Piers (inner taller 8.2m, outer 5.8m) on pale stone plinths with stone caps!
  const pierSpecs: [number, number][] = [
    [-7.8, 5.8],
    [-3.1, 8.2],
    [3.1, 8.2],
    [7.8, 5.8]
  ];
  for (const [px, ph] of pierSpecs) {
    // Pale stone plinth base
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.42, 1.35, 1.42), mats.thadPlainStone);
    base.position.set(px, 0.72, 0);
    base.castShadow = true;
    pg.add(base);

    // Grey-brick masonry shaft
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(1.22, ph - 1.5, 1.22), mats.greyBrick);
    shaft.position.set(px, 1.35 + (ph - 1.5) * 0.5, 0);
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    pg.add(shaft);

    // Projecting pale stone capital crown
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.45, 1.56), mats.thadPlainStone);
    cap.position.set(px, ph + 0.1, 0);
    cap.castShadow = true;
    pg.add(cap);
  }

  // Central bay: Dark reddish-brown timber crossbeam + two slender dark-wood inner posts!
  const midTimber = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.05, 0.75), mats.darkTimber);
  midTimber.position.set(0, 5.4, 0);
  midTimber.castShadow = true;
  pg.add(midTimber);

  for (const wx of [-2.25, 2.25]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 5.2, 8), mats.darkTimber);
    post.position.set(wx, 2.7, 0);
    post.castShadow = true;
    pg.add(post);
  }

  // Iconic Pale Stone Lintel Tablet inscribed right-to-left 「學 大 安 延」 (EXACTLY Photo 5!)
  const tablet = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.55, 0.65), mats.thadPlainStone);
  tablet.position.set(0, 6.72, 0);
  tablet.castShadow = true;
  pg.add(tablet);

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 140;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c8c3b8';
  ctx.fillRect(0, 0, 512, 140);
  ctx.fillStyle = '#2d2b28';
  ctx.font = 'bold 58px "KaiTi", "STKaiti", "FangSong", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('學  大  安  延', 256, 74);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const signMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78 });
  const signF = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.35), signMat);
  signF.position.set(0, 6.72, 0.34);
  pg.add(signF);
  const signB = signF.clone();
  signB.position.z = -0.34;
  signB.rotation.y = Math.PI;
  pg.add(signB);

  // Flanking side bays: dark timber beam + wooden posts + diagonal lattice crossbars + stone coping cap!
  for (const dir of [-1, 1]) {
    const bx = dir * 5.45;
    const sideCap = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.42, 0.85), mats.thadPlainStone);
    sideCap.position.set(bx, 5.0, 0);
    pg.add(sideCap);

    const sideTimber = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.42, 0.55), mats.darkTimber);
    sideTimber.position.set(bx, 3.85, 0);
    pg.add(sideTimber);

    for (const ox of [-1.45, 1.45]) {
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 3.8, 8), mats.darkTimber);
      sp.position.set(bx + ox, 2.0, 0);
      pg.add(sp);
    }

    // Diagonal lattice grille bars inside side frieze (Photo 5!)
    for (let k = -3; k <= 3; k++) {
      const slat1 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.95, 0.14), mats.darkTimber);
      slat1.position.set(bx + k * 0.48, 4.42, 0);
      slat1.rotation.z = 0.65;
      pg.add(slat1);
      const slat2 = slat1.clone();
      slat2.rotation.z = -0.65;
      pg.add(slat2);
    }
  }

  return pg;
}

/**
 * Hero Monument: 延安大学新城校区《解放日报》报纸广场大型雕像!
 * Sculpted curved 3D unfurling cast-bronze & stone newspaper reproducing the historic
 * 1941.9.22 Jiefang Daily front page announcing the founding of Yan'an University,
 * seated on a 3-tier circular granite ceremonial terrace & dark-granite inscribed plinth!
 */
function buildJiefangDailyMonument(mats: MaterialPalette): THREE.Group {
  const g = new THREE.Group();
  // Face NE (+Z pointing NE toward 3 flowerbeds, 1#/2# Teaching Buildings & 图书馆!)
  g.rotation.y = Math.atan2(-36, 26) + Math.PI;

  // 1. 3-tier circular stepped granite ceremonial terrace matching OSM circular hole (r=6.2m)
  const darkGranite = new THREE.MeshStandardMaterial({ color: '#383a3e', roughness: 0.42, metalness: 0.25 });
  for (let s = 0; s < 3; s++) {
    const r = 6.2 - s * 0.9;
    const step = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 0.14, 0.28, 32), mats.plazaStone);
    step.position.y = s * 0.28 + 0.14;
    step.receiveShadow = true;
    step.castShadow = true;
    g.add(step);
  }

  // Bevelled dark-granite monument plinth + bronze inscription tablet
  const plinthBase = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.55, 2.5), darkGranite);
  plinthBase.position.y = 0.84 + 0.275;
  plinthBase.castShadow = true;
  plinthBase.receiveShadow = true;
  g.add(plinthBase);

  const plinthBody = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.15, 1.85), mats.sandstoneDark);
  plinthBody.position.y = 1.39 + 0.575;
  plinthBody.castShadow = true;
  plinthBody.receiveShadow = true;
  g.add(plinthBody);

  // Commemorative inscription plaque on front of plinth
  const pCanvas = document.createElement('canvas');
  pCanvas.width = 512;
  pCanvas.height = 128;
  const pCtx = pCanvas.getContext('2d')!;
  pCtx.fillStyle = '#3a2c20';
  pCtx.fillRect(0, 0, 512, 128);
  pCtx.strokeStyle = '#d4af5a';
  pCtx.lineWidth = 6;
  pCtx.strokeRect(8, 8, 496, 112);
  pCtx.fillStyle = '#f0d484';
  pCtx.font = 'bold 34px "KaiTi", "STKaiti", serif';
  pCtx.textAlign = 'center';
  pCtx.textBaseline = 'middle';
  pCtx.fillText('《解放日报》· 延安大学成立纪念', 256, 50);
  pCtx.font = '20px serif';
  pCtx.fillStyle = '#d9c18a';
  pCtx.fillText('1941年9月22日 · 延安清凉山', 256, 92);
  const pTex = new THREE.CanvasTexture(pCanvas);
  pTex.colorSpace = THREE.SRGBColorSpace;
  const plaqueMat = new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.4, metalness: 0.55 });
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.88), plaqueMat);
  plaque.position.set(0, 1.96, 0.94);
  g.add(plaque);

  // 2. High-Resolution Historic 1941 《解放日报》 Front Page CanvasTexture + Relief BumpMap
  const w = 1024, h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  // Patinated champagne-bronze / warm aged-newsprint stone base
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#cfc3a8');
  grad.addColorStop(0.5, '#bfb192');
  grad.addColorStop(1, '#a89878');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle brushed metal / paper grain
  for (let i = 0; i < 4000; i++) {
    const gx = (i * 197) % w;
    const gy = (i * 353) % h;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,250,235,0.08)' : 'rgba(60,48,34,0.08)';
    ctx.fillRect(gx, gy, 3, 2);
  }

  // Outer carved newspaper border frame
  ctx.strokeStyle = '#4a3828';
  ctx.lineWidth = 10;
  ctx.strokeRect(32, 32, w - 64, h - 64);
  ctx.lineWidth = 3;
  ctx.strokeRect(46, 46, w - 92, h - 92);

  // Iconic Crimson-Bronze Masthead Banner: 解 放 日 報
  ctx.fillStyle = '#8b241c';
  ctx.fillRect(58, 64, w - 116, 152);
  ctx.fillStyle = '#f2d996';
  ctx.font = 'bold 104px "KaiTi", "STKaiti", "FangSong", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('解  放  日  報', w * 0.5, 144);

  // Sub-banner issue line
  ctx.fillStyle = '#3c2e20';
  ctx.fillRect(58, 224, w - 116, 4);
  ctx.font = 'bold 26px serif';
  ctx.fillText('中華民國三十年九月二十二日  ·  第一二九號  ·  延安出版', w * 0.5, 254);
  ctx.fillRect(58, 276, w - 116, 4);

  // Historic Lead Headline: 延安大學正式成立
  ctx.fillStyle = '#2d2116';
  ctx.font = 'bold 64px "KaiTi", "STKaiti", serif';
  ctx.fillText('延 安 大 學 正 式 成 立', w * 0.5, 344);
  ctx.fillStyle = '#5c4630';
  ctx.font = 'bold 28px serif';
  ctx.fillText('陝北公學、中國女子大學、澤東青年幹部學校合併創辦', w * 0.5, 396);
  ctx.fillRect(72, 422, w - 144, 3);

  // Authentic vertical column grid & engraved relief text strokes
  const cols = 4;
  const colW = (w - 144) / cols;
  for (let col = 0; col < cols; col++) {
    const cx = 72 + col * colW;
    if (col > 0) {
      ctx.fillStyle = '#6c5842';
      ctx.fillRect(cx, 438, 2, 504);
    }
    // Engraved horizontal/vertical column paragraphs
    ctx.fillStyle = '#3d3024';
    for (let row = 0; row < 18; row++) {
      const ry = 458 + row * 26;
      const lineLen = colW - 28 - ((row * 37 + col * 19) % 44);
      ctx.fillRect(cx + 14, ry, Math.max(40, lineLen), 7);
    }
  }

  const newsTex = new THREE.CanvasTexture(c);
  newsTex.colorSpace = THREE.SRGBColorSpace;
  newsTex.anisotropy = 8;

  const frontMat = new THREE.MeshStandardMaterial({
    map: newsTex,
    roughness: 0.42,
    metalness: 0.36,
    side: THREE.DoubleSide
  });
  const backMat = new THREE.MeshStandardMaterial({
    color: '#6e5c47',
    roughness: 0.48,
    metalness: 0.52,
    side: THREE.DoubleSide
  });

  // 3. Sculpted Curved Unfurling 3D Newspaper Geometry (graceful S-curve wave like a real wind-swept giant bronze newspaper!)
  function makeCurvedSheet(width: number, height: number, waveAmp: number, phase: number): THREE.BufferGeometry {
    const geo = new THREE.PlaneGeometry(width, height, 28, 20);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const nx = x / (width * 0.5); // -1..1
      const ny = (y + height * 0.5) / height; // 0..1
      // Gentle artistic fold + wind-curling upper corners
      const z =
        Math.sin(nx * Math.PI * 0.9 + phase) * waveAmp * (0.35 + ny * 0.85) +
        Math.cos(ny * Math.PI * 0.8) * 0.22 -
        Math.abs(nx) * 0.28;
      pos.setZ(i, z);
    }
    geo.computeVertexNormals();
    return geo;
  }

  const sheetW = 4.9, sheetH = 6.2;
  const frontSheet = new THREE.Mesh(makeCurvedSheet(sheetW, sheetH, 0.42, 0.15), frontMat);
  frontSheet.position.set(0, 2.54 + sheetH * 0.5, 0.08);
  frontSheet.rotation.z = -0.04;
  frontSheet.castShadow = true;
  frontSheet.receiveShadow = true;
  g.add(frontSheet);

  // Secondary slightly offset folded back bronze sheet giving authentic 3D multi-page thickness & silhouette!
  const rearSheet = new THREE.Mesh(makeCurvedSheet(sheetW * 0.96, sheetH * 0.94, 0.36, 0.55), backMat);
  rearSheet.position.set(0.28, 2.54 + sheetH * 0.47, -0.34);
  rearSheet.rotation.z = 0.05;
  rearSheet.rotation.y = -0.09;
  rearSheet.castShadow = true;
  g.add(rearSheet);

  // Sculpted bronze support rib anchoring the floating wave sheets solidly into the plinth
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.6, 0.45), mats.bronze);
  spine.position.set(0, 2.54 + 1.4, -0.18);
  spine.castShadow = true;
  g.add(spine);

  return g;
}

/**
 * Campus Artworks including Photo 4 exact "延大记忆", Photo 5 "1941年校门复原", & monumental "《解放日报》"
 */
function buildCampusArtworks(
  data: CampusData,
  terrain: TerrainSystem,
  mats: MaterialPalette
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'CampusArtworks';

  for (const poi of data.pois) {
    const gy = terrain.getHeight(poi.pt[0], poi.pt[1]);
    if (poi.kind === 'paifang') {
      g.add(buildSecondGate1941(poi.pt, gy, mats));
    } else if (poi.kind === 'sculpture') {
      const sg = new THREE.Group();
      sg.position.set(poi.pt[0], gy, poi.pt[1]);

      if (poi.name.includes('延大记忆')) {
        // Photo 4 EXACT 3-step light-grey granite terrace pedestal + bronze scholars on natural boulders!
        for (let s = 0; s < 3; s++) {
          const step = new THREE.Mesh(
            new THREE.BoxGeometry(10.5 - s * 1.1, 0.28, 7.5 - s * 0.9),
            mats.plazaStone
          );
          step.position.y = s * 0.28 + 0.14;
          step.receiveShadow = true;
          sg.add(step);
        }
        const stoneMat = new THREE.MeshStandardMaterial({ color: '#b5afa2', roughness: 0.9, flatShading: true });
        for (const [bx, bz, seated] of [[-2.1, 0.2, true], [1.4, -0.4, true], [2.4, 0.8, false]] as [number, number, boolean][]) {
          if (seated) {
            const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95, 0), stoneMat);
            rock.scale.set(1.25, 0.72, 1.0);
            rock.position.set(bx, 1.25, bz);
            rock.castShadow = true;
            sg.add(rock);
          }
          const body = new THREE.Mesh(
            new THREE.CylinderGeometry(0.26, 0.34, seated ? 1.15 : 1.95, 8),
            mats.bronze
          );
          body.position.set(bx, seated ? 2.1 : 1.85, bz);
          body.castShadow = true;
          sg.add(body);
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), mats.bronze);
          head.position.set(bx, seated ? 2.85 : 3.0, bz);
          sg.add(head);
        }
      } else if (poi.name.includes('解放日报')) {
        sg.add(buildJiefangDailyMonument(mats));
      } else {
        const ped1 = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.45, 3.4), mats.plazaStone);
        ped1.position.y = 0.22;
        sg.add(ped1);
        const ped2 = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.5, 2.0), mats.sandstone);
        ped2.position.y = 1.2;
        ped2.castShadow = true;
        sg.add(ped2);

        const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 1.5, 10), mats.bronze);
        torso.position.y = 2.7;
        torso.castShadow = true;
        sg.add(torso);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 12), mats.bronze);
        head.position.y = 3.7;
        head.castShadow = true;
        sg.add(head);
      }
      g.add(sg);
    } else if (poi.kind === 'tank') {
      const tg = new THREE.Group();
      tg.position.set(poi.pt[0], gy, poi.pt[1]);
      const olive = new THREE.MeshStandardMaterial({ color: '#4c5938', roughness: 0.72, metalness: 0.35 });
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.6, 4.4), mats.plazaStone);
      plinth.position.y = 0.3;
      tg.add(plinth);
      const hull = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.2, 3.0), olive);
      hull.position.y = 1.3;
      hull.castShadow = true;
      tg.add(hull);
      const turret = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, 0.9, 12), olive);
      turret.position.set(0.2, 2.3, 0);
      turret.castShadow = true;
      tg.add(turret);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 3.8, 8), olive);
      barrel.rotation.z = Math.PI / 2;
      barrel.position.set(2.5, 2.35, 0);
      tg.add(barrel);
      g.add(tg);
    } else if (poi.kind === 'cannon') {
      const cg = new THREE.Group();
      cg.position.set(poi.pt[0], gy, poi.pt[1]);
      const olive = new THREE.MeshStandardMaterial({ color: '#465434', roughness: 0.7, metalness: 0.4 });
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.5, 3.0), mats.plazaStone);
      plinth.position.y = 0.25;
      cg.add(plinth);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 4.2, 8), olive);
      barrel.rotation.z = Math.PI / 2 - 0.3;
      barrel.position.set(0.6, 1.8, 0);
      barrel.castShadow = true;
      cg.add(barrel);
      g.add(cg);
    }
  }
  return g;
}

function createShuttleBus(mats: MaterialPalette): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#f3efe6', roughness: 0.4, metalness: 0.15 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: '#a82921', roughness: 0.5 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.75, 5.2), bodyMat);
  body.position.y = 1.25;
  body.castShadow = true;
  g.add(body);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.35, 5.22), stripeMat);
  stripe.position.y = 0.9;
  g.add(stripe);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.75, 4.4), mats.glassCurtain);
  glass.position.y = 1.55;
  g.add(glass);
  const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [[-1.0, -1.6], [1.0, -1.6], [-1.0, 1.6], [1.0, 1.6]]) {
    const w = new THREE.Mesh(wheelGeo, mats.darkSteel);
    w.position.set(wx, 0.38, wz);
    g.add(w);
  }
  const hlMat = new THREE.MeshBasicMaterial({ color: '#fff3c4' });
  for (const hx of [-0.65, 0.65]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 0.1), hlMat);
    hl.position.set(hx, 0.95, 2.62);
    g.add(hl);
  }
  return g;
}

export function buildCampusEnvironment(
  data: CampusData,
  terrain: TerrainSystem,
  mats: MaterialPalette
): EnvironmentBuildResult {
  const group = new THREE.Group();
  group.name = 'CampusEnvironment';
  const waterMeshes: THREE.Mesh[] = [];

  // 1. ALL 410 REAL OSM ROADS, SIDEWALKS, GARDEN FOOTPATHS & 3D STEPPED STAIRCASES!
  const roadGroup = new THREE.Group();
  roadGroup.name = 'Roads';
  const majorPathsForShuttles: Vec2[][] = [];

  // Grand staircases built architecturally at exact OSM coordinates in section 3(e) (avoid double geometry!)
  const customGrandStairIds = new Set(['w1502933175', 'w1502933179', 'w1502933183', 'w1502933184']);

  // Collect vehicular road vertices to automatically detect intersections & build seamless asphalt junction aprons!
  const vehicularRoadsForJunctions: { pts: Vec2[]; width: number; isMajor: boolean; id: string }[] = [];

  for (let roadIdx = 0; roadIdx < data.roads.length; roadIdx++) {
    const road = data.roads[roadIdx];
    if (road.tunnel) continue;

    if (road.type === 'steps') {
      if (customGrandStairIds.has(road.id)) continue;
      roadGroup.add(buildSteppedStaircase(road.pts, Math.max(3.4, road.width), terrain, mats));
      continue;
    }

    // Skip tiny internal service road fragments that awkwardly slice across the East Gate boulder & Front Central Plaza stairs
    const midPt = road.pts[Math.floor(road.pts.length / 2)];
    if (
      road.type !== 'primary' &&
      road.type !== 'tertiary' &&
      midPt[0] > 450 &&
      midPt[0] < 514 &&
      midPt[1] > -10 &&
      midPt[1] < 78
    ) {
      continue;
    }

    // ONLY skip true OSM crosswalks (footway=crossing) that sit underneath vehicular roads — NEVER hide real connecting footpaths!
    if (road.type === 'footway' && road.footway === 'crossing') {
      continue;
    }

    const isMajor = road.type === 'primary' || road.type === 'secondary' || road.type === 'tertiary';
    const isCycleway = road.type === 'cycleway';
    // South stadium service access lane (w1502933185) is a stone-paved campus fire/pedestrian lane, NOT a dead-end black highway!
    const isStadiumStoneLane = road.id === 'w1502933185';
    const isVehicular =
      !isStadiumStoneLane &&
      (isMajor || road.type === 'residential' || road.type === 'unclassified' || road.type === 'service' || road.type === 'primary_link');
    const isSidewalk = road.type === 'footway' && road.footway === 'sidewalk';
    const isPedestrian = road.type === 'pedestrian' || isStadiumStoneLane || isSidewalk;

    // Photo 7: Winding garden trails (non-sidewalk footway/path) across the entire central & SW garden spine up to 报纸广场/餐厅 use terracotta brick consistently!
    const uSWMid = -(midPt[0] - 93) * 0.82 + (midPt[1] - 110) * 0.57;
    const inCentralGarden = !isVehicular && !isPedestrian && !isCycleway && uSWMid > 90 && uSWMid < 435 && midPt[1] > 85;

    // Strict wide vertical tier separation + deterministic micro-bias so crossing roads NEVER sawtooth or Z-fight!
    const microBias = (roadIdx % 7) * 0.004;
    const yOff = isMajor
      ? 0.45 + microBias
      : isVehicular
        ? 0.37 + microBias
        : isCycleway
          ? 0.29 + microBias * 0.5
          : inCentralGarden
            ? 0.255
            : isPedestrian
              ? 0.23
              : 0.20;

    const mat = isMajor
      ? mats.asphaltMarked
      : isVehicular
        ? mats.asphalt
        : isCycleway
          ? mats.cycleway
          : inCentralGarden
            ? mats.terracottaPath
            : isPedestrian
              ? mats.plazaStone
              : mats.footpath;

    // Trim dead-end 7m west stub [-26,-72] on w1444759745 so it starts cleanly at the (-19,-64) junction!
    const roadPts = road.id === 'w1444759745' && road.pts.length > 2 ? road.pts.slice(1) : road.pts;
    // Tighter width on divided dual-carriageway loop w832219270 (2 parallel lanes 8m apart) so carriageways never self-overlap!
    const effectiveWidth = road.id === 'w832219270' ? 6.4 : road.width;
    const geo = buildRoadRibbonGeometry(roadPts, effectiveWidth, terrain, yOff, road.bridge);
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    roadGroup.add(mesh);

    if (isVehicular && !road.bridge) {
      vehicularRoadsForJunctions.push({ pts: roadPts, width: effectiveWidth, isMajor, id: road.id });
    }

    if ((road.name === '公学北路' || road.name === '轩辕大道' || road.type === 'residential') && road.pts.length >= 4) {
      const p0 = road.pts[0];
      if (Math.abs(p0[0]) < 600 && Math.abs(p0[1]) < 750) {
        majorPathsForShuttles.push(road.pts);
      }
    }
  }

  // Build seamless flush curb-less asphalt junction aprons at ALL vehicular road intersections & self-loop T-junctions!
  // Count total visits (including self-intersections like w1444759745 at (4,-39)), keeping radius tightly flush with road width!
  const nodeMap = new Map<string, { x: number; z: number; visits: number; maxW: number; hasMajor: boolean }>();
  for (const vr of vehicularRoadsForJunctions) {
    let prevKey = '';
    for (let pi = 0; pi < vr.pts.length; pi++) {
      const [px, pz] = vr.pts[pi];
      if (Math.abs(px) > 1050 || Math.abs(pz) > 1050) continue;
      // Don't double-count simple closed-ring start==end unless it's a true T-junction (like w1444759745 ending mid-way!)
      const isSimpleClosedEnd =
        pi === vr.pts.length - 1 &&
        Math.hypot(px - vr.pts[0][0], pz - vr.pts[0][1]) < 1.5;
      if (isSimpleClosedEnd) continue;
      const key = `${Math.round(px / 2.0)},${Math.round(pz / 2.0)}`;
      if (key === prevKey) continue;
      prevKey = key;
      let entry = nodeMap.get(key);
      if (!entry) {
        entry = { x: px, z: pz, visits: 0, maxW: vr.width, hasMajor: vr.isMajor };
        nodeMap.set(key, entry);
      }
      entry.visits += 1;
      if (vr.width > entry.maxW) entry.maxW = vr.width;
      if (vr.isMajor) entry.hasMajor = true;
    }
  }
  const junctionCenters: { x: number; z: number; r: number; yOff: number }[] = [];
  for (const entry of nodeMap.values()) {
    if (entry.visits < 2) continue;
    // Tight flush radius = maxW * 0.51 (zero lollipop bulge outside the road curbs!)
    const r = Math.min(5.8, Math.max(3.4, entry.maxW * 0.51));
    const yOff = entry.hasMajor ? 0.495 : 0.415;
    const existing = junctionCenters.find(j => Math.hypot(j.x - entry.x, j.z - entry.z) < 6.0);
    if (existing) {
      existing.r = Math.max(existing.r, r);
      existing.yOff = Math.max(existing.yOff, yOff);
    } else {
      junctionCenters.push({ x: entry.x, z: entry.z, r, yOff });
    }
  }
  // Explicitly smooth the divided-carriageway Y-merge tips at (-18,-66) & (90,-204) with flush tight radii
  junctionCenters.push(
    { x: -16, z: -69, r: 5.5, yOff: 0.495 },
    { x: 90, z: -204, r: 7.2, yOff: 0.495 }
  );
  for (const jc of junctionCenters) {
    roadGroup.add(buildJunctionApronMesh(jc.x, jc.z, jc.r, jc.yOff, terrain, mats.asphaltJunction));
  }
  group.add(roadGroup);

  // 2. Photo 6 EXACT Sleek Twin Overpass Skybridges crossing 轩辕大道!
  const bridgeGroup = new THREE.Group();
  for (const br of data.bridges) {
    bridgeGroup.add(buildHeroOverpassBridge(br, terrain, mats));
  }
  group.add(bridgeGroup);

  // 3. ALL 15 OSM PLAZAS (seated flat on their level terrain pads with solid 1.8m stone skirts -> ZERO grass poke-through!)
  const plazaGroup = new THREE.Group();
  const planterBoxwoodMat = new THREE.MeshStandardMaterial({ color: '#3b6d2d', roughness: 0.9 });
  const planterAccentMat = new THREE.MeshStandardMaterial({ color: '#a84232', roughness: 0.88 });
  for (const plaza of data.plazas) {
    const mesh = buildGroundSlab(plaza.ring, plaza.holes, terrain, 0.16, 1.8, mats.plazaStone, false, mats.sandstone, true);
    if (mesh) plazaGroup.add(mesh);

    // Frame planter holes inside 《解放日报》报纸广场 (r19874052) with crisp granite planter curbs & manicured hedges!
    if (plaza.id === 'r19874052' && plaza.holes.length >= 3) {
      const py = terrain.getHeight(plaza.centroid[0], plaza.centroid[1]) + 0.16;
      for (let hi = 0; hi < 3; hi++) {
        const hole = plaza.holes[hi];
        if (!hole || hole.length < 4) continue;
        // Raised granite curb border around each rectangular planter bed
        for (let i = 0; i < hole.length - 1; i++) {
          const a = hole[i], b = hole[i + 1];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len < 0.3) continue;
          const curb = new THREE.Mesh(new THREE.BoxGeometry(len + 0.35, 0.44, 0.38), mats.thadPlainStone);
          curb.position.set((a[0] + b[0]) * 0.5, py + 0.22, (a[1] + b[1]) * 0.5);
          curb.rotation.y = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
          curb.castShadow = true;
          curb.receiveShadow = true;
          plazaGroup.add(curb);
        }
        // Lush trimmed boxwood hedge + warm floral accent row inside each planter
        const hx = hole.slice(0, -1).reduce((s, p) => s + p[0], 0) / (hole.length - 1);
        const hz = hole.slice(0, -1).reduce((s, p) => s + p[1], 0) / (hole.length - 1);
        const edge0 = Math.hypot(hole[1][0] - hole[0][0], hole[1][1] - hole[0][1]);
        const edge1 = Math.hypot(hole[2][0] - hole[1][0], hole[2][1] - hole[1][1]);
        const ang = Math.atan2(-(hole[1][1] - hole[0][1]), hole[1][0] - hole[0][0]);
        const hedge = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(1.2, edge0 - 0.8), 0.72, Math.max(1.2, edge1 - 0.8)),
          planterBoxwoodMat
        );
        hedge.position.set(hx, py + 0.36, hz);
        hedge.rotation.y = ang;
        hedge.castShadow = true;
        plazaGroup.add(hedge);
        const flowerRow = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(0.8, edge0 - 2.0), 0.82, Math.max(0.5, edge1 * 0.3)),
          planterAccentMat
        );
        flowerRow.position.set(hx, py + 0.41, hz);
        flowerRow.rotation.y = ang;
        plazaGroup.add(flowerRow);
      }
      // 4 sleek dark-steel architectural plaza light bollards framing the sculpture
      for (const [bx, bz] of [[-210, 316], [-192, 334], [-186, 304], [-174, 319]] as Vec2[]) {
        const bollard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.2, 0.32), mats.darkSteel);
        bollard.position.set(bx, py + 1.6, bz);
        bollard.castShadow = true;
        plazaGroup.add(bollard);
      }
    }
  }

  // (a) Front Central Plaza (Tier 1, flat y = 6.5m, x: 389..462, z: -24..72) — extended seamlessly right to x=389 (zero grass sliver!)
  const frontPlazaGrey = new THREE.Mesh(makeMeterUVBox(75, 0.6, 98), mats.plazaStone);
  frontPlazaGrey.position.set(426, 6.38, 22);
  frontPlazaGrey.receiveShadow = true;
  plazaGroup.add(frontPlazaGrey);

  // Warm cream-tan central stone carpet (EXACTLY Photo 1!) — reaches flush to bottom of grand staircase at x=390!
  const frontCarpet = new THREE.Mesh(makeMeterUVBox(70, 0.66, 25), mats.plazaCream);
  frontCarpet.position.set(425, 6.4, 22);
  frontCarpet.receiveShadow = true;
  plazaGroup.add(frontCarpet);

  // Red-brick accent border strips along the edges of Front Central Plaza + sleek dark light bollards (Photo 1!)
  for (const side of [-1, 1]) {
    const border = new THREE.Mesh(makeMeterUVBox(68, 0.68, 1.4), mats.redBrick);
    border.position.set(424, 6.4, 22 + side * 14.5);
    plazaGroup.add(border);

    for (let bx = 396; bx <= 452; bx += 14) {
      const bollard = new THREE.Mesh(new THREE.BoxGeometry(0.38, 3.4, 0.38), mats.darkSteel);
      bollard.position.set(bx, 6.7 + 1.7, 22 + side * 16.5);
      bollard.castShadow = true;
      plazaGroup.add(bollard);
    }
  }

  // (b) Photo 2 Grand East Gate Staircase climbing from East Main Gate street level (x=482, y=2.0m) UP to Front Central Plaza (x=462, y=6.5m)!
  plazaGroup.add(buildGrandStairFlight(482, 22, 2.0, 462, 22, 6.5, 28, 20, mats));

  // Flanking yellow-sandstone low retaining walls on both sides of the East Gate staircase (Photo 2!)
  for (const side of [-1, 1]) {
    const rw = new THREE.Mesh(makeMeterUVBox(2.4, 4.8, 36), mats.sandstone);
    rw.position.set(463, 4.5, 22 + side * 32);
    rw.castShadow = true;
    rw.receiveShadow = true;
    plazaGroup.add(rw);
    const cap = new THREE.Mesh(makeMeterUVBox(2.9, 0.38, 36.4), mats.sandstoneDark);
    cap.position.set(463, 7.0, 22 + side * 32);
    plazaGroup.add(cap);
  }

  // (c) Photo 1 GRAND LIBRARY TERRACE ARCHED YELLOW-SANDSTONE RETAINING WALL & 22-STEP STAIRCASE (x: 390 -> 374, y: 6.5m -> 10.5m)!
  plazaGroup.add(buildGrandStairFlight(390, 22, 6.5, 374, 22, 10.5, 26, 20, mats));

  // Continuous Golden Yellow-Sandstone TRUE 3D Arched Retaining Walls separating Tier 1 (6.5m 文汇讲堂/学活) from Tier 2 (10.5m 图书馆/博物馆/天桥广场)!
  const darkRetRecess = new THREE.MeshStandardMaterial({ color: '#1e1711', roughness: 0.92 });
  const shrubMat = new THREE.MeshStandardMaterial({ color: '#4c7c2c', roughness: 0.9 });
  // Extend North retaining wall all the way to z=-166 (with grand stair opening at z=-138..-126 connecting 文汇讲堂 up to 博物馆/天桥广场!)
  for (const [zA, zB] of [[-166, -138], [-126, 8], [36, 118]] as [number, number][]) {
    const wallLen = zB - zA;
    const zMid = (zA + zB) * 0.5;
    const archWallGeo = createTrueArchedWallGeometry(wallLen, 4.2, 1.6, 5.8);
    const archWall = new THREE.Mesh(archWallGeo, mats.sandstone);
    archWall.rotation.y = Math.PI / 2;
    archWall.position.set(389.5, 6.5, zMid);
    archWall.castShadow = true;
    archWall.receiveShadow = true;
    plazaGroup.add(archWall);

    const backing = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.2, wallLen), darkRetRecess);
    backing.position.set(388.4, 8.6, zMid);
    plazaGroup.add(backing);

    const coping = new THREE.Mesh(makeMeterUVBox(2.2, 0.36, wallLen + 0.5), mats.sandstoneDark);
    coping.position.set(389.5, 10.82, zMid);
    plazaGroup.add(coping);

    const shrub = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.5, wallLen - 2), shrubMat);
    shrub.position.set(385.8, 11.15, zMid);
    shrub.castShadow = true;
    plazaGroup.add(shrub);
  }

  // Grand staircase connecting 文汇讲堂 lower courtyard (6.5m) up to 博物馆 & Twin Skybridges upper plaza (10.5m)!
  plazaGroup.add(buildGrandStairFlight(398, -132, 6.5, 383, -132, 10.5, 11.5, 18, mats));

  // Paved lower terrace plaza surrounding 文汇讲堂 (Tier 1, flat y=6.5m, x: 391..476, z: -168..-24)
  const wenhuiPlaza = new THREE.Mesh(makeMeterUVBox(85, 0.55, 144), mats.plazaStone);
  wenhuiPlaza.position.set(433.5, 6.36, -96);
  wenhuiPlaza.receiveShadow = true;
  plazaGroup.add(wenhuiPlaza);

  // (d) Continuous Library + Museum + Twin Skybridges Upper Ceremonial Plaza (Tier 2, flat y = 10.5m, x: 318..384, z: -173..118)!
  // Bridges seamlessly from Library Upper Plaza straight North past 博物馆 & 陶行知 statue directly into the Twin Skybridges & road w1444759745!
  const libUpperPlaza = new THREE.Mesh(makeMeterUVBox(66, 0.55, 291), mats.plazaStone);
  libUpperPlaza.position.set(351, 10.38, -27.5);
  libUpperPlaza.receiveShadow = true;
  plazaGroup.add(libUpperPlaza);

  // Cream granite North-South Ceremonial Carpet leading straight from Twin Skybridges (z=-172) to Library Upper Plaza (z=-54)
  const northAxisCarpet = new THREE.Mesh(makeMeterUVBox(30, 0.62, 116), mats.plazaCream);
  northAxisCarpet.position.set(359, 10.4, -114);
  northAxisCarpet.receiveShadow = true;
  plazaGroup.add(northAxisCarpet);

  // Manicured raised stone-bordered lawn courts flanking the North Ceremonial Axis (matching Official Map!)
  const courtLawnMat = new THREE.MeshStandardMaterial({ color: '#588a42', roughness: 0.92 });
  for (const lz of [-148, -112, -78]) {
    const curbW = 16, curbD = 22;
    const lawn = new THREE.Mesh(new THREE.BoxGeometry(curbW, 0.72, curbD), courtLawnMat);
    lawn.position.set(331, 10.48, lz);
    lawn.receiveShadow = true;
    // Skip right on top of 陶行知 statue at (331, -94) — give statue a crisp stone court!
    if (Math.abs(lz + 94) > 16) plazaGroup.add(lawn);
  }

  // South Ceremonial Walkway linking Library Upper Plaza (z=118) cleanly South to 信息大厦 road (z=212)
  const southWalkGeo = buildRoadRibbonGeometry([[355, 116], [358, 165], [360, 212]], 14.0, terrain, 0.22, false);
  if (southWalkGeo) {
    const southWalk = new THREE.Mesh(southWalkGeo, mats.plazaStone);
    southWalk.receiveShadow = true;
    plazaGroup.add(southWalk);
  }

  // (e) EXACT OSM 2-TIER REAR STAIRS & RETAINING WALLS (10.5m Library/Museum -> 14.8m Rear Promenade x=247 -> 17.5m Stadium / 体育学院 / 延大记忆!)
  // Tier A (x=258): Retaining walls separating 10.5m Library/Museum/History Hall from 14.8m Rear Promenade (w1454957658)
  for (const [zA, zB] of [[-144, -66], [-52, 12], [32, 108], [122, 195]] as [number, number][]) {
    const len = zB - zA;
    const wall = new THREE.Mesh(makeMeterUVBox(1.4, 4.8, len), mats.sandstone);
    wall.position.set(258, 12.6, (zA + zB) * 0.5);
    wall.castShadow = true;
    wall.receiveShadow = true;
    plazaGroup.add(wall);
    const cap = new THREE.Mesh(makeMeterUVBox(1.8, 0.3, len + 0.3), mats.sandstoneDark);
    cap.position.set(258, 15.1, (zA + zB) * 0.5);
    plazaGroup.add(cap);
  }

  // Lower Grand Stairs matching OSM w1502933175 (North: between Library & Museum) & w1502933179 (South: between Library & History Hall)
  plazaGroup.add(buildGrandStairFlight(282, -59, 10.5, 256, -59, 14.8, 10.5, 18, mats));
  plazaGroup.add(buildGrandStairFlight(276, 115, 10.5, 255, 115, 14.8, 9.5, 18, mats));

  // Tier B (x=236.5): Retaining walls separating 14.8m Rear Promenade (x=247) from 17.5m Stadium / 体育学院 (East Grandstand) / 延大记忆!
  for (const [zA, zB] of [[-158, -62], [-50, -22], [-10, 12], [32, 108]] as [number, number][]) {
    const len = zB - zA;
    const wall = new THREE.Mesh(makeMeterUVBox(1.2, 3.2, len), mats.sandstone);
    wall.position.set(236.5, 16.1, (zA + zB) * 0.5);
    wall.castShadow = true;
    wall.receiveShadow = true;
    plazaGroup.add(wall);
    const cap = new THREE.Mesh(makeMeterUVBox(1.5, 0.26, len + 0.2), mats.sandstoneDark);
    cap.position.set(236.5, 17.8, (zA + zB) * 0.5);
    plazaGroup.add(cap);
  }

  // Upper Grand Stairs climbing cleanly from 14.8m Rear Promenade (x=246) UP to 17.5m 体育学院 (East Grandstand) & 延大记忆 Terrace!
  // Exact OSM w1502933183 (z=-56), w1502933184 (z=-16), Library Back Door central climb (z=22), South upper climb (z=115)
  plazaGroup.add(buildGrandStairFlight(245.5, -56, 14.8, 233.5, -56, 17.5, 9.5, 12, mats));
  plazaGroup.add(buildGrandStairFlight(245.5, -16, 14.8, 233.5, -16, 17.5, 8.5, 12, mats));
  plazaGroup.add(buildGrandStairFlight(245.5, 22, 14.8, 231.5, 22, 17.5, 12.5, 12, mats));
  plazaGroup.add(buildGrandStairFlight(245.5, 115, 14.8, 232.5, 115, 17.5, 9.0, 12, mats));

  // Paved connector terrace from East Grandstand stairs (x=233) cleanly to East Grandstand entrance & track apron
  const eastStandApron = new THREE.Mesh(makeMeterUVBox(10, 0.36, 125), mats.plazaStone);
  eastStandApron.position.set(232, 17.52, -74);
  eastStandApron.receiveShadow = true;
  plazaGroup.add(eastStandApron);

  // Photo 6 bottom-left exact West Stadium Stone Plaza tucked strictly behind West Rostrum Grandstand (never crossing diagonal ring road!)
  const westStandPlaza = new THREE.Mesh(makeMeterUVBox(20, 0.36, 118), mats.plazaStone);
  westStandPlaza.position.set(74, 17.52, -58);
  westStandPlaza.receiveShadow = true;
  plazaGroup.add(westStandPlaza);

  // Clean trimmed South Stadium Entrance Apron (follows south track curve & diagonal avenue cleanly — NO oversized rectangular corner!)
  const southApronRing: Vec2[] = [
    [136, 17],
    [186, 17],
    [208, 17],
    [214, 24],
    [194, 34],
    [152, 34],
    [136, 26]
  ];
  const southStadiumPlaza = buildGroundSlab(southApronRing, [], terrain, 0.17, 1.2, mats.plazaStone, false, mats.sandstone, true);
  if (southStadiumPlaza) plazaGroup.add(southStadiumPlaza);

  // Crisp stone walkway linking Library Back Door upper landing (x=231, z=22) smoothly to 延大记忆 plaza (x=201, z=32)
  const backLinkGeo = buildRoadRibbonGeometry([[232, 22], [216, 26], [202, 32]], 9.0, terrain, 0.21, false);
  if (backLinkGeo) {
    const backLink = new THREE.Mesh(backLinkGeo, mats.plazaStone);
    backLink.receiveShadow = true;
    plazaGroup.add(backLink);
  }

  // Crisp white zebra crosswalk right outside East Main Gate across Gongxue North Rd
  const zebraMat = new THREE.MeshStandardMaterial({ color: '#f0eee6', roughness: 0.78 });
  for (let z = 14; z <= 56; z += 3.2) {
    const gy = terrain.getHeight(518, z);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.12, 1.35), zebraMat);
    bar.position.set(518, gy + 0.38, z);
    plazaGroup.add(bar);
  }
  group.add(plazaGroup);

  // 4. Sports Facilities — ALL seated on SOLID 8m yellow-sandstone terrace skirts (ZERO floating edges!)
  // PLUS real 3D football goalposts, basketball hoops, and stepped amphitheater seating!
  const sportsGroup = new THREE.Group();
  const whiteGoalMat = new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.4, metalness: 0.3 });
  const rimOrangeMat = new THREE.MeshStandardMaterial({ color: '#d95426', roughness: 0.4 });

  for (const sp of data.sports) {
    if (sp.kind === 'track') {
      // Solid 8.5m sandstone retaining foundation under the entire 400m running track oval -> ZERO floating track edges!
      const m = buildGroundSlab(sp.ring, sp.holes, terrain, 0.3, 8.5, mats.trackRed, false, mats.sandstone);
      if (m) { m.castShadow = true; sportsGroup.add(m); }
      const gy = terrain.getHeight(sp.centroid[0], sp.centroid[1]);

      // Photo 6 exact lush green D-shaped buffer turf apron directly North of the red track curve!
      const northApron = new THREE.Mesh(
        new THREE.CylinderGeometry(49, 49, 0.26, 32, 1, false, Math.PI * 0.5, Math.PI),
        new THREE.MeshStandardMaterial({ color: '#3b823f', roughness: 0.9 })
      );
      northApron.position.set(sp.centroid[0], gy + 0.13, -126);
      northApron.scale.set(1.02, 1, 0.9);
      northApron.receiveShadow = true;
      sportsGroup.add(northApron);

      // 4 Tall Stadium Floodlight Masts
      for (const [ox, oz] of [[-55, -75], [55, -75], [-55, 75], [55, 75]]) {
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.58, 26, 8), mats.darkSteel);
        mast.position.set(sp.centroid[0] + ox, gy + 13, sp.centroid[1] + oz);
        mast.castShadow = true;
        sportsGroup.add(mast);
        const head = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.8, 1.2), mats.goldSign);
        head.position.set(sp.centroid[0] + ox, gy + 26.2, sp.centroid[1] + oz);
        head.lookAt(sp.centroid[0], gy, sp.centroid[1]);
        sportsGroup.add(head);
      }

      // FULL 3D STADIUM PERIMETER PROTECTIVE FENCE / GUARDRAIL ("操场防护栏") wrapping the entire 400m track!
      const fencePostMat = new THREE.MeshStandardMaterial({ color: '#2b4736', roughness: 0.45, metalness: 0.55 });
      const fenceH = 2.25;
      const expandedRing: Vec2[] = sp.ring.map(([rx, rz]) => {
        const dx = rx - sp.centroid[0];
        const dz = rz - sp.centroid[1];
        const d = Math.hypot(dx, dz) || 1;
        return [rx + (dx / d) * 2.2, rz + (dz / d) * 2.2];
      });
      for (let i = 0; i < expandedRing.length; i++) {
        const a = expandedRing[i];
        const b = expandedRing[(i + 1) % expandedRing.length];
        const mx = (a[0] + b[0]) * 0.5;
        const mz = (a[1] + b[1]) * 0.5;
        // Leave clean open entrances ONLY at the South Main Gate & right in front of both Grandstands!
        const isSouthGate = mz > 13 && Math.abs(mx - 158) < 5.0;
        const isWestStandFront = mx < 110 && mz > -125 && mz < -23;
        const isEastStandFront = mx > 205 && mz > -125 && mz < -23;
        if (isSouthGate || isWestStandFront || isEastStandFront) continue;

        const segDx = b[0] - a[0], segDz = b[1] - a[1];
        const segLen = Math.hypot(segDx, segDz);
        if (segLen < 0.8) continue;
        const angle = Math.atan2(-segDz, segDx);
        const segY = terrain.getHeight(mx, mz);

        // Low concrete curb under fence
        const curb = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.1, 0.26, 0.24), mats.plazaStone);
        curb.position.set(mx, segY + 0.18, mz);
        curb.rotation.y = angle;
        sportsGroup.add(curb);

        // Semi-transparent dark-green diamond athletic mesh panel
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(segLen, fenceH - 0.2), mats.fenceMesh);
        panel.position.set(mx, segY + 0.3 + (fenceH - 0.2) * 0.5, mz);
        panel.rotation.y = angle;
        sportsGroup.add(panel);

        // Top, middle & bottom horizontal steel guardrail bars
        for (const railY of [0.35, 1.3, fenceH + 0.18]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.1, 0.08, 0.08), fencePostMat);
          rail.position.set(mx, segY + railY, mz);
          rail.rotation.y = angle;
          sportsGroup.add(rail);
        }

        // Evenly spaced vertical metal fence posts (~3.8m spacing)
        const postCount = Math.max(1, Math.round(segLen / 3.8));
        for (let p = 0; p <= postCount; p++) {
          const t = p / postCount;
          const px = a[0] + segDx * t;
          const pz = a[1] + segDz * t;
          const py = terrain.getHeight(px, pz);
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, fenceH + 0.25, 6), fencePostMat);
          post.position.set(px, py + (fenceH + 0.25) * 0.5, pz);
          sportsGroup.add(post);
        }
      }
    } else if (sp.kind === 'bleachers') {
      // Outdoor stepped stone amphitheater seating aligned flush to the SW campus diagonal!
      const xs = sp.ring.map(p => p[0]), zs = sp.ring.map(p => p[1]);
      const bw = Math.max(...xs) - Math.min(...xs);
      const bd = Math.max(...zs) - Math.min(...zs);
      const gy = terrain.getHeight(sp.centroid[0], sp.centroid[1]);
      const amph = new THREE.Group();
      amph.position.set(sp.centroid[0], gy, sp.centroid[1]);
      amph.rotation.y = Math.PI * 0.18;
      const tiers = 5;
      for (let t = 0; t < tiers; t++) {
        const h = (tiers - t) * 0.34 + 1.4;
        const step = new THREE.Mesh(
          makeMeterUVBox(bw * (0.82 - t * 0.05), h, (bd * 0.72) / tiers + 0.1),
          t % 2 === 0 ? mats.plazaStone : mats.thadPlainStone
        );
        step.position.set(0, -1.35 + h * 0.5, -(bd * 0.36) + (t + 0.5) * ((bd * 0.72) / tiers));
        step.castShadow = true;
        step.receiveShadow = true;
        amph.add(step);
      }
      sportsGroup.add(amph);
    } else if (sp.sport === 'soccer' || sp.sport === 'futsal') {
      const m = buildGroundSlab(sp.ring, [], terrain, 0.36, 7.5, mats.turfGreen, false, mats.sandstone);
      if (m) sportsGroup.add(m);
      // Crisp white inner track curb bordering the main soccer pitch
      if (Math.hypot(sp.centroid[0] - 158, sp.centroid[1] + 74) < 25) {
        for (let i = 0; i < sp.ring.length; i++) {
          const a = sp.ring[i], b = sp.ring[(i + 1) % sp.ring.length];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len < 0.5) continue;
          const curb = new THREE.Mesh(new THREE.BoxGeometry(len + 0.1, 0.16, 0.24), whiteGoalMat);
          curb.position.set((a[0] + b[0]) * 0.5, terrain.getHeight((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5) + 0.42, (a[1] + b[1]) * 0.5);
          curb.rotation.y = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
          sportsGroup.add(curb);
        }
      }
      // Real 3D white football goalposts at both ends of every pitch!
      const xs = sp.ring.map(p => p[0]), zs = sp.ring.map(p => p[1]);
      const pw = Math.max(...xs) - Math.min(...xs), pd = Math.max(...zs) - Math.min(...zs);
      const gy = terrain.getHeight(sp.centroid[0], sp.centroid[1]) + 0.38;
      if (Math.max(pw, pd) > 36) {
        const alongZ = pd >= pw;
        const offset = (alongZ ? pd : pw) * 0.43;
        for (const dir of [-1, 1]) {
          const goal = new THREE.Group();
          const gx = sp.centroid[0] + (alongZ ? 0 : dir * offset);
          const gz = sp.centroid[1] + (alongZ ? dir * offset : 0);
          goal.position.set(gx, gy, gz);
          if (!alongZ) goal.rotation.y = Math.PI / 2;
          const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.5, 6), whiteGoalMat);
          postL.position.set(-3.6, 1.25, 0);
          const postR = postL.clone();
          postR.position.x = 3.6;
          const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 7.36, 6), whiteGoalMat);
          bar.rotation.z = Math.PI / 2;
          bar.position.set(0, 2.5, 0);
          goal.add(postL, postR, bar);
          sportsGroup.add(goal);
        }
      }
    } else {
      const m = buildGroundSlab(sp.ring, [], terrain, 0.28, 6.5, mats.courtBlue, false, mats.sandstone);
      if (m) sportsGroup.add(m);
      // Real 3D basketball hoops (pole + backboard + orange rim) on both ends of basketball courts!
      const xs = sp.ring.map(p => p[0]), zs = sp.ring.map(p => p[1]);
      const pw = Math.max(...xs) - Math.min(...xs), pd = Math.max(...zs) - Math.min(...zs);
      const gy = terrain.getHeight(sp.centroid[0], sp.centroid[1]) + 0.3;
      const alongZ = pd >= pw;
      const offset = Math.max(pw, pd) * 0.42;
      for (const dir of [-1, 1]) {
        const hoop = new THREE.Group();
        hoop.position.set(
          sp.centroid[0] + (alongZ ? 0 : dir * offset),
          gy,
          sp.centroid[1] + (alongZ ? dir * offset : 0)
        );
        if (!alongZ) hoop.rotation.y = Math.PI / 2;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 3.6, 6), mats.darkSteel);
        pole.position.set(0, 1.8, dir * 0.6);
        const board = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.05, 0.1), whiteGoalMat);
        board.position.set(0, 3.35, 0);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 6, 12), rimOrangeMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(0, 3.05, -dir * 0.32);
        hoop.add(pole, board, rim);
        sportsGroup.add(hoop);
      }
    }
  }
  group.add(sportsGroup);

  // 5. Gardens, Flowerbeds & Reflective Campus Pond (致知园景观湖 + 九曲木栈桥!)
  const gardenMat = new THREE.MeshStandardMaterial({
    color: '#467436',
    roughness: 0.92,
    polygonOffset: true,
    polygonOffsetFactor: -1
  });
  for (const gr of data.greens) {
    const m = buildGroundSlab(gr.ring, [], terrain, 0.1, 0.25, gardenMat, true);
    if (m) group.add(m);
  }

  const waterMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#278c9c'),
    roughness: 0.07,
    metalness: 0.1,
    reflectivity: 0.95,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.92
  });
  for (const w of data.waters) {
    const wm = buildGroundSlab(w.ring, w.holes, terrain, 0.25, 0.35, waterMat, false);
    if (wm) {
      group.add(wm);
      waterMeshes.push(wm);
    }
  }

  const pondY = terrain.getHeight(270, -354);
  const woodMat = new THREE.MeshStandardMaterial({ color: '#9c7144', roughness: 0.82 });
  const bwSegs: [number, number, number, number][] = [
    [248, -354, 263, -349],
    [263, -349, 278, -358],
    [278, -358, 294, -352]
  ];
  for (const [x1, z1, x2, z2] of bwSegs) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(len + 0.6, 0.28, 2.8), woodMat);
    deck.position.set((x1 + x2) * 0.5, pondY + 0.55, (z1 + z2) * 0.5);
    deck.rotation.y = Math.atan2(-(z2 - z1), x2 - x1);
    deck.castShadow = true;
    deck.receiveShadow = true;
    group.add(deck);
  }

  // 6. Real OSM Retaining Walls + Photo 6 EXACT North Xuanyuan Avenue Stepped Retaining Wall!
  const hedgeMat = new THREE.MeshStandardMaterial({ color: '#376130', roughness: 0.92 });
  for (const wall of data.walls) {
    const isHedge = wall.kind === 'hedge';
    for (let i = 1; i < wall.pts.length; i++) {
      const a = wall.pts[i - 1], b = wall.pts[i];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.8) continue;
      const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
      const gy = terrain.getHeight(mx, mz);
      const h = isHedge ? 1.15 : 3.4;
      const angle = Math.atan2(-dz, dx);
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(len + 0.2, h, isHedge ? 0.9 : 0.72),
        isHedge ? hedgeMat : mats.sandstone
      );
      box.position.set(mx, gy + h * 0.5 - 1.1, mz);
      box.rotation.y = angle;
      box.castShadow = true;
      box.receiveShadow = true;
      group.add(box);

      if (!isHedge) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(len + 0.3, 0.26, 0.92), mats.sandstoneDark);
        cap.position.set(mx, gy + h - 0.98, mz);
        cap.rotation.y = angle;
        group.add(cap);
      }
    }
  }

  // Photo 6 EXACT Continuous Yellow-Sandstone Retaining Wall along the NORTH embankment of Xuanyuan Ave (below Admin & Faculty Apt)
  const northEmWall = new THREE.Mesh(new THREE.BoxGeometry(195, 6.2, 1.3), mats.sandstone);
  northEmWall.position.set(238, 9.8, -225);
  northEmWall.castShadow = true;
  northEmWall.receiveShadow = true;
  group.add(northEmWall);
  const northEmCap = new THREE.Mesh(new THREE.BoxGeometry(196, 0.36, 1.75), mats.sandstoneDark);
  northEmCap.position.set(238, 13.0, -225);
  group.add(northEmCap);

  // Photo 6 EXACT South Embankment Retaining Wall & Safety Railing North of the 17.5m Stadium Rim overlooking Sunken 轩辕大道 (8.2m)!
  const southEmWall = new THREE.Mesh(makeMeterUVBox(145, 9.6, 1.4), mats.sandstone);
  southEmWall.position.set(174, 12.8, -181);
  southEmWall.castShadow = true;
  southEmWall.receiveShadow = true;
  group.add(southEmWall);
  const southEmCap = new THREE.Mesh(makeMeterUVBox(146, 0.36, 1.85), mats.sandstoneDark);
  southEmCap.position.set(174, 17.7, -181);
  group.add(southEmCap);
  const southEmRail = new THREE.Mesh(new THREE.BoxGeometry(145, 0.95, 0.14), mats.darkSteel);
  southEmRail.position.set(174, 18.3, -181);
  group.add(southEmRail);

  // NW Curved Embankment Retaining Wall seated flush along the upper embankment rim separating 17.5m ring road from Sunken 轩辕大道 SW Bend!
  const nwPts: Vec2[] = [[104, -181], [82, -154], [52, -118], [22, -82]];
  for (let i = 1; i < nwPts.length; i++) {
    const a = nwPts[i - 1], b = nwPts[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
    const topY = terrain.getHeight(mx + 6, mz + 5) + 0.15;
    const ang = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
    const seg = new THREE.Mesh(makeMeterUVBox(len + 0.4, 7.6, 1.3), mats.sandstone);
    seg.position.set(mx, topY - 3.7, mz);
    seg.rotation.y = ang;
    seg.castShadow = true;
    seg.receiveShadow = true;
    group.add(seg);
    const cap = new THREE.Mesh(makeMeterUVBox(len + 0.5, 0.32, 1.7), mats.sandstoneDark);
    cap.position.set(mx, topY + 0.12, mz);
    cap.rotation.y = ang;
    group.add(cap);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len + 0.3, 0.9, 0.14), mats.darkSteel);
    rail.position.set(mx, topY + 0.72, mz);
    rail.rotation.y = ang;
    group.add(rail);
  }

  // 7. Campus Artworks (1941 Second Gate, 延大记忆, 陶行知, 侯明书, 解放日报, Tank & Cannon)
  group.add(buildCampusArtworks(data, terrain, mats));

  // 8. Instanced Natural Lush Green Campus Trees (NO cartoonish orange blobs — authentic Yan'an campus greens!)
  const rand = seededRand(888);
  const treePositions: { x: number; y: number; z: number; scale: number; species: number }[] = [];

  const exclBoxes = [
    ...data.buildings.map(b => {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of b.ring) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      return { minX: minX - 5, maxX: maxX + 5, minZ: minZ - 5, maxZ: maxZ + 5 };
    }),
    ...data.sports.map(s => {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of s.ring) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      return { minX: minX - 4.5, maxX: maxX + 4.5, minZ: minZ - 4.5, maxZ: maxZ + 4.5 };
    }),
    // Front Central Plaza, Library Upper Plaza, 文汇讲堂 Courtyard, North Skybridge Ceremonial Plaza & East Gate clear corridor
    { minX: 316, maxX: 528, minZ: -175, maxZ: 120 },
    { minX: 344, maxX: 374, minZ: 118, maxZ: 215 },
    // Library Back Door landing, Rear Terrace Stairs & West/South Stadium Plazas clear zone (ZERO trees in plazas or stairs!)
    { minX: 192, maxX: 270, minZ: -70, maxZ: 126 },
    { minX: 52, maxX: 88, minZ: -132, maxZ: 24 },
    { minX: 106, maxX: 222, minZ: 12, maxZ: 38 },
    // 1941 Second Gate central ceremonial courtyard sightline between 4# & 5# Teaching Buildings (Photo 5!)
    { minX: 46, maxX: 108, minZ: 96, maxZ: 152 },
    // Sunken Xuanyuan Avenue clear roadbed
    { minX: 75, maxX: 540, minZ: -228, maxZ: -172 },
    // Zhizhi Garden Pond clear zone
    { minX: 235, maxX: 312, minZ: -390, maxZ: -318 },
    // ALL Campus Sculptures, Paifang, Flagpoles & Military Exhibits clear 10m radius!
    ...data.pois.map(p => ({
      minX: p.pt[0] - 10,
      maxX: p.pt[0] + 10,
      minZ: p.pt[1] - 10,
      maxZ: p.pt[1] + 10
    }))
  ];

  // Check ALL roads, footpaths, pedestrian walkways & staircases so NO tree EVER spawns inside a path!
  const allNonTunnelRoads = data.roads.filter(r => !r.tunnel);

  function distToSegmentSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
    const abx = bx - ax, abz = bz - az;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 0.0001) return (px - ax) ** 2 + (pz - az) ** 2;
    const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
    return (px - (ax + abx * t)) ** 2 + (pz - (az + abz * t)) ** 2;
  }

  function isTreeBlocked(x: number, z: number): boolean {
    for (const box of exclBoxes) {
      if (x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ) return true;
    }
    for (const pl of data.plazas) {
      if (pointInPoly(x, z, pl.ring)) return true;
    }
    for (const r of allNonTunnelRoads) {
      const minClearSq = (r.width * 0.5 + 2.2) ** 2;
      for (let i = 1; i < r.pts.length; i++) {
        if (distToSegmentSq(x, z, r.pts[i - 1][0], r.pts[i - 1][1], r.pts[i][0], r.pts[i][1]) < minClearSq) {
          return true;
        }
      }
    }
    return false;
  }

  for (const [tx, tz] of data.trees) {
    if (!isTreeBlocked(tx, tz)) {
      treePositions.push({ x: tx, y: terrain.getHeight(tx, tz), z: tz, scale: 1.0, species: Math.floor(rand() * 3) });
    }
  }

  // Avenue boulevard trees
  for (const road of data.roads) {
    if (road.bridge || road.tunnel) continue;
    if (road.type !== 'primary' && road.type !== 'tertiary' && road.type !== 'pedestrian') continue;
    for (let i = 1; i < road.pts.length; i++) {
      const a = road.pts[i - 1], b = road.pts[i];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 12) continue;
      const nx = -dz / len, nz = dx / len;
      const offset = road.width * 0.5 + 3.6;
      const steps = Math.floor(len / 19);
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) / steps;
        const bx = a[0] + dx * t, bz = a[1] + dz * t;
        if (!pointInPoly(bx, bz, data.campusBoundary) && !(bx > 450 && bx < 540 && bz > -720 && bz < 480)) continue;
        for (const side of [-1, 1]) {
          const tx = bx + nx * offset * side;
          const tz = bz + nz * offset * side;
          if (!isTreeBlocked(tx, tz) && treePositions.length < 900) {
            treePositions.push({
              x: tx,
              y: terrain.getHeight(tx, tz),
              z: tz,
              scale: 0.78 + rand() * 0.36,
              species: Math.floor(rand() * 3)
            });
          }
        }
      }
    }
  }

  // Naturalistic campus parks, Green Cross Axis & Botanical Garden
  let attempts = 0;
  while (treePositions.length < 1650 && attempts < 7500) {
    attempts++;
    const tx = -640 + rand() * 1240;
    const tz = -820 + rand() * 1650;
    if (isTreeBlocked(tx, tz)) continue;
    const inCampus = pointInPoly(tx, tz, data.campusBoundary);
    const inBotanical = tx > -620 && tx < -160 && tz > 560 && tz < 920;
    if (!inCampus && !inBotanical) continue;
    treePositions.push({
      x: tx,
      y: terrain.getHeight(tx, tz),
      z: tz,
      scale: 0.68 + rand() * 0.55,
      species: Math.floor(rand() * 3)
    });
  }

  const count = treePositions.length;
  const trunkGeo = new THREE.CylinderGeometry(0.14, 0.28, 4.0, 6);
  trunkGeo.translate(0, 2.0, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#584433', roughness: 0.95 });
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  trunkMesh.castShadow = true;
  trunkMesh.receiveShadow = true;

  const broadGeo = createBroadTreeCrownGeo();
  const pineGeo = createLayeredPineCrownGeo();

  // Natural, photo-accurate lush Yan'an summer/spring greens (Photos 1, 4, 5, 6, 7!)
  const broadMat = new THREE.MeshStandardMaterial({ color: '#467434', roughness: 0.9 });
  const pineMat = new THREE.MeshStandardMaterial({ color: '#2b522e', roughness: 0.92 });
  const oliveMat = new THREE.MeshStandardMaterial({ color: '#5c853a', roughness: 0.88 });

  const s0List = treePositions.filter(t => t.species === 0);
  const s1List = treePositions.filter(t => t.species === 1);
  const s2List = treePositions.filter(t => t.species === 2);

  const mBroad = new THREE.InstancedMesh(broadGeo, broadMat, s0List.length);
  const mPine = new THREE.InstancedMesh(pineGeo, pineMat, s1List.length);
  const mOlive = new THREE.InstancedMesh(broadGeo, oliveMat, s2List.length);
  mBroad.castShadow = true; mBroad.receiveShadow = true;
  mPine.castShadow = true; mPine.receiveShadow = true;
  mOlive.castShadow = true; mOlive.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const cVar = new THREE.Color();
  treePositions.forEach((t, idx) => {
    dummy.position.set(t.x, t.y - 0.2, t.z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.setScalar(t.scale);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(idx, dummy.matrix);
  });

  function fillCanopy(inst: THREE.InstancedMesh, list: typeof treePositions, baseHex: string) {
    const base = new THREE.Color(baseHex);
    list.forEach((t, i) => {
      dummy.position.set(t.x, t.y - 0.2, t.z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      cVar.copy(base).offsetHSL((rand() - 0.5) * 0.025, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.08);
      inst.setColorAt(i, cVar);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }
  fillCanopy(mBroad, s0List, '#4a7a36');
  fillCanopy(mPine, s1List, '#2d5630');
  fillCanopy(mOlive, s2List, '#5e883d');

  group.add(trunkMesh, mBroad, mPine, mOlive);

  // 9. Instanced Architectural Double-Arm Campus Streetlights + Mapped Park Benches!
  const benchGroup = new THREE.Group();
  for (const [bx, bz] of data.benches) {
    const gy = terrain.getHeight(bx, bz);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.14, 0.55), woodMat);
    seat.position.set(bx, gy + 0.52, bz);
    seat.castShadow = true;
    benchGroup.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.45, 0.1), woodMat);
    back.position.set(bx, gy + 0.82, bz - 0.24);
    benchGroup.add(back);
  }
  group.add(benchGroup);

  const lampPts: Vec2[] = [];
  for (const road of data.roads) {
    if (road.bridge || road.tunnel) continue;
    if (road.type !== 'primary' && road.type !== 'tertiary' && road.type !== 'residential') continue;
    for (let i = 1; i < road.pts.length; i++) {
      const a = road.pts[i - 1], b = road.pts[i];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 22) continue;
      const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
      if (Math.abs(mx) > 620 || Math.abs(mz) > 780) continue;
      const nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
      lampPts.push([mx + nx * (road.width * 0.5 + 1.4), mz + nz * (road.width * 0.5 + 1.4)]);
      if (lampPts.length >= 280) break;
    }
    if (lampPts.length >= 280) break;
  }

  // Sculpted double-arm boulevard lamppost geometry!
  const poleShaft = new THREE.CylinderGeometry(0.08, 0.15, 7.6, 6);
  poleShaft.translate(0, 3.8, 0);
  const crossArm = new THREE.BoxGeometry(2.2, 0.12, 0.12);
  crossArm.translate(0, 7.4, 0);
  const poleGeo = mergeGeometries([poleShaft, crossArm], false)!;

  const bulbL = new THREE.SphereGeometry(0.24, 8, 8);
  bulbL.translate(-1.05, 7.3, 0);
  const bulbR = new THREE.SphereGeometry(0.24, 8, 8);
  bulbR.translate(1.05, 7.3, 0);
  const bulbGeo = mergeGeometries([bulbL, bulbR], false)!;

  const glowGeo = new THREE.CircleGeometry(4.2, 12);
  glowGeo.rotateX(-Math.PI / 2);
  glowGeo.translate(0, 0.36, 0);

  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: '#fff6de',
    emissive: '#ffbf5e',
    emissiveIntensity: 0.15,
    roughness: 0.3
  });
  const lampGlowMat = new THREE.MeshBasicMaterial({
    color: '#ffbe55',
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  const lampPoles = new THREE.InstancedMesh(poleGeo, mats.darkSteel, lampPts.length);
  const lampBulbs = new THREE.InstancedMesh(bulbGeo, lampBulbMat, lampPts.length);
  const lampGlows = new THREE.InstancedMesh(glowGeo, lampGlowMat, lampPts.length);

  lampPts.forEach(([lx, lz], i) => {
    const gy = terrain.getHeight(lx, lz);
    dummy.position.set(lx, gy, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    lampPoles.setMatrixAt(i, dummy.matrix);
    lampBulbs.setMatrixAt(i, dummy.matrix);
    lampGlows.setMatrixAt(i, dummy.matrix);
  });
  group.add(lampPoles, lampBulbs, lampGlows);

  // 10. Animated Campus Shuttle Buses
  const shuttles: EnvironmentBuildResult['shuttles'] = [];
  const shuttlePaths = majorPathsForShuttles.slice(0, 6);
  for (let i = 0; i < shuttlePaths.length; i++) {
    const bus = createShuttleBus(mats);
    group.add(bus);
    shuttles.push({
      mesh: bus,
      path: shuttlePaths[i],
      progress: (i * 0.21) % 1,
      speed: 0.022 + (i % 3) * 0.008
    });
  }

  function update(elapsed: number, dt: number, nightFactor: number) {
    for (const wm of waterMeshes) {
      wm.position.y = Math.sin(elapsed * 1.4) * 0.03;
    }

    lampBulbMat.emissiveIntensity = 0.15 + nightFactor * 2.8;
    lampGlowMat.opacity = nightFactor * 0.24;

    for (const sh of shuttles) {
      sh.progress = (sh.progress + dt * sh.speed) % 2;
      const pingPong = sh.progress <= 1 ? sh.progress : 2 - sh.progress;
      const segF = pingPong * (sh.path.length - 1);
      const idx = Math.min(sh.path.length - 2, Math.floor(segF));
      const frac = segF - idx;
      const a = sh.path[idx], b = sh.path[idx + 1];
      const x = a[0] + (b[0] - a[0]) * frac;
      const z = a[1] + (b[1] - a[1]) * frac;
      const y = terrain.getHeight(x, z) + 0.34;
      sh.mesh.position.set(x, y, z);

      const forward = sh.progress <= 1 ? 1 : -1;
      const dx = (b[0] - a[0]) * forward;
      const dz = (b[1] - a[1]) * forward;
      if (Math.hypot(dx, dz) > 0.01) {
        sh.mesh.rotation.y = Math.atan2(dx, dz);
      }
    }
  }

  return { group, waterMeshes, lampBulbMat, lampGlowMat, shuttles, update };
}
