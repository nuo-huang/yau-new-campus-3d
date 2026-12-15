import fs from 'node:fs';
import path from 'node:path';

const rawDir = path.resolve('C:/Users/19591/.gemini/antigravity/scratch/yau-new-campus-3d/scripts/raw');
const outDir = path.resolve('C:/Users/19591/.gemini/antigravity/scratch/yau-new-campus-3d/src/data');
fs.mkdirSync(outDir, { recursive: true });

const osm = JSON.parse(fs.readFileSync(path.join(rawDir, 'osm_raw.json'), 'utf8'));
const elevRaw = JSON.parse(fs.readFileSync(path.join(rawDir, 'elevation_raw.json'), 'utf8'));

// Local tangent plane projection centered on Yan'an University New Campus
const ORIGIN_LAT = 36.6380;
const ORIGIN_LON = 109.4685;
const METERS_PER_LAT = 111132;
const METERS_PER_LON = 111320 * Math.cos((ORIGIN_LAT * Math.PI) / 180);

function project(lat, lon) {
  return [
    +((lon - ORIGIN_LON) * METERS_PER_LON).toFixed(2),
    +(-(lat - ORIGIN_LAT) * METERS_PER_LAT).toFixed(2)
  ];
}

const nodeMap = new Map();
const wayMap = new Map();
const relations = [];

for (const el of osm.elements) {
  if (el.type === 'node') nodeMap.set(el.id, el);
  else if (el.type === 'way') wayMap.set(el.id, el);
  else if (el.type === 'relation') relations.push(el);
}

function wayToCoords(way) {
  if (!way || !way.nodes) return [];
  const pts = [];
  for (const nid of way.nodes) {
    const n = nodeMap.get(nid);
    if (n) pts.push(project(n.lat, n.lon));
  }
  return pts;
}

// Stitch OSM multipolygon ways into closed rings
function stitchWays(wayIds) {
  const chains = [];
  for (const wid of wayIds) {
    const w = wayMap.get(wid);
    if (!w || !w.nodes || w.nodes.length < 2) continue;
    chains.push([...w.nodes]);
  }
  const rings = [];
  while (chains.length > 0) {
    let curr = chains.shift();
    let changed = true;
    while (changed && curr[0] !== curr[curr.length - 1]) {
      changed = false;
      for (let i = 0; i < chains.length; i++) {
        const c = chains[i];
        if (curr[curr.length - 1] === c[0]) {
          curr = curr.concat(c.slice(1));
          chains.splice(i, 1);
          changed = true;
          break;
        } else if (curr[curr.length - 1] === c[c.length - 1]) {
          curr = curr.concat(c.slice(0, -1).reverse());
          chains.splice(i, 1);
          changed = true;
          break;
        } else if (curr[0] === c[c.length - 1]) {
          curr = c.concat(curr.slice(1));
          chains.splice(i, 1);
          changed = true;
          break;
        } else if (curr[0] === c[0]) {
          curr = c.slice(1).reverse().concat(curr);
          chains.splice(i, 1);
          changed = true;
          break;
        }
      }
    }
    const coords = curr.map(id => nodeMap.get(id)).filter(Boolean).map(n => project(n.lat, n.lon));
    if (coords.length >= 3) rings.push(coords);
  }
  return rings;
}

function getMultipolygonRings(rel) {
  const outerIds = rel.members.filter(m => m.type === 'way' && (m.role === 'outer' || m.role === '')).map(m => m.ref);
  const innerIds = rel.members.filter(m => m.type === 'way' && m.role === 'inner').map(m => m.ref);
  return {
    outers: stitchWays(outerIds),
    inners: stitchWays(innerIds)
  };
}

function polyCentroid(pts) {
  if (!pts.length) return [0, 0];
  let sx = 0, sz = 0;
  const n = (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) ? pts.length - 1 : pts.length;
  for (let i = 0; i < n; i++) { sx += pts[i][0]; sz += pts[i][1]; }
  return [+(sx / n).toFixed(2), +(sz / n).toFixed(2)];
}

function polyArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  }
  return Math.abs(a * 0.5);
}

function pointInPoly(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = ((yi > pt[1]) !== (yj > pt[1])) &&
      (pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi + 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function polyBounds(pts) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minZ, maxZ };
}

// 1. Campus boundary polygon
const campusWay = wayMap.get(1031045540);
const campusBoundary = wayToCoords(campusWay);
const campusBounds = polyBounds(campusBoundary);

function isInsideCampusArea(pt, margin = 120) {
  if (pointInPoly(pt, campusBoundary)) return true;
  // Also include immediate North/East campus perimeter (like Luxun Art Academy / Sports Center / Main Gate)
  return (
    pt[0] >= campusBounds.minX - margin &&
    pt[0] <= campusBounds.maxX + margin &&
    pt[1] >= campusBounds.minZ - margin &&
    pt[1] <= campusBounds.maxZ + margin
  );
}

// 2. Collect all building:part polygons first (ways + multipolygon relations)
const buildingParts = [];
const usedPartRelationWayIds = new Set();

for (const rel of relations) {
  if (rel.tags?.['building:part']) {
    const { outers, inners } = getMultipolygonRings(rel);
    for (const m of rel.members) if (m.type === 'way') usedPartRelationWayIds.add(m.ref);
    for (const outer of outers) {
      const c = polyCentroid(outer);
      if (!isInsideCampusArea(c, 150)) continue;
      buildingParts.push({
        id: 'r' + rel.id,
        ring: outer,
        holes: inners,
        centroid: c,
        levels: parseFloat(rel.tags['building:levels'] || '3'),
        minLevel: parseFloat(rel.tags['building:min_level'] || '0'),
        color: rel.tags['building:colour'] || null,
        material: rel.tags['building:material'] || null,
        roofColor: rel.tags['roof:colour'] || null,
        roofMaterial: rel.tags['roof:material'] || null,
        roofShape: rel.tags['roof:shape'] || null,
        partType: rel.tags['building:part'],
        name: rel.tags.name || null
      });
    }
  }
}

for (const w of wayMap.values()) {
  if (usedPartRelationWayIds.has(w.id)) continue;
  if (w.tags?.['building:part']) {
    const ring = wayToCoords(w);
    if (ring.length < 3) continue;
    const c = polyCentroid(ring);
    if (!isInsideCampusArea(c, 150)) continue;
    buildingParts.push({
      id: 'w' + w.id,
      ring,
      holes: [],
      centroid: c,
      levels: parseFloat(w.tags['building:levels'] || '3'),
      minLevel: parseFloat(w.tags['building:min_level'] || '0'),
      color: w.tags['building:colour'] || null,
      material: w.tags['building:material'] || null,
      roofColor: w.tags['roof:colour'] || null,
      roofMaterial: w.tags['roof:material'] || null,
      roofShape: w.tags['roof:shape'] || null,
      partType: w.tags['building:part'],
      name: w.tags.name || null
    });
  }
}

// 3. Collect all parent buildings (ways + multipolygon relations)
const buildings = [];
const usedBldgRelWayIds = new Set();

function classifyBuilding(tags, centroid, area, wayId) {
  const name = tags.name || '';
  const inCampus = pointInPoly(centroid, campusBoundary) ||
    (centroid[0] >= -620 && centroid[0] <= 560 && centroid[1] >= -790 && centroid[1] <= 760);

  if (wayId === 1441902256) return { heroType: 'museum', defaultLevels: 3, label: '校史馆', desc: '坐落于图书馆南侧，与图书馆、博物馆及文汇讲堂共同构成延安大学新城校区核心文化地标群，珍藏并展示延大80余年红色办学历程。' };
  if (wayId === 1452925881) return { heroType: 'grandstand', defaultLevels: 2, label: '田径场主席台（西看台）', desc: '标准400米塑胶田径场西侧主席台看台，中部设弧形银灰悬挑钢结构雨棚与播音指挥室，两侧为露天阶梯看台。' };
  if (wayId === 1452925880) return { heroType: 'grandstand', defaultLevels: 3, label: '体育学院（田径场东看台）', desc: '延安大学体育学院教学办公楼与标准田径场东看台一体化建筑，西侧为大型阶梯看台，东侧面向图书馆与博物馆并设台阶直达。' };
  if (name === '图书馆') return { heroType: 'library', defaultLevels: 6, label: '图书馆（新校区核心地标）', desc: '由清华大学建筑设计研究院设计，建筑面积约4.99万㎡，采用对称双翼退台窑洞造型、中央玻璃中庭与一层黄砂岩连续真圆拱长廊。' };
  if (name === '博物馆') return { heroType: 'museum', defaultLevels: 4, label: '博物馆 · 校史馆组团', desc: '与图书馆共同构成新校区核心文化地标群，展示延安大学80余年红色办学历史与陕北地域文化。' };
  if (name === '文汇讲堂') return { heroType: 'wenhui', defaultLevels: 3, label: '文汇讲堂（校史馆/报告厅）', desc: '新校区大型学术报告与红色文化讲堂，立面延续黄砂岩拱廊与现代砖石肌理。' };
  if (name === '延安大学体育中心') return { heroType: 'sports_center', defaultLevels: 5, label: '延安大学体育中心（十四运会场馆）', desc: '第十四届全国运动会乒乓球项目比赛主场馆，含乙级综合体育馆与标准游泳馆，土黄色大跨度拱形地标。' };
  if (name === '行政楼') return { heroType: 'admin', defaultLevels: 6, label: '行政办公楼', desc: '延安大学新城校区行政中枢，位于轩辕大道北侧核心轴线，庄重大气，面向校园景观湖。' };
  if (name === '信息大厦') return { heroType: 'info_tower', defaultLevels: 11, label: '信息大厦', desc: '11层双子塔结构与玻璃采光中庭，数学与计算机科学学院、网络信息中心与现代科研实验枢纽。' };
  if (name === '大学生活动中心') return { heroType: 'student_center', defaultLevels: 3, label: '大学生活动中心', desc: '党委学工部、学生社团活动、文艺排练与思政教育核心场馆，多层次退台与玻璃屋顶设计。' };
  if (name.includes('音乐楼') || name.includes('美术楼') || name.includes('鲁迅')) return { heroType: 'luxun_art', defaultLevels: 5, label: name, desc: '鲁迅艺术学院组团（含音乐楼、百海凝音乐厅、美术楼、鲁迅美术馆与露天台地剧场），传承红色鲁艺薪火。' };
  if (name.includes('教学楼')) return { heroType: 'teaching', defaultLevels: 5, label: name, desc: '新校区公共教学楼组团，采用一层黄砂岩拱券基座、退台式绿化屋顶花园与架空连廊设计。' };
  if (name.includes('学院') || name.includes('研究院') || name === 'A栋' || name === 'B栋') return { heroType: 'college', defaultLevels: 5, label: name, desc: '专业学院教学科研楼，融合陕北暖黄色劈开砖立面与现代学院庭院空间。' };
  if (name.includes('餐厅')) return { heroType: 'dining', defaultLevels: tags['building:levels'] ? parseFloat(tags['building:levels']) : 3, label: name, desc: '新城校区学生与教工现代化综合餐饮中心。' };
  if (name.includes('汇苑') || name.includes('文苑') || tags.building === 'dormitory') return { heroType: 'dorm', defaultLevels: 6, label: name || '学生公寓', desc: '新城校区现代化学生公寓组团，6层暖黄色砖石立面，配套生活广场与自助服务设施。' };
  if (name === '教工公寓') return { heroType: 'faculty_apt', defaultLevels: 11, label: '教工公寓', desc: '新城校区教职工住宅公寓。' };
  if (name.includes('智慧物流中心')) return { heroType: 'logistics', defaultLevels: 1, label: '智慧物流中心（菜鸟驿站）', desc: '校园综合快递与智慧物流服务中心。' };
  if (tags.building === 'grandstand') return { heroType: 'grandstand', defaultLevels: 2, label: '田径场看台', desc: '标准400米塑胶田径场与足球场东西两侧观赛看台。' };
  if (name === '书亭' || tags.shelter_type === 'gazebo') return { heroType: 'gazebo', defaultLevels: 1, label: name || '景观亭', desc: '校园园林休憩凉亭。' };
  if (tags.amenity === 'charging_station' || tags.bicycle_parking === 'shed' || tags.building === 'roof') return { heroType: 'shed', defaultLevels: 1, label: name || '风雨棚/车棚', desc: '校园非机动车充电停放棚。' };
  if (tags['building:material'] === 'sandstone' && tags['building:levels'] === '1') return { heroType: 'podium', defaultLevels: 1, label: '教学区黄砂岩拱券连廊基座', desc: '连接公共教学楼群的一层黄砂岩窑洞拱券基座与风雨连廊。' };

  if (!inCampus) {
    return { heroType: 'context', defaultLevels: tags['building:levels'] ? parseFloat(tags['building:levels']) : (area > 800 ? 6 : 4), label: name || '延安新区周边建筑', desc: '延安新区杨家岭片区周边城市建筑。' };
  }
  return { heroType: 'campus_other', defaultLevels: tags['building:levels'] ? parseFloat(tags['building:levels']) : 3, label: name || '校园配套建筑', desc: '延安大学新城校区配套建筑设施。' };
}

for (const rel of relations) {
  if (rel.tags?.building || rel.tags?.name === '政法与公共管理学院') {
    if (rel.tags?.['building:part']) continue;
    const { outers, inners } = getMultipolygonRings(rel);
    for (const m of rel.members) if (m.type === 'way') usedBldgRelWayIds.add(m.ref);
    for (const outer of outers) {
      const c = polyCentroid(outer);
      if (Math.abs(c[0]) > 1300 || Math.abs(c[1]) > 1300) continue;
      const area = polyArea(outer);
      const info = classifyBuilding(rel.tags, c, area, rel.id);
      buildings.push({
        id: 'r' + rel.id,
        name: rel.tags.name || info.label,
        rawName: rel.tags.name || '',
        heroType: info.heroType,
        desc: info.desc,
        ring: outer,
        holes: inners,
        centroid: c,
        area: +area.toFixed(1),
        levels: parseFloat(rel.tags['building:levels'] || String(info.defaultLevels)),
        color: rel.tags['building:colour'] || null,
        material: rel.tags['building:material'] || null,
        roofColor: rel.tags['roof:colour'] || null,
        roofMaterial: rel.tags['roof:material'] || null,
        roofShape: rel.tags['roof:shape'] || null,
        inCampus: info.heroType !== 'context',
        parts: []
      });
    }
  }
}

for (const w of wayMap.values()) {
  if (usedBldgRelWayIds.has(w.id)) continue;
  if (!w.tags?.building || w.tags?.['building:part']) continue;
  const ring = wayToCoords(w);
  if (ring.length < 3) continue;
  const c = polyCentroid(ring);
  if (Math.abs(c[0]) > 1300 || Math.abs(c[1]) > 1300) continue;
  const area = polyArea(ring);
  const info = classifyBuilding(w.tags, c, area, w.id);
  buildings.push({
    id: 'w' + w.id,
    name: w.tags.name || info.label,
    rawName: w.tags.name || (w.id === 1441902256 ? '校史馆' : w.id === 1452925880 ? '体育学院' : w.id === 1452925881 ? '田径场主席台（西看台）' : ''),
    heroType: info.heroType,
    desc: info.desc,
    ring,
    holes: [],
    centroid: c,
    area: +area.toFixed(1),
    levels: parseFloat(w.tags['building:levels'] || String(info.defaultLevels)),
    color: w.tags['building:colour'] || null,
    material: w.tags['building:material'] || null,
    roofColor: w.tags['roof:colour'] || null,
    roofMaterial: w.tags['roof:material'] || null,
    roofShape: w.tags['roof:shape'] || null,
    inCampus: info.heroType !== 'context',
    parts: []
  });
}

// 4. Attach building:parts to their parent buildings
const orphanParts = [];
for (const part of buildingParts) {
  let matched = null;
  for (const b of buildings) {
    if (pointInPoly(part.centroid, b.ring)) {
      matched = b;
      break;
    }
  }
  if (!matched) {
    // fallback: nearest building within 25m whose bbox contains or touches part
    let bestD = 25;
    for (const b of buildings) {
      const dx = b.centroid[0] - part.centroid[0];
      const dz = b.centroid[1] - part.centroid[1];
      const d = Math.hypot(dx, dz);
      if (d < bestD && b.inCampus) {
        bestD = d;
        matched = b;
      }
    }
  }
  if (matched) {
    matched.parts.push(part);
  } else {
    orphanParts.push(part);
  }
}

// 5. Extract roads, footways, steps, bridges
const roads = [];
const bridges = [];
for (const w of wayMap.values()) {
  if (!w.tags) continue;
  if (w.tags.man_made === 'bridge') {
    const ring = wayToCoords(w);
    if (ring.length >= 3) {
      const c = polyCentroid(ring);
      if (Math.abs(c[0]) <= 1200 && Math.abs(c[1]) <= 1200) {
        bridges.push({ id: 'w' + w.id, ring, centroid: c, layer: parseInt(w.tags.layer || '1', 10) });
      }
    }
    continue;
  }
  if (!w.tags.highway) continue;
  if (w.tags.area === 'yes') continue; // handled in plazas
  const pts = wayToCoords(w);
  if (pts.length < 2) continue;
  // check if any point within 1300m
  if (!pts.some(p => Math.abs(p[0]) <= 1300 && Math.abs(p[1]) <= 1300)) continue;
  const hw = w.tags.highway;
  const widthMap = {
    primary: 14,
    primary_link: 9,
    secondary: 12,
    tertiary: 10,
    unclassified: 7.5,
    residential: 6.5,
    service: 5.0,
    pedestrian: 5.5,
    cycleway: 3.0,
    footway: 2.6,
    steps: 3.2,
    path: 2.2
  };
  roads.push({
    id: 'w' + w.id,
    type: hw,
    footway: w.tags.footway || null,
    name: w.tags.name || '',
    width: widthMap[hw] || 4.0,
    bridge: w.tags.bridge === 'yes',
    tunnel: w.tags.tunnel === 'yes',
    pts
  });
}

// 6. Extract plazas (area=yes pedestrian ways + pedestrian multipolygon relations)
const plazas = [];
for (const rel of relations) {
  if (rel.tags?.highway === 'pedestrian') {
    const { outers, inners } = getMultipolygonRings(rel);
    for (const outer of outers) {
      const c = polyCentroid(outer);
      if (isInsideCampusArea(c, 160)) {
        plazas.push({ id: 'r' + rel.id, ring: outer, holes: inners, centroid: c });
      }
    }
  }
}
for (const w of wayMap.values()) {
  if (w.tags?.highway === 'pedestrian' && (w.tags.area === 'yes' || (w.nodes[0] === w.nodes[w.nodes.length - 1] && w.nodes.length >= 4))) {
    const ring = wayToCoords(w);
    if (ring.length >= 4) {
      const c = polyCentroid(ring);
      if (isInsideCampusArea(c, 160)) {
        plazas.push({ id: 'w' + w.id, ring, holes: [], centroid: c });
      }
    }
  }
}

// 7. Extract sports pitches, running track, bleachers
const sports = [];
for (const rel of relations) {
  if (rel.tags?.leisure === 'track') {
    const { outers, inners } = getMultipolygonRings(rel);
    for (const outer of outers) {
      sports.push({ id: 'r' + rel.id, kind: 'track', sport: 'running', ring: outer, holes: inners, centroid: polyCentroid(outer) });
    }
  }
}
for (const w of wayMap.values()) {
  if (w.tags?.leisure === 'pitch' || w.tags?.leisure === 'bleachers') {
    const ring = wayToCoords(w);
    if (ring.length < 3) continue;
    const c = polyCentroid(ring);
    if (Math.abs(c[0]) > 1200 || Math.abs(c[1]) > 1200) continue;
    sports.push({
      id: 'w' + w.id,
      kind: w.tags.leisure,
      sport: w.tags.sport || 'general',
      ring,
      holes: [],
      centroid: c
    });
  }
}

// 8. Extract gardens, green areas, water, retaining walls, hedges, fences
const greens = [];
const waters = [];
const walls = [];
for (const rel of relations) {
  if (rel.tags?.natural === 'water') {
    const { outers, inners } = getMultipolygonRings(rel);
    for (const outer of outers) {
      waters.push({ id: 'r' + rel.id, ring: outer, holes: inners, centroid: polyCentroid(outer) });
    }
  }
}
for (const w of wayMap.values()) {
  if (!w.tags) continue;
  if (w.tags.natural === 'water') {
    const ring = wayToCoords(w);
    if (ring.length >= 3) waters.push({ id: 'w' + w.id, ring, holes: [], centroid: polyCentroid(ring) });
  }
  if (w.tags.leisure === 'garden' || w.tags.landuse === 'flowerbed' || w.tags.landuse === 'grass') {
    const ring = wayToCoords(w);
    if (ring.length >= 3) {
      const c = polyCentroid(ring);
      if (Math.abs(c[0]) <= 1200 && Math.abs(c[1]) <= 1200) {
        greens.push({ id: 'w' + w.id, name: w.tags.name || '', kind: w.tags.leisure || w.tags.landuse, ring, centroid: c });
      }
    }
  }
  if (w.tags.barrier === 'retaining_wall' || w.tags.barrier === 'hedge') {
    const pts = wayToCoords(w);
    if (pts.length >= 2 && pts.some(p => isInsideCampusArea(p, 100))) {
      walls.push({ id: 'w' + w.id, kind: w.tags.barrier, pts });
    }
  }
}

// 9. Extract campus POIs: sculptures, flagpoles, gates, trees, benches, military exhibits
const pois = [];
const trees = [];
const benches = [];
for (const n of nodeMap.values()) {
  if (!n.tags) continue;
  const pt = project(n.lat, n.lon);
  if (!isInsideCampusArea(pt, 200)) continue;
  if (n.tags.natural === 'tree') {
    trees.push(pt);
  } else if (n.tags.amenity === 'bench') {
    benches.push(pt);
  } else if (n.tags.man_made === 'flagpole') {
    pois.push({ kind: 'flagpole', name: '国旗台', pt });
  } else if (n.tags.man_made === 'ceremonial_gate') {
    pois.push({ kind: 'paifang', name: '校园牌坊', pt });
  } else if (n.tags.tourism === 'artwork' || n.tags.historic === 'memorial') {
    pois.push({ kind: 'sculpture', name: n.tags.name || '校园雕塑', pt });
  } else if (n.tags.historic === 'tank' || n.tags.historic === 'cannon') {
    pois.push({ kind: n.tags.historic, name: n.tags.historic === 'tank' ? '功勋坦克展品' : '历史火炮展品', pt });
  } else if (n.id === 13743138691) {
    pois.push({ kind: 'main_gate', name: '延安大学新城校区正校门（东门）', pt });
  }
}
// Also check sculpture ways (like 解放日报)
for (const w of wayMap.values()) {
  if (w.tags?.tourism === 'artwork') {
    const ring = wayToCoords(w);
    if (ring.length >= 3) {
      pois.push({ kind: 'sculpture', name: w.tags.name || '校园雕塑', pt: polyCentroid(ring) });
    }
  }
}

// 10. Package DEM elevation grid in local metric coordinates
const elevGrid = {
  rows: elevRaw.rows,
  cols: elevRaw.cols,
  minX: +((elevRaw.minLon - ORIGIN_LON) * METERS_PER_LON).toFixed(1),
  maxX: +((elevRaw.maxLon - ORIGIN_LON) * METERS_PER_LON).toFixed(1),
  minZ: +(-(elevRaw.maxLat - ORIGIN_LAT) * METERS_PER_LAT).toFixed(1), // maxLat -> minZ (North)
  maxZ: +(-(elevRaw.minLat - ORIGIN_LAT) * METERS_PER_LAT).toFixed(1), // minLat -> maxZ (South)
  values: elevRaw.elevations.map(v => Math.round(v))
};

const output = {
  meta: {
    name: '延安大学新城校区',
    address: '陕西省延安市新区公学北路1号',
    originLat: ORIGIN_LAT,
    originLon: ORIGIN_LON,
    campusBounds
  },
  campusBoundary,
  buildings,
  orphanParts,
  roads,
  bridges,
  plazas,
  sports,
  greens,
  waters,
  walls,
  pois,
  trees,
  benches,
  elevGrid
};

const outPath = path.join(outDir, 'campus-data.json');
fs.writeFileSync(outPath, JSON.stringify(output));
const sizeKB = (fs.statSync(outPath).size / 1024).toFixed(1);

console.log(`Generated campus-data.json (${sizeKB} KB)`);
console.log({
  buildings: buildings.length,
  buildingsWithParts: buildings.filter(b => b.parts.length > 0).length,
  totalAttachedParts: buildings.reduce((a, b) => a + b.parts.length, 0),
  orphanParts: orphanParts.length,
  roads: roads.length,
  bridges: bridges.length,
  plazas: plazas.length,
  sports: sports.length,
  greens: greens.length,
  waters: waters.length,
  walls: walls.length,
  pois: pois.length,
  trees: trees.length,
  benches: benches.length
});
console.log('\n--- HERO / NAMED CAMPUS BUILDINGS ---');
for (const b of buildings.filter(x => x.inCampus && x.rawName)) {
  console.log(`  [${b.heroType.padEnd(14)}] ${b.name} | center=(${b.centroid[0]}, ${b.centroid[1]}) | levels=${b.levels} | parts=${b.parts.length} | area=${b.area}m²`);
}
