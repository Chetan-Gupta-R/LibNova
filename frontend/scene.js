import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

export function createScene(canvas) {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0.2, 8);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.055;
  controls.enablePan = false;
  controls.minDistance = 5;
  controls.maxDistance = 12;
  controls.autoRotate = !reducedMotion;
  controls.autoRotateSpeed = 0.35;

  const group = new THREE.Group();
  scene.add(group);

  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.18, 2),
    new THREE.MeshPhysicalMaterial({
      color: 0x6366f1,
      emissive: 0x1a1c54,
      emissiveIntensity: 0.55,
      metalness: 0.38,
      roughness: 0.16,
      transmission: 0.12,
      clearcoat: 1,
      clearcoatRoughness: 0.12,
    }),
  );
  group.add(core);

  const shell = new THREE.Mesh(
    new THREE.TorusKnotGeometry(1.72, 0.055, 180, 10),
    new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.48,
    }),
  );
  shell.rotation.x = 0.35;
  group.add(shell);

  const nodes = new THREE.Group();
  for (let i = 0; i < 34; i++) {
    const angle = i * 2.399;
    const radius = 2.35 + (i % 5) * 0.11;
    const node = new THREE.Mesh(
      new THREE.SphereGeometry(i % 7 === 0 ? 0.045 : 0.028, 10, 10),
      new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0x00f0ff : 0x9ca0ff,
        transparent: true,
        opacity: 0.72,
      }),
    );
    node.position.set(
      Math.cos(angle) * radius,
      Math.sin(angle * 1.21) * 1.55,
      Math.sin(angle) * 1.25,
    );
    nodes.add(node);
  }
  group.add(nodes);

  scene.add(new THREE.HemisphereLight(0xdedfff, 0x080810, 1.8));
  const key = new THREE.DirectionalLight(0x8ea7ff, 3.4);
  key.position.set(4, 5, 6);
  scene.add(key);
  const rim = new THREE.PointLight(0x00f0ff, 24, 12);
  rim.position.set(-4, -1, 4);
  scene.add(rim);

  let status = "idle";
  let requestPulse = 0;
  let successPulse = 0;
  let errorPulse = 0;
  let cursorX = 0;
  let cursorY = 0;

  window.addEventListener("pointermove", (event) => {
    if (reducedMotion) return;
    cursorX = (event.clientX / innerWidth - 0.5) * 0.18;
    cursorY = (event.clientY / innerHeight - 0.5) * 0.12;
  });

  window.addEventListener("libnova-request-state", (event) => {
    status = event.detail;
    if (status === "loading") requestPulse = 1;
    if (status === "success") successPulse = 1;
    if (status === "error") errorPulse = 1;
  });

  function resize() {
    const width = innerWidth;
    const height = innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  resize();
  addEventListener("resize", resize);

  let running = true;
  document.addEventListener("visibilitychange", () => {
    running = !document.hidden;
  });

  const clock = new THREE.Clock();
  let frameId;
  function animate() {
    frameId = requestAnimationFrame(animate);
    if (!running) return;

    const elapsed = clock.getElapsedTime();
    requestPulse = Math.max(0, requestPulse - 0.018);
    successPulse = Math.max(0, successPulse - 0.025);
    errorPulse = Math.max(0, errorPulse - 0.03);

    const activeSpeed = status === "loading" ? 2.5 : 1;
    core.rotation.y += 0.0025 * activeSpeed;
    core.rotation.x = THREE.MathUtils.lerp(core.rotation.x, cursorY, 0.025);
    shell.rotation.z = elapsed * 0.09;
    nodes.rotation.y = elapsed * 0.055;
    group.rotation.y = THREE.MathUtils.lerp(group.rotation.y, cursorX, 0.025);

    if (errorPulse > 0) {
      core.material.emissive.setHex(0x7a321e);
      core.material.emissiveIntensity = 0.8 + errorPulse;
    } else if (successPulse > 0) {
      core.material.emissive.setHex(0x005d66);
      core.material.emissiveIntensity = 0.7 + successPulse;
    } else if (requestPulse > 0) {
      core.material.emissive.setHex(0x3137c7);
      core.material.emissiveIntensity = 0.8 + requestPulse * 0.8;
    } else {
      core.material.emissive.setHex(0x1a1c54);
      core.material.emissiveIntensity = 0.55;
    }

    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  return {
    setView(view) {
      const presets = {
        overview: [0, 0.2, 8],
        catalog: [-2.8, 0.6, 7],
        members: [2.8, 0.4, 7],
        circulation: [-1.5, -0.8, 6.5],
        reservations: [1.8, -0.4, 6.8],
        activity: [0, 1.2, 6.4],
      };
      const position = presets[view] || presets.overview;
      const target = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
      const start = performance.now();
      const duration = reducedMotion ? 1 : 850;

      function move(now) {
        const progress = Math.min((now - start) / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        camera.position.set(
          THREE.MathUtils.lerp(target.x, position[0], eased),
          THREE.MathUtils.lerp(target.y, position[1], eased),
          THREE.MathUtils.lerp(target.z, position[2], eased),
        );
        if (progress < 1) requestAnimationFrame(move);
      }
      requestAnimationFrame(move);
    },
    destroy() {
      cancelAnimationFrame(frameId);
      removeEventListener("resize", resize);
      controls.dispose();
      renderer.dispose();
    },
  };
}
