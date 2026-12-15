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

/**
 * Crisp Yan'an Plateau Blue Sky with procedural soft cumulus white clouds (Photos 1 & 2!)
 */
const SKY_FRAG = /* glsl */ `
uniform vec3 uTopColor;
uniform vec3 uHorizonColor;
uniform vec3 uGroundColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunStrength;
uniform float uCloudAlpha;
varying vec3 vWorldPos;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.05;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vWorldPos);
  float h = dir.y;

  vec3 col;
  if (h >= 0.0) {
    float t = pow(clamp(h, 0.0, 1.0), 0.55);
    col = mix(uHorizonColor, uTopColor, t);
    // Soft bright white cumulus clouds on the upper hemisphere
    if (h > 0.04 && uCloudAlpha > 0.01) {
      vec2 uv = dir.xz / (h + 0.22) * 1.45;
      float n = fbm(uv + vec2(1.7, 3.1));
      float cloud = smoothstep(0.50, 0.78, n) * smoothstep(0.04, 0.24, h);
      vec3 cloudCol = mix(vec3(0.96, 0.97, 0.99), uSunColor, 0.25);
      col = mix(col, cloudCol, cloud * 0.72 * uCloudAlpha);
    }
  } else {
    float t = clamp(-h * 4.5, 0.0, 1.0);
    col = mix(uHorizonColor, uGroundColor, t);
  }

  float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
  float halo = pow(sunDot, 14.0) * 0.36 * uSunStrength;
  float disc = smoothstep(0.9985, 0.9996, sunDot) * 2.1 * uSunStrength;
  col += uSunColor * (halo + disc);

  gl_FragColor = vec4(col, 1.0);
}
`;

export function createAtmosphereSystem(
  scene: THREE.Scene,
  mats: MaterialPalette,
  nightLights: THREE.PointLight[]
): AtmosphereSystem {
  const fog = new THREE.FogExp2('#c8d8e8', 0.00032);
  scene.fog = fog;

  const skyUniforms = {
    uTopColor: { value: new THREE.Color('#1d63c4') },
    uHorizonColor: { value: new THREE.Color('#bad6f0') },
    uGroundColor: { value: new THREE.Color('#7a8a68') },
    uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.4).normalize() },
    uSunColor: { value: new THREE.Color('#fff5dc') },
    uSunStrength: { value: 1.0 },
    uCloudAlpha: { value: 0.9 }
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

  const sunLight = new THREE.DirectionalLight('#fff6e4', 2.6);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 100;
  sunLight.shadow.camera.far = 2400;
  const d = 820;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.035;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight('#b2d4fa', '#928c6e', 0.72);
  scene.add(hemiLight);

  const system: AtmosphereSystem = {
    sunLight,
    hemiLight,
    skyMesh,
    stars,
    nightFactor: 0,
    hour: 14.5,
    setHour(hour: number) {
      const h = ((hour % 24) + 24) % 24;
      system.hour = h;

      const sunAngle = ((h - 6.0) / 12.5) * Math.PI;
      const elev = Math.sin(sunAngle);
      const azim = (h / 24) * Math.PI * 2 - Math.PI * 0.42;

      const sunDir = new THREE.Vector3(
        Math.cos(azim) * Math.max(0.28, Math.cos(Math.max(0, elev) * 1.1)),
        Math.max(0.1, elev),
        Math.sin(azim) * 0.72
      ).normalize();

      const nightFactor = THREE.MathUtils.clamp(1 - (elev + 0.12) / 0.35, 0, 1);
      const goldenFactor = THREE.MathUtils.clamp(1 - Math.abs(elev - 0.15) / 0.24, 0, 1);
      system.nightFactor = nightFactor;

      const lightDir = elev > -0.05 ? sunDir : new THREE.Vector3(-0.4, 0.65, -0.5).normalize();
      sunLight.position.copy(lightDir).multiplyScalar(1100);
      sunLight.target.position.set(140, 10, -40);
      sunLight.target.updateMatrixWorld();

      // Brilliant Yan'an clear plateau azure sky (Photos 1 & 2) -> warm sunset -> starry night
      const topDay = new THREE.Color('#1d62c4');
      const topGolden = new THREE.Color('#2c4d84');
      const topNight = new THREE.Color('#09101f');

      const horDay = new THREE.Color('#bcd9f2');
      const horGolden = new THREE.Color('#eb9e5e');
      const horNight = new THREE.Color('#18243b');

      const topCol = topDay.clone().lerp(topGolden, goldenFactor * 0.72).lerp(topNight, nightFactor);
      const horCol = horDay.clone().lerp(horGolden, goldenFactor * 0.92).lerp(horNight, nightFactor);
      const gndCol = new THREE.Color('#7f8f6a').lerp(new THREE.Color('#121824'), nightFactor);

      skyUniforms.uTopColor.value.copy(topCol);
      skyUniforms.uHorizonColor.value.copy(horCol);
      skyUniforms.uGroundColor.value.copy(gndCol);
      skyUniforms.uSunDir.value.copy(sunDir);
      skyUniforms.uSunColor.value
        .set('#fff7e6')
        .lerp(new THREE.Color('#ff9140'), goldenFactor);
      skyUniforms.uSunStrength.value = 1 - nightFactor * 0.95;
      skyUniforms.uCloudAlpha.value = 1 - nightFactor * 0.92;

      fog.color.copy(horCol);
      fog.density = 0.00028 + goldenFactor * 0.00012 + nightFactor * 0.0001;

      const sunColor = new THREE.Color('#fff7e6')
        .lerp(new THREE.Color('#ff9d52'), goldenFactor * 0.85)
        .lerp(new THREE.Color('#6f96d6'), nightFactor);
      sunLight.color.copy(sunColor);
      sunLight.intensity = THREE.MathUtils.lerp(2.7, 0.7, nightFactor) - goldenFactor * 0.28;

      hemiLight.color.copy(new THREE.Color('#b6d6fa').lerp(new THREE.Color('#3b5588'), nightFactor));
      hemiLight.groundColor.copy(new THREE.Color('#9a8f6f').lerp(new THREE.Color('#2d3345'), nightFactor));
      hemiLight.intensity = THREE.MathUtils.lerp(0.72, 0.48, nightFactor);

      starMat.opacity = THREE.MathUtils.clamp((nightFactor - 0.35) / 0.65, 0, 0.92);
      mats.setNightIntensity(nightFactor);
      for (const pl of nightLights) {
        pl.intensity = nightFactor * 36;
      }
    },
    setPreset(preset: TimePreset) {
      const map: Record<TimePreset, number> = {
        dawn: 6.8,
        noon: 13.8,
        sunset: 17.6,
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

  // Start on crisp bright Yan'an afternoon sunlight (matching Photos 1-7!)
  system.setHour(14.4);
  return system;
}
