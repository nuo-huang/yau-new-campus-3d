import * as THREE from 'three';
import type { TimePreset } from '../types/campus';
import type { MaterialPalette } from './textures';

export interface AtmosphereSystem {
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  skyMesh: THREE.Mesh;
  stars: THREE.Points;
  nightFactor: number;
  hour: number;
  setHour: (hour: number) => void;
  setPreset: (preset: TimePreset) => void;
  setShadowQuality: (size: number) => void;
}

const SKY_VERT = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uTopColor;
uniform vec3 uHorizonColor;
uniform vec3 uGroundColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunStrength;
varying vec3 vWorldPos;

void main() {
  vec3 dir = normalize(vWorldPos);
  float h = dir.y;

  vec3 col;
  if (h >= 0.0) {
    float t = pow(clamp(h, 0.0, 1.0), 0.52);
    col = mix(uHorizonColor, uTopColor, t);
  } else {
    float t = clamp(-h * 4.5, 0.0, 1.0);
    col = mix(uHorizonColor, uGroundColor, t);
  }

  // Sun disc + warm atmospheric Mie scattering halo
  float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
  float halo = pow(sunDot, 12.0) * 0.42 * uSunStrength;
  float disc = smoothstep(0.9985, 0.9996, sunDot) * 2.2 * uSunStrength;
  col += uSunColor * (halo + disc);

  gl_FragColor = vec4(col, 1.0);
}
`;

export function createAtmosphereSystem(
  scene: THREE.Scene,
  mats: MaterialPalette,
  nightLights: THREE.PointLight[]
): AtmosphereSystem {
  // Exponential atmospheric perspective fog
  const fog = new THREE.FogExp2('#d8ccb8', 0.00042);
  scene.fog = fog;

  // Procedural Sky Dome
  const skyUniforms = {
    uTopColor: { value: new THREE.Color('#3b73b5') },
    uHorizonColor: { value: new THREE.Color('#dfd5c3') },
    uGroundColor: { value: new THREE.Color('#8e7a5a') },
    uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.4).normalize() },
    uSunColor: { value: new THREE.Color('#fff1d4') },
    uSunStrength: { value: 1.0 }
  };

  const skyGeo = new THREE.SphereGeometry(2800, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  scene.add(skyMesh);

  // Starfield for Night Mode
  const starCount = 1200;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(0.12 + Math.random() * 0.88);
    const r = 2400;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({
    color: '#fff8e8',
    size: 4.5,
    transparent: true,
    opacity: 0.0,
    depthWrite: false
  });
  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);

  // Directional Sun/Moon Light with crisp campus-wide shadow frustum
  const sunLight = new THREE.DirectionalLight('#fff4dc', 2.4);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 100;
  sunLight.shadow.camera.far = 2400;
  const d = 820;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Warm Loess ground bounce + Sky hemisphere ambient light
  const hemiLight = new THREE.HemisphereLight('#a8c8f0', '#b89462', 0.85);
  scene.add(hemiLight);

  const system: AtmosphereSystem = {
    sunLight,
    hemiLight,
    skyMesh,
    stars,
    nightFactor: 0,
    hour: 16.5,
    setHour(hour: number) {
      const h = ((hour % 24) + 24) % 24;
      system.hour = h;

      // Solar elevation angle: sunrise ~6:00, zenith ~12:30, sunset ~18:45
      const sunAngle = ((h - 6.0) / 12.5) * Math.PI;
      const elev = Math.sin(sunAngle); // [-1, 1]
      const azim = (h / 24) * Math.PI * 2 - Math.PI * 0.45;

      const sunDir = new THREE.Vector3(
        Math.cos(azim) * Math.max(0.25, Math.cos(Math.max(0, elev) * 1.15)),
        Math.max(0.08, elev),
        Math.sin(azim) * 0.72
      ).normalize();

      // Night factor smoothly transitions between golden hour and deep night
      const nightFactor = THREE.MathUtils.clamp(1 - (elev + 0.12) / 0.35, 0, 1);
      const goldenFactor = THREE.MathUtils.clamp(1 - Math.abs(elev - 0.14) / 0.24, 0, 1);
      system.nightFactor = nightFactor;

      // Position directional light (sun during day, cool moonlight at night)
      const lightDir = elev > -0.05 ? sunDir : new THREE.Vector3(-0.4, 0.65, -0.5).normalize();
      sunLight.position.copy(lightDir).multiplyScalar(1100);
      sunLight.target.position.set(100, 0, -50);
      sunLight.target.updateMatrixWorld();

      // Interpolate rich sky palette
      const topDay = new THREE.Color('#2d69b8');
      const topGolden = new THREE.Color('#304b7a');
      const topNight = new THREE.Color('#09101f');

      const horDay = new THREE.Color('#dcd4c4');
      const horGolden = new THREE.Color('#eb9a5a');
      const horNight = new THREE.Color('#18243b');

      const topCol = topDay.clone().lerp(topGolden, goldenFactor * 0.75).lerp(topNight, nightFactor);
      const horCol = horDay.clone().lerp(horGolden, goldenFactor * 0.92).lerp(horNight, nightFactor);
      const gndCol = new THREE.Color('#9c815c').lerp(new THREE.Color('#121824'), nightFactor);

      skyUniforms.uTopColor.value.copy(topCol);
      skyUniforms.uHorizonColor.value.copy(horCol);
      skyUniforms.uGroundColor.value.copy(gndCol);
      skyUniforms.uSunDir.value.copy(sunDir);
      skyUniforms.uSunColor.value
        .set('#fff6e0')
        .lerp(new THREE.Color('#ff8e3c'), goldenFactor);
      skyUniforms.uSunStrength.value = 1 - nightFactor * 0.95;

      // Fog matches horizon seamlessly
      fog.color.copy(horCol);
      fog.density = 0.00038 + goldenFactor * 0.00012 + nightFactor * 0.00008;

      // Directional & hemisphere intensities
      const sunColor = new THREE.Color('#fff5e0')
        .lerp(new THREE.Color('#ff9d52'), goldenFactor * 0.85)
        .lerp(new THREE.Color('#6f96d6'), nightFactor);
      sunLight.color.copy(sunColor);
      sunLight.intensity = THREE.MathUtils.lerp(2.55, 0.72, nightFactor) - goldenFactor * 0.3;

      hemiLight.color.copy(new THREE.Color('#a8cbf5').lerp(new THREE.Color('#3b5588'), nightFactor));
      hemiLight.groundColor.copy(new THREE.Color('#bd9462').lerp(new THREE.Color('#2d3345'), nightFactor));
      hemiLight.intensity = THREE.MathUtils.lerp(0.92, 0.52, nightFactor);

      // Stars & Building/Landmark Night Illumination
      starMat.opacity = THREE.MathUtils.clamp((nightFactor - 0.35) / 0.65, 0, 0.92);
      mats.setNightIntensity(nightFactor);
      for (const pl of nightLights) {
        pl.intensity = nightFactor * 36;
      }
    },
    setPreset(preset: TimePreset) {
      const map: Record<TimePreset, number> = {
        dawn: 6.7,
        noon: 13.0,
        sunset: 17.8,
        night: 21.5
      };
      system.setHour(map[preset]);
    },
    setShadowQuality(size: number) {
      if (size <= 0) {
        sunLight.castShadow = false;
      } else {
        sunLight.castShadow = true;
        sunLight.shadow.mapSize.set(size, size);
        if (sunLight.shadow.map) {
          sunLight.shadow.map.dispose();
          sunLight.shadow.map = null;
        }
      }
    }
  };

  // Start on breathtaking Yan'an Golden Afternoon Light!
  system.setHour(16.6);
  return system;
}
