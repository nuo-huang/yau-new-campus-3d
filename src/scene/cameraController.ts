import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CameraMode, LandmarkStop } from '../types/campus';
import type { TerrainSystem } from './terrain';
import { LANDMARK_STOPS } from './landmarks';

export interface CameraController {
  mode: CameraMode;
  controls: OrbitControls;
  setMode: (mode: CameraMode) => void;
  flyTo: (camPos: [number, number, number], targetPos: [number, number, number], duration?: number) => void;
  flyToLandmark: (stop: LandmarkStop) => void;
  walkAt: (x: number, z: number, lookAtX?: number, lookAtZ?: number) => void;
  update: (dt: number) => void;
}

export function createCameraController(
  camera: THREE.PerspectiveCamera,
  domElement: HTMLElement,
  terrain: TerrainSystem,
  onModeChange?: (mode: CameraMode) => void
): CameraController {
  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.maxPolarAngle = Math.PI * 0.485;
  controls.minDistance = 16;
  controls.maxDistance = 1450;
  controls.panSpeed = 1.1;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 1.15;

  let mode: CameraMode = 'orbit';

  // Smooth fly animation state
  let flyActive = false;
  let flyElapsed = 0;
  let flyDuration = 1.6;
  const flyStartPos = new THREE.Vector3();
  const flyEndPos = new THREE.Vector3();
  const flyStartTarget = new THREE.Vector3();
  const flyEndTarget = new THREE.Vector3();

  // First-person walk state
  let walkYaw = -Math.PI * 0.5;
  let walkPitch = 0.0;
  let isDraggingWalk = false;
  let lastMouseX = 0;
  let lastMouseY = 0;
  const keys = new Set<string>();

  // Cinematic auto-tour state
  let tourIndex = 1;
  let tourTimer = 0;

  window.addEventListener('keydown', e => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    keys.add(e.code);
  });
  window.addEventListener('keyup', e => {
    keys.delete(e.code);
  });

  domElement.addEventListener('pointerdown', e => {
    flyActive = false;
    if (mode === 'walk' && e.button === 0) {
      isDraggingWalk = true;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    }
  });
  window.addEventListener('pointerup', () => {
    isDraggingWalk = false;
  });
  window.addEventListener('pointermove', e => {
    if (mode === 'walk' && isDraggingWalk) {
      const dx = e.clientX - lastMouseX;
      const dy = e.clientY - lastMouseY;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      walkYaw -= dx * 0.0042;
      walkPitch = THREE.MathUtils.clamp(walkPitch - dy * 0.0036, -0.55, 0.75);
    }
  });

  function flyTo(camPos: [number, number, number], targetPos: [number, number, number], duration = 1.6) {
    if (mode === 'walk') setMode('orbit');
    flyStartPos.copy(camera.position);
    flyEndPos.set(camPos[0], camPos[1], camPos[2]);
    flyStartTarget.copy(controls.target);
    flyEndTarget.set(targetPos[0], targetPos[1], targetPos[2]);
    flyElapsed = 0;
    flyDuration = duration;
    flyActive = true;
  }

  function walkAt(x: number, z: number, lookAtX?: number, lookAtZ?: number) {
    setMode('walk');
    const gy = terrain.getHeight(x, z);
    camera.position.set(x, gy + 2.0, z);
    if (lookAtX !== undefined && lookAtZ !== undefined) {
      walkYaw = Math.atan2(lookAtX - x, lookAtZ - z) + Math.PI;
    }
    walkPitch = 0.04;
  }

  function setMode(next: CameraMode) {
    mode = next;
    flyActive = false;
    if (mode === 'orbit') {
      controls.enabled = true;
      // Put orbit target ahead of camera if coming from walk mode
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      if (camera.position.y < terrain.getHeight(camera.position.x, camera.position.z) + 12) {
        camera.position.y += 28;
      }
      controls.target.copy(camera.position).add(fwd.multiplyScalar(80));
      controls.target.y = Math.max(0, terrain.getHeight(controls.target.x, controls.target.z) + 6);
    } else if (mode === 'walk') {
      controls.enabled = false;
      // Drop smoothly to eye level near current focus if high in the air
      const targetGround = terrain.getHeight(controls.target.x, controls.target.z);
      if (camera.position.y > targetGround + 22) {
        const wx = THREE.MathUtils.clamp(controls.target.x + 36, -540, 540);
        const wz = THREE.MathUtils.clamp(controls.target.z + 24, -740, 700);
        camera.position.set(wx, terrain.getHeight(wx, wz) + 2.0, wz);
        walkYaw = Math.atan2(controls.target.x - wx, controls.target.z - wz) + Math.PI;
      } else {
        const euler = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
        walkYaw = euler.y;
      }
      walkPitch = 0.04;
    } else if (mode === 'tour') {
      controls.enabled = false;
      tourTimer = 0;
      const stop = LANDMARK_STOPS[tourIndex];
      flyStartPos.copy(camera.position);
      flyEndPos.set(...stop.cameraPos);
      flyStartTarget.copy(controls.target);
      flyEndTarget.set(...stop.targetPos);
      flyElapsed = 0;
      flyDuration = 2.6;
      flyActive = true;
    }
    onModeChange?.(mode);
  }

  function flyToLandmark(stop: LandmarkStop) {
    if (mode === 'walk' && stop.walkPos) {
      walkAt(stop.walkPos[0], stop.walkPos[1], stop.targetPos[0], stop.targetPos[2]);
      return;
    }
    if (mode === 'tour') setMode('orbit');
    flyTo(stop.cameraPos, stop.targetPos, 1.7);
  }

  const moveVec = new THREE.Vector3();
  const rightVec = new THREE.Vector3();
  const fwdVec = new THREE.Vector3();

  function update(dt: number) {
    const safeDt = Math.min(dt, 0.1);

    if (mode === 'tour') {
      if (flyActive) {
        flyElapsed += safeDt;
        const t = THREE.MathUtils.clamp(flyElapsed / flyDuration, 0, 1);
        const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        camera.position.lerpVectors(flyStartPos, flyEndPos, ease);
        controls.target.lerpVectors(flyStartTarget, flyEndTarget, ease);
        camera.lookAt(controls.target);
        if (t >= 1) flyActive = false;
      } else {
        // Gentle orbital sweep around current landmark for 6.5s then fly to next
        tourTimer += safeDt;
        const offset = camera.position.clone().sub(controls.target);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), safeDt * 0.14);
        camera.position.copy(controls.target).add(offset);
        camera.lookAt(controls.target);
        if (tourTimer > 6.5) {
          tourTimer = 0;
          tourIndex = (tourIndex + 1) % LANDMARK_STOPS.length;
          const stop = LANDMARK_STOPS[tourIndex];
          flyStartPos.copy(camera.position);
          flyEndPos.set(...stop.cameraPos);
          flyStartTarget.copy(controls.target);
          flyEndTarget.set(...stop.targetPos);
          flyElapsed = 0;
          flyDuration = 2.8;
          flyActive = true;
        }
      }
      return;
    }

    if (mode === 'walk') {
      const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.4 : 1.0;
      const speed = 18 * sprint * safeDt;

      // Forward direction in XZ from yaw
      const sinY = Math.sin(walkYaw);
      const cosY = Math.cos(walkYaw);
      fwdVec.set(-sinY, 0, -cosY);
      rightVec.set(cosY, 0, -sinY);

      moveVec.set(0, 0, 0);
      if (keys.has('KeyW') || keys.has('ArrowUp')) moveVec.add(fwdVec);
      if (keys.has('KeyS') || keys.has('ArrowDown')) moveVec.sub(fwdVec);
      if (keys.has('KeyD') || keys.has('ArrowRight')) moveVec.add(rightVec);
      if (keys.has('KeyA') || keys.has('ArrowLeft')) moveVec.sub(rightVec);

      if (moveVec.lengthSq() > 0) {
        moveVec.normalize().multiplyScalar(speed);
        camera.position.x = THREE.MathUtils.clamp(camera.position.x + moveVec.x, -680, 680);
        camera.position.z = THREE.MathUtils.clamp(camera.position.z + moveVec.z, -840, 840);
      }

      // Smooth terrain-following eye height (2.0m above ground)
      const targetY = terrain.getHeight(camera.position.x, camera.position.z) + 2.0;
      camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetY, Math.min(1, safeDt * 12));

      camera.rotation.order = 'YXZ';
      camera.rotation.y = walkYaw;
      camera.rotation.x = walkPitch;
      camera.rotation.z = 0;
      return;
    }

    // Orbit mode
    if (flyActive) {
      flyElapsed += safeDt;
      const t = THREE.MathUtils.clamp(flyElapsed / flyDuration, 0, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      camera.position.lerpVectors(flyStartPos, flyEndPos, ease);
      controls.target.lerpVectors(flyStartTarget, flyEndTarget, ease);
      if (t >= 1) flyActive = false;
    } else if (keys.size > 0) {
      // WASD horizontal drone pan in Orbit mode!
      const panSpeed = Math.max(45, camera.position.y * 0.85) * safeDt;
      camera.getWorldDirection(fwdVec);
      fwdVec.y = 0;
      if (fwdVec.lengthSq() > 0.001) fwdVec.normalize();
      rightVec.crossVectors(fwdVec, new THREE.Vector3(0, 1, 0)).normalize();

      moveVec.set(0, 0, 0);
      if (keys.has('KeyW') || keys.has('ArrowUp')) moveVec.add(fwdVec);
      if (keys.has('KeyS') || keys.has('ArrowDown')) moveVec.sub(fwdVec);
      if (keys.has('KeyD') || keys.has('ArrowRight')) moveVec.add(rightVec);
      if (keys.has('KeyA') || keys.has('ArrowLeft')) moveVec.sub(rightVec);

      if (moveVec.lengthSq() > 0) {
        moveVec.normalize().multiplyScalar(panSpeed);
        camera.position.add(moveVec);
        controls.target.add(moveVec);
      }
    }

    // Prevent camera from dipping underground
    const groundY = terrain.getHeight(camera.position.x, camera.position.z);
    if (camera.position.y < groundY + 4) {
      camera.position.y = groundY + 4;
    }
    controls.update();
  }

  return {
    get mode() {
      return mode;
    },
    controls,
    setMode,
    flyTo,
    flyToLandmark,
    walkAt,
    update
  };
}
