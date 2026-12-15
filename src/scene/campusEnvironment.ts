import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BridgeData, CampusData, Vec2 } from '../types/campus';
import type { MaterialPalette } from './textures';
import type { TerrainSystem } from './terrain';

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
 * Create a 100%-visible, upward-facing (+Y normal!) terrain-draped 3D road ribbon
 * with dense 4m subdivision so it hugs terraced terrain smoothly with ZERO clipping!
 */
function buildRoadRibbonGeometry(
  pts: Vec2[],
  width: number,
  terrain: TerrainSystem,
  yOffset: number,
  elevated = false
): THREE.BufferGeometry | null {
  if (pts.length < 2) return null;

  // Subdivide every 4.5m so road hugs exact terrain triangles smoothly
  const dense: Vec2[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(d / 4.5));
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

    // Left normal in XZ when moving along (dx, dz)
    const nx = -dz;
    const nz = dx;

    const lx = p[0] + nx * halfW;
    const lz = p[1] + nz * halfW;
    const rx = p[0] - nx * halfW;
    const rz = p[1] - nz * halfW;

    const hCenter = terrain.getHeight(p[0], p[1]);
    const hL = terrain.getHeight(lx, lz);
    const hR = terrain.getHeight(rx, rz);

    // Take max(center, edge) + yOffset so road edges NEVER sink underneath angled terrain slopes!
    const deckY = elevated ? 13.6 : Math.max(hCenter, (hL + hR) * 0.5) + yOffset;
    const ly = elevated ? deckY : Math.max(hL + yOffset, deckY - 0.15);
    const ry = elevated ? deckY : Math.max(hR + yOffset, deckY - 0.15);

    positions.push(lx, ly, lz, rx, ry, rz);
    uvs.push(0, accLen * 0.06, 1, accLen * 0.06);

    if (i > 0) {
      const base = (i - 1) * 2;
      // Upward-facing (+Y) CCW triangle winding!
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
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
 * Build real 3D stepped stone staircases with dark-bronze handrails for OSM highway=steps!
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
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 1.2) continue;

    const yA = terrain.getHeight(a[0], a[1]);
    const yB = terrain.getHeight(b[0], b[1]);
    const dy = Math.abs(yB - yA);
    const steps = Math.max(3, Math.min(28, Math.ceil(Math.max(len / 0.85, dy / 0.25))));
    const angle = Math.atan2(-dz, dx);
    const treadLen = len / steps + 0.12;
    const riserH = Math.max(0.28, dy / steps + 0.25);

    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      const sx = a[0] + dx * t;
      const sz = a[1] + dz * t;
      const sy = yA + (yB - yA) * t;
      const tread = new THREE.Mesh(
        new THREE.BoxGeometry(treadLen, riserH, width),
        s % 4 === 0 ? mats.sandstoneDark : mats.plazaStone
      );
      tread.position.set(sx, sy + 0.16, sz);
      tread.rotation.y = angle;
      tread.receiveShadow = true;
      tread.castShadow = true;
      g.add(tread);
    }

    // Side stone cheek walls / handrails
    const nx = -dz / len, nz = dx / len;
    const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
    const my = (yA + yB) * 0.5;
    const slopeAngle = Math.atan2(yB - yA, len);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(Math.hypot(len, dy), 0.72, 0.26),
        mats.sandstone
      );
      rail.position.set(mx + nx * (width * 0.5 + 0.14) * side, my + 0.52, mz + nz * (width * 0.5 + 0.14) * side);
      rail.rotation.order = 'YXZ';
      rail.rotation.y = angle;
      rail.rotation.z = slopeAngle;
      rail.castShadow = true;
      g.add(rail);
    }
  }
  return g;
}

/**
 * Hero Twin Landscaped Overpass Skybridges crossing 轩辕大道 (w1462108193 & w1462108194)!
 * Sculpted yellow-sandstone arched underbelly haunches, wide granite promenade deck,
 * glass+bronze guardrails, curved pergola ribs & warm night illumination!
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
  const w = Math.max(8, maxX - minX);
  const d = Math.max(16, maxZ - minZ);

  const isXuanyuanBridge = Math.abs(cz + 202) < 30;
  const roadGroundY = terrain.getHeight(cx, cz);
  const deckY = isXuanyuanBridge ? 13.4 : roadGroundY + 5.8;
  const clearance = Math.max(4.8, deckY - roadGroundY);

  // Main granite-paved bridge deck slab
  const deck = new THREE.Mesh(new THREE.BoxGeometry(w, 1.05, d), mats.plazaStone);
  deck.position.set(cx, deckY, cz);
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  // Yellow-sandstone architectural fascia edge beams along East & West sides
  for (const side of [-1, 1]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.45, d + 0.4), mats.sandstone);
    beam.position.set(cx + side * (w * 0.5 - 0.3), deckY + 0.1, cz);
    beam.castShadow = true;
    g.add(beam);

    // Translucent glass & dark-bronze balustrade railing
    const glassRail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.25, d - 0.8), mats.glassSkylight);
    glassRail.position.set(cx + side * (w * 0.5 - 0.35), deckY + 1.35, cz);
    g.add(glassRail);

    const topCap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, d), mats.darkSteel);
    topCap.position.set(cx + side * (w * 0.5 - 0.35), deckY + 2.02, cz);
    g.add(topCap);
  }

  // Sculpted arched bridge piers & sandstone abutments at North & South embankments
  for (const end of [-1, 1]) {
    const pz = cz + end * (d * 0.42);
    const abut = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, clearance + 3.0, 4.5), mats.sandstone);
    abut.position.set(cx, deckY - clearance * 0.5 - 1.5, pz);
    abut.castShadow = true;
    abut.receiveShadow = true;
    g.add(abut);

    // Curved arched haunch brackets supporting the main span over Xuanyuan Ave
    const haunch = new THREE.Mesh(new THREE.BoxGeometry(w - 0.6, 1.8, 5.2), mats.sandstoneDark);
    haunch.position.set(cx, deckY - 1.3, cz + end * (d * 0.28));
    haunch.rotation.x = end * 0.24;
    haunch.castShadow = true;
    g.add(haunch);
  }

  // Central landscaped green planter strip & rhythmic architectural steel-wood pergola arches overhead!
  if (isXuanyuanBridge) {
    const planter = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.55, d - 6), mats.sandstoneDark);
    planter.position.set(cx, deckY + 0.78, cz);
    g.add(planter);
    const shrub = new THREE.Mesh(
      new THREE.BoxGeometry(2.0, 0.65, d - 6.8),
      new THREE.MeshStandardMaterial({ color: '#447238', roughness: 0.9 })
    );
    shrub.position.set(cx, deckY + 1.25, cz);
    g.add(shrub);

    // 7 sculptural overhead pergola portal ribs spanning the skybridge!
    for (let i = -3; i <= 3; i++) {
      const rz = cz + i * (d / 7.5);
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 4.2, 0.32), mats.darkSteel);
        post.position.set(cx + side * (w * 0.5 - 0.55), deckY + 2.6, rz);
        post.castShadow = true;
        g.add(post);
      }
      const archRib = new THREE.Mesh(new THREE.BoxGeometry(w - 0.6, 0.34, 0.38), mats.sandstone);
      archRib.position.set(cx, deckY + 4.7, rz);
      archRib.castShadow = true;
      g.add(archRib);
    }

    // Subtle warm LED accent strip along bridge deck underside
    const ledMat = new THREE.MeshStandardMaterial({
      color: '#ffe09e',
      emissive: '#ffbd55',
      emissiveIntensity: 0.8,
      roughness: 0.3
    });
    for (const side of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, d - 4), ledMat);
      strip.position.set(cx + side * (w * 0.5 + 0.18), deckY - 0.25, cz);
      g.add(strip);
    }

    // Seamless North & South granite approach plazas & stairs connecting bridge ends down to ground walkways!
    for (const end of [-1, 1]) {
      const edgeZ = cz + end * (d * 0.5);
      const farZ = edgeZ + end * 11.5;
      const farY = terrain.getHeight(cx, farZ);
      const drop = Math.max(0.5, deckY - farY);
      const stepN = Math.max(4, Math.ceil(drop / 0.42));
      for (let s = 0; s < stepN; s++) {
        const t = (s + 0.5) / stepN;
        const sz = edgeZ + end * (t * 11.5);
        const sy = deckY - t * drop;
        const step = new THREE.Mesh(new THREE.BoxGeometry(w - 0.6, drop / stepN + 0.55, 12.0 / stepN), mats.plazaStone);
        step.position.set(cx, sy - 0.15, sz);
        step.receiveShadow = true;
        step.castShadow = true;
        g.add(step);
      }
    }
  }

  return g;
}

/**
 * Flat or terrain-conforming polygon slab (for plazas, sports pitches, water, flowerbeds)
 */
function buildGroundSlab(
  ring: Vec2[],
  holes: Vec2[][],
  terrain: TerrainSystem,
  yOffset: number,
  thickness: number,
  mat: THREE.Material,
  useLocalTerrainConform = false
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
  for (const [x, z] of ring) avgY += terrain.getHeight(x, z);
  avgY /= ring.length;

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
      uv.setXY(i, vx * 0.08, vz * 0.08);
    }
    geo.computeVertexNormals();
  } else {
    geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, avgY + yOffset - thickness, 0);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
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
    geo.computeVertexNormals();
  }

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Multi-cluster organic tree crown geometries (dramatically more realistic than single lollipops!)
 */
function createBroadTreeCrownGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const clusters: [number, number, number, number][] = [
    [0, 5.4, 0, 2.35],
    [1.35, 4.7, 0.75, 1.75],
    [-1.25, 4.9, 0.85, 1.8],
    [0.45, 4.8, -1.35, 1.7],
    [-0.95, 5.8, -0.75, 1.55]
  ];
  for (const [cx, cy, cz, r] of clusters) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.scale(1.08, 0.82, 1.05);
    g.translate(cx, cy, cz);
    parts.push(g);
  }
  return mergeGeometries(parts, false)!;
}

function createLayeredPineCrownGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tiers: [number, number, number][] = [
    [2.5, 3.0, 3.8],
    [1.95, 2.7, 5.4],
    [1.35, 2.4, 6.8]
  ];
  for (const [r, h, y] of tiers) {
    const g = new THREE.ConeGeometry(r, h, 8);
    g.translate(0, y, 0);
    parts.push(g);
  }
  return mergeGeometries(parts, false)!;
}

/**
 * Build Campus Sculptures, Second Gate Paifang, Historic Tank & Cannon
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
    if (poi.kind === 'sculpture') {
      const sg = new THREE.Group();
      sg.position.set(poi.pt[0], gy, poi.pt[1]);

      const ped1 = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.45, 3.4), mats.plazaStone);
      ped1.position.y = 0.22;
      sg.add(ped1);
      const ped2 = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.5, 2.0), mats.sandstone);
      ped2.position.y = 1.2;
      ped2.castShadow = true;
      sg.add(ped2);

      if (poi.name.includes('解放日报')) {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.6, 0.35), mats.redBrick);
        panel.position.y = 3.2;
        panel.rotation.y = 0.35;
        panel.castShadow = true;
        sg.add(panel);
      } else if (poi.name.includes('延大记忆') || poi.name.includes('开学典礼')) {
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.9, 2.8, 10), mats.bronze);
        body.position.y = 3.35;
        body.castShadow = true;
        sg.add(body);
        const halo = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.14, 8, 20), mats.goldSign);
        halo.position.y = 3.6;
        sg.add(halo);
      } else {
        const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 1.4, 10), mats.bronze);
        torso.position.y = 2.65;
        torso.castShadow = true;
        sg.add(torso);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 12), mats.bronze);
        head.position.y = 3.65;
        head.castShadow = true;
        sg.add(head);
      }
      g.add(sg);
    } else if (poi.kind === 'paifang') {
      // Real-photo Second Gate (二校门牌坊): three-bay stone & timber paifang with red "延安大学" plaque!
      const pg = new THREE.Group();
      pg.position.set(poi.pt[0], gy, poi.pt[1]);
      pg.rotation.y = Math.PI * 0.35;

      const base = new THREE.Mesh(new THREE.BoxGeometry(17.5, 0.7, 3.6), mats.plazaStone);
      base.position.y = 0.35;
      pg.add(base);

      for (const px of [-7.4, -3.2, 3.2, 7.4]) {
        const isInner = Math.abs(px) < 4;
        const h = isInner ? 8.2 : 6.6;
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.95, h, 0.95), mats.sandstone);
        col.position.set(px, h * 0.5 + 0.5, 0);
        col.castShadow = true;
        pg.add(col);
      }

      const mainBeam = new THREE.Mesh(new THREE.BoxGeometry(16.8, 0.9, 1.35), mats.sandstoneDark);
      mainBeam.position.set(0, 7.0, 0);
      mainBeam.castShadow = true;
      pg.add(mainBeam);

      const topBeam = new THREE.Mesh(new THREE.BoxGeometry(8.2, 1.1, 1.5), mats.sandstone);
      topBeam.position.set(0, 8.8, 0);
      topBeam.castShadow = true;
      pg.add(topBeam);

      const c = document.createElement('canvas');
      c.width = 256; c.height = 96;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#8b1e19';
      ctx.fillRect(0, 0, 256, 96);
      ctx.strokeStyle = '#f2cc6c';
      ctx.lineWidth = 5;
      ctx.strokeRect(5, 5, 246, 86);
      ctx.fillStyle = '#f8da84';
      ctx.font = 'bold 46px "Microsoft YaHei", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('延 安 大 学', 128, 50);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const plaqueMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4 });
      const plaque = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.6, 0.4), plaqueMat);
      plaque.position.set(0, 7.9, 0.72);
      pg.add(plaque);
      const plaqueBack = plaque.clone();
      plaqueBack.position.z = -0.72;
      plaqueBack.rotation.y = Math.PI;
      pg.add(plaqueBack);

      g.add(pg);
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

/**
 * Campus Shuttle Bus (校园小白车)
 */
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

  // 1. ALL 410 REAL OSM ROADS, SIDEWALKS & 3D STEPPED STAIRCASES!
  const roadGroup = new THREE.Group();
  roadGroup.name = 'Roads';
  const majorPathsForShuttles: Vec2[][] = [];

  for (const road of data.roads) {
    if (road.tunnel) continue;

    // Render all 37 real OSM stairways as actual 3D stepped granite staircases!
    if (road.type === 'steps') {
      roadGroup.add(buildSteppedStaircase(road.pts, Math.max(3.4, road.width), terrain, mats));
      continue;
    }

    const isMajor = road.type === 'primary' || road.type === 'secondary' || road.type === 'tertiary';
    const isVehicular = isMajor || road.type === 'residential' || road.type === 'unclassified' || road.type === 'service' || road.type === 'primary_link';
    const yOff = isMajor ? 0.36 : isVehicular ? 0.30 : 0.22;
    const mat = isMajor ? mats.asphaltMarked : isVehicular ? mats.asphalt : mats.footpath;

    // Flanking granite sidewalks underneath major arterial boulevards (公学北路, 轩辕大道, 北环路)!
    if (isMajor && !road.bridge) {
      const sidewalkGeo = buildRoadRibbonGeometry(road.pts, road.width + 5.0, terrain, yOff - 0.08, false);
      if (sidewalkGeo) {
        const sw = new THREE.Mesh(sidewalkGeo, mats.plazaStone);
        sw.receiveShadow = true;
        roadGroup.add(sw);
      }
    }

    const geo = buildRoadRibbonGeometry(road.pts, road.width, terrain, yOff, road.bridge);
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    roadGroup.add(mesh);

    if ((road.name === '公学北路' || road.name === '轩辕大道' || road.type === 'service' || road.type === 'residential') && road.pts.length >= 4) {
      const p0 = road.pts[0];
      if (Math.abs(p0[0]) < 600 && Math.abs(p0[1]) < 750) {
        majorPathsForShuttles.push(road.pts);
      }
    }
  }
  group.add(roadGroup);

  // 2. Hero Twin Landscaped Overpass Skybridges crossing 轩辕大道 (and southern bridge)!
  const bridgeGroup = new THREE.Group();
  for (const br of data.bridges) {
    bridgeGroup.add(buildHeroOverpassBridge(br, terrain, mats));
  }
  group.add(bridgeGroup);

  // 3. Pedestrian Plazas + Grand Stepped Red Star Promenade (East Gate -> Flagpole -> Library Steps!)
  const plazaGroup = new THREE.Group();
  for (const plaza of data.plazas) {
    const mesh = buildGroundSlab(plaza.ring, plaza.holes, terrain, 0.14, 0.35, mats.plazaStone, true);
    if (mesh) plazaGroup.add(mesh);
  }

  // Grand Ceremonial Granite Promenade connecting East Gate (x~508) seamlessly -> Central Plaza -> Library Terrace (x~336)!
  const promRing: Vec2[] = [
    [336, -4],
    [514, 10],
    [514, 66],
    [336, 50]
  ];
  const promMesh = buildGroundSlab(promRing, [], terrain, 0.18, 0.35, mats.plazaStone, true);
  if (promMesh) plazaGroup.add(promMesh);

  // Crisp white zebra crosswalk stripes right inside the East Gate threshold across the perimeter lane!
  const zebraMat = new THREE.MeshStandardMaterial({ color: '#f3f0e6', roughness: 0.75 });
  for (let z = 20; z <= 54; z += 3.2) {
    const gy = terrain.getHeight(484, z);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.12, 1.4), zebraMat);
    bar.position.set(484, gy + 0.38, z);
    plazaGroup.add(bar);
  }

  // Red-brick ceremonial centerline runner along Red Star Promenade
  const runnerRing: Vec2[] = [
    [346, 18],
    [496, 30],
    [496, 44],
    [346, 32]
  ];
  const runnerMesh = buildGroundSlab(runnerRing, [], terrain, 0.23, 0.2, mats.redBrick, true);
  if (runnerMesh) plazaGroup.add(runnerMesh);

  // Monumental Terrace Steps climbing from Front Plaza (Tier 1, 6.6m) up to Library Terrace (Tier 2, 12.0m) around x=362!
  const terraceStairs = buildSteppedStaircase([[380, 29], [348, 25]], 24, terrain, mats);
  plazaGroup.add(terraceStairs);

  // Iconic Red Star Emblem medallion on Central Plaza
  const starY = terrain.getHeight(426, 34) + 0.28;
  const starDisk = new THREE.Mesh(new THREE.CylinderGeometry(11.5, 11.8, 0.25, 32), mats.plazaStone);
  starDisk.position.set(426, starY, 34);
  starDisk.receiveShadow = true;
  plazaGroup.add(starDisk);
  const starRing = new THREE.Mesh(new THREE.RingGeometry(8.8, 10.6, 32), mats.redBrick);
  starRing.rotation.x = -Math.PI / 2;
  starRing.position.set(426, starY + 0.14, 34);
  plazaGroup.add(starRing);
  group.add(plazaGroup);

  // 4. Sports Facilities (400m Running Track, Football Pitches + Goalposts, Basketball Courts + Hoops, Bleachers)
  const sportsGroup = new THREE.Group();
  for (const sp of data.sports) {
    if (sp.kind === 'track') {
      const m = buildGroundSlab(sp.ring, sp.holes, terrain, 0.32, 0.6, mats.trackRed, false);
      if (m) sportsGroup.add(m);
      const gy = terrain.getHeight(sp.centroid[0], sp.centroid[1]);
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
      // Yellow-sandstone terrace retaining wall along East edge of elevated Stadium terrace!
      const retWall = new THREE.Mesh(new THREE.BoxGeometry(1.6, 7.2, 155), mats.sandstone);
      retWall.position.set(sp.centroid[0] + 68, gy - 3.2, sp.centroid[1]);
      retWall.castShadow = true;
      retWall.receiveShadow = true;
      sportsGroup.add(retWall);
    } else if (sp.kind === 'bleachers') {
      const m = buildGroundSlab(sp.ring, [], terrain, 1.3, 2.4, mats.sandstone, false);
      if (m) { m.castShadow = true; sportsGroup.add(m); }
    } else if (sp.sport === 'soccer' || sp.sport === 'futsal') {
      const m = buildGroundSlab(sp.ring, [], terrain, 0.38, 0.5, mats.turfGreen, false);
      if (m) sportsGroup.add(m);
    } else {
      const m = buildGroundSlab(sp.ring, [], terrain, 0.30, 0.4, mats.courtBlue, false);
      if (m) sportsGroup.add(m);
    }
  }
  group.add(sportsGroup);

  // 5. Gardens, Flowerbeds & Reflective Campus Pond (致知园景观湖!)
  const gardenMat = new THREE.MeshStandardMaterial({
    color: '#4c7b3c',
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
  // Iconic Zig-Zag Timber Boardwalk Bridge spanning directly across the real OSM Zhizhi Garden Pond (270, -354)!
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

  // 6. Yellow-Sandstone Terrace Retaining Walls & Hedges (with coping caps!)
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
      const h = isHedge ? 1.15 : 3.6;
      const angle = Math.atan2(-dz, dx);
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(len + 0.2, h, isHedge ? 0.9 : 0.78),
        isHedge ? hedgeMat : mats.sandstone
      );
      box.position.set(mx, gy + h * 0.5 - 1.1, mz);
      box.rotation.y = angle;
      box.castShadow = true;
      box.receiveShadow = true;
      group.add(box);

      if (!isHedge) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(len + 0.3, 0.28, 0.98), mats.sandstoneDark);
        cap.position.set(mx, gy + h - 0.98, mz);
        cap.rotation.y = angle;
        group.add(cap);
      }
    }
  }

  // Add major architectural terrace retaining walls flanking the sunken Xuanyuan Avenue embankments!
  for (const [rz, wallH] of [[-174, 6.2], [-226, 6.2]]) {
    const emWall = new THREE.Mesh(new THREE.BoxGeometry(330, wallH, 1.4), mats.sandstone);
    emWall.position.set(320, 9.8, rz);
    emWall.castShadow = true;
    emWall.receiveShadow = true;
    group.add(emWall);
    const emCap = new THREE.Mesh(new THREE.BoxGeometry(332, 0.4, 1.85), mats.sandstoneDark);
    emCap.position.set(320, 9.8 + wallH * 0.5 + 0.2, rz);
    group.add(emCap);
  }

  // 7. Campus Artworks, Second Gate Paifang, Historic Tank & Cannon
  group.add(buildCampusArtworks(data, terrain, mats));

  // 8. Instanced Multi-Cluster Realistic Campus Trees (1,600+ trees, 3 organic species!)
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
    // Red Star Promenade & Main Gate clear zone
    { minX: 330, maxX: 528, minZ: -10, maxZ: 74 },
    // Sunken Xuanyuan Avenue clear roadbed
    { minX: 80, maxX: 540, minZ: -228, maxZ: -172 },
    // Zhizhi Garden Pond clear zone
    { minX: 235, maxX: 312, minZ: -390, maxZ: -318 }
  ];

  // Collect road segments near campus to avoid trees spawning directly on major asphalt roadways
  const majorRoads = data.roads.filter(
    r => !r.tunnel && (r.type === 'primary' || r.type === 'secondary' || r.type === 'tertiary' || r.type === 'residential')
  );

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
    for (const r of majorRoads) {
      const minClearSq = (r.width * 0.5 + 2.4) ** 2;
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
      treePositions.push({ x: tx, y: terrain.getHeight(tx, tz), z: tz, scale: 1.05, species: Math.floor(rand() * 3) });
    }
  }

  // Avenue boulevard trees neatly flanking sidewalks inside/bordering campus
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
          if (!isTreeBlocked(tx, tz) && treePositions.length < 880) {
            treePositions.push({
              x: tx,
              y: terrain.getHeight(tx, tz),
              z: tz,
              scale: 0.85 + rand() * 0.38,
              species: road.name === '轩辕大道' ? 2 : Math.floor(rand() * 3)
            });
          }
        }
      }
    }
  }

  // Naturalistic campus parks, Green Cross Axis & Botanical Garden
  let attempts = 0;
  while (treePositions.length < 1600 && attempts < 7500) {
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
      scale: 0.72 + rand() * 0.62,
      species: Math.floor(rand() * 3)
    });
  }

  const count = treePositions.length;
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.32, 3.8, 6);
  trunkGeo.translate(0, 1.9, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#58412f', roughness: 0.95 });
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  trunkMesh.castShadow = true;
  trunkMesh.receiveShadow = true;

  const broadGeo = createBroadTreeCrownGeo();
  const pineGeo = createLayeredPineCrownGeo();

  const broadMat = new THREE.MeshStandardMaterial({ color: '#4c7a3e', roughness: 0.88 });
  const pineMat = new THREE.MeshStandardMaterial({ color: '#2d5733', roughness: 0.9 });
  const ginkgoMat = new THREE.MeshStandardMaterial({ color: '#d5a136', roughness: 0.84 });

  const s0List = treePositions.filter(t => t.species === 0);
  const s1List = treePositions.filter(t => t.species === 1);
  const s2List = treePositions.filter(t => t.species === 2);

  const mBroad = new THREE.InstancedMesh(broadGeo, broadMat, s0List.length);
  const mPine = new THREE.InstancedMesh(pineGeo, pineMat, s1List.length);
  const mGinkgo = new THREE.InstancedMesh(broadGeo, ginkgoMat, s2List.length);
  mBroad.castShadow = true; mBroad.receiveShadow = true;
  mPine.castShadow = true; mPine.receiveShadow = true;
  mGinkgo.castShadow = true; mGinkgo.receiveShadow = true;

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
      cVar.copy(base).offsetHSL((rand() - 0.5) * 0.03, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.08);
      inst.setColorAt(i, cVar);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }
  fillCanopy(mBroad, s0List, '#4f7f40');
  fillCanopy(mPine, s1List, '#305b34');
  fillCanopy(mGinkgo, s2List, '#d8a63c');

  group.add(trunkMesh, mBroad, mPine, mGinkgo);

  // 9. Instanced Campus Streetlights lining real roadways & plazas!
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

  const poleGeo = new THREE.CylinderGeometry(0.08, 0.14, 7.2, 6);
  poleGeo.translate(0, 3.6, 0);
  const bulbGeo = new THREE.SphereGeometry(0.32, 8, 8);
  bulbGeo.translate(0, 7.3, 0);
  const glowGeo = new THREE.CircleGeometry(4.0, 12);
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

  // 10. Animated Campus Shuttle Buses cruising along visible asphalt roads!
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
      const y = terrain.getHeight(x, z) + 0.36;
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
