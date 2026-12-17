# three.js hero scene (with pmndrs/postprocessing)

Use 3D only for tech, gaming, creative and hardware kinds, or when the brief asks for it. One WebGL canvas per
screen. Food, local places and services get photographs, not 3D. Versions: three 0.187, postprocessing 6.39.

## When it is worth it

- A slowly turning abstract object in the brand colours behind or beside the hero headline (tech, AI).
- A product shown in 3D when the brief gives a model file (`.glb`): load it with `GLTFLoader`.
- A particle field or a wave surface that reacts to the pointer (creative, music, gaming).

Not worth it: a spinning cube as decoration, a scene that hides the headline, a scene on a phone that drops
frames. For a plain moving background, a ready-made shader effect from `effects/INDEX.md` is lighter.

## Recipe: object + bloom + grain, pointer parallax, scroll-linked turn

```js
// src/scene.js  (npm install three postprocessing)
import * as THREE from "three";
import { EffectComposer, RenderPass, EffectPass, BloomEffect, NoiseEffect, VignetteEffect,
  SMAAEffect, BlendFunction } from "postprocessing";

export function mountHeroScene(canvas, { color = "#7c5cff", accent = "#22d3ee" } = {}) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: "high-performance",
    antialias: false, stencil: false, depth: false, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0, 6);

  const mesh = new THREE.Mesh(
    new THREE.TorusKnotGeometry(1.1, 0.34, 220, 32),
    new THREE.MeshPhysicalMaterial({ color, roughness: 0.25, metalness: 0.6, clearcoat: 1,
      emissive: new THREE.Color(accent), emissiveIntensity: 0.15 }),
  );
  scene.add(mesh);
  scene.add(new THREE.AmbientLight(0xffffff, 0.4));
  const key = new THREE.DirectionalLight(0xffffff, 2.5); key.position.set(3, 4, 5); scene.add(key);
  const rim = new THREE.PointLight(accent, 30); rim.position.set(-4, -2, -2); scene.add(rim);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new EffectPass(camera,
    new BloomEffect({ intensity: 1.2, luminanceThreshold: 0.6, mipmapBlur: true }),
    new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: true }),
    new VignetteEffect({ darkness: 0.5 }),
    new SMAAEffect()));

  const pointer = { x: 0, y: 0 };
  addEventListener("pointermove", (e) => {
    pointer.x = e.clientX / innerWidth - 0.5; pointer.y = e.clientY / innerHeight - 0.5;
  });

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas); resize();

  let visible = true;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(canvas);

  const timer = new THREE.Timer();
  renderer.setAnimationLoop((t) => {
    if (!visible) return;                       // do not render off screen
    timer.update(t);
    const dt = timer.getDelta();
    if (!reduce) {
      mesh.rotation.y += dt * 0.25;
      mesh.rotation.x += (pointer.y * 0.6 - mesh.rotation.x) * 0.05;
      camera.position.x += (pointer.x * 1.2 - camera.position.x) * 0.05;
    }
    camera.lookAt(0, 0, 0);
    composer.render(dt);
  });
  return { mesh, dispose: () => { renderer.setAnimationLoop(null); composer.dispose(); renderer.dispose(); } };
}
```

Link it to scroll with GSAP: `gsap.to(scene.mesh.rotation, { z: Math.PI, ease: "none", scrollTrigger: {
trigger: ".hero", start: "top top", end: "bottom top", scrub: true } })`.

## Rules

- The canvas sits behind or beside the text (`position: absolute; inset: 0; z-index: 0`), the text has a
  scrim or enough contrast. The headline must stay readable at every frame.
- Give the canvas a CSS background in the brand colour, so the hero is never empty while WebGL loads or when
  it fails (`try { mountHeroScene(...) } catch { canvas.remove(); }`).
- Phones: lower the pixel ratio to 1.5 and the geometry detail, or show a still image instead under 768 px.
- Reduced motion: render one still frame (the recipe skips rotation).
- Lazy-load the scene: `import("./scene.js")` after the hero text has entered.
- Load a `.glb` with `import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"`. Compress large models
  (Draco or Meshopt) or do not use them; a hero model should be under about 3 MB.
- Postprocessing: keep `renderer.toneMapping` at its default (`NoToneMapping`); add a `ToneMappingEffect` in
  the `EffectPass` if you need tone mapping. Merge effects into ONE `EffectPass`.
