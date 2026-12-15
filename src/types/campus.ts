export type Vec2 = [number, number];

export type HeroType =
  | 'library'
  | 'museum'
  | 'wenhui'
  | 'sports_center'
  | 'admin'
  | 'info_tower'
  | 'student_center'
  | 'luxun_art'
  | 'teaching'
  | 'college'
  | 'dining'
  | 'dorm'
  | 'faculty_apt'
  | 'logistics'
  | 'grandstand'
  | 'gazebo'
  | 'shed'
  | 'podium'
  | 'campus_other'
  | 'context';

export interface BuildingPartData {
  id: string;
  ring: Vec2[];
  holes: Vec2[][];
  centroid: Vec2;
  levels: number;
  minLevel: number;
  color: string | null;
  material: string | null;
  roofColor: string | null;
  roofMaterial: string | null;
  roofShape: string | null;
  partType: string;
  name: string | null;
}

export interface BuildingData {
  id: string;
  name: string;
  rawName: string;
  heroType: HeroType;
  desc: string;
  ring: Vec2[];
  holes: Vec2[][];
  centroid: Vec2;
  area: number;
  levels: number;
  color: string | null;
  material: string | null;
  roofColor: string | null;
  roofMaterial: string | null;
  roofShape: string | null;
  inCampus: boolean;
  parts: BuildingPartData[];
}

export interface RoadData {
  id: string;
  type: string;
  footway?: string | null;
  name: string;
  width: number;
  bridge: boolean;
  tunnel: boolean;
  pts: Vec2[];
}

export interface BridgeData {
  id: string;
  ring: Vec2[];
  centroid: Vec2;
  layer: number;
}

export interface PlazaData {
  id: string;
  ring: Vec2[];
  holes: Vec2[][];
  centroid: Vec2;
}

export interface SportData {
  id: string;
  kind: string;
  sport: string;
  ring: Vec2[];
  holes: Vec2[][];
  centroid: Vec2;
}

export interface GreenData {
  id: string;
  name: string;
  kind: string;
  ring: Vec2[];
  centroid: Vec2;
}

export interface WaterData {
  id: string;
  ring: Vec2[];
  holes: Vec2[][];
  centroid: Vec2;
}

export interface WallData {
  id: string;
  kind: string;
  pts: Vec2[];
}

export interface PoiData {
  kind: string;
  name: string;
  pt: Vec2;
}

export interface ElevGridData {
  rows: number;
  cols: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  values: number[];
}

export interface CampusData {
  meta: {
    name: string;
    address: string;
    originLat: number;
    originLon: number;
    campusBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  };
  campusBoundary: Vec2[];
  buildings: BuildingData[];
  orphanParts: BuildingPartData[];
  roads: RoadData[];
  bridges: BridgeData[];
  plazas: PlazaData[];
  sports: SportData[];
  greens: GreenData[];
  waters: WaterData[];
  walls: WallData[];
  pois: PoiData[];
  trees: Vec2[];
  benches: Vec2[];
  elevGrid: ElevGridData;
}

export type TimePreset = 'dawn' | 'noon' | 'sunset' | 'night';
export type CameraMode = 'orbit' | 'walk' | 'tour';
export type QualityPreset = 'low' | 'medium' | 'high';

export interface LandmarkStop {
  id: string;
  name: string;
  subtitle: string;
  zone: string;
  cameraPos: [number, number, number];
  targetPos: [number, number, number];
  walkPos?: [number, number];
  desc: string;
}
