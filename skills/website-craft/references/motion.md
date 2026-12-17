# Motion recipes

Versions checked on 2026-12-17: gsap 3.15, lenis 1.3, motion 15, animejs 5.1, lottie-web 5.13.
Every recipe keeps content visible without JavaScript and does nothing under reduced motion.

## 1. Base setup (GSAP + ScrollTrigger + SplitText + optional Lenis)

```js
// src/motion.js
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import Lenis from "lenis";            // optional: smooth scroll (npm install lenis)
import "lenis/dist/lenis.css";

gsap.registerPlugin(ScrollTrigger, SplitText);
document.documentElement.classList.add("js"); // CSS may hide [data-reveal] only under .js

const mm = gsap.matchMedia();
mm.add(
  { motion: "(prefers-reduced-motion: no-preference)", reduce: "(prefers-reduced-motion: reduce)" },
  (ctx) => {
    if (ctx.conditions.reduce) {
      gsap.set("[data-reveal], [data-hero] > *", { autoAlpha: 1, clearProps: "transform" });
      return;
    }
    const lenis = new Lenis();
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    heroEntrance();
    scrollReveals();
    return () => { gsap.ticker.remove(tick); lenis.destroy(); }; // runs when the query stops matching
  },
);
```

Call every recipe below from inside the `motion` branch, so nothing moves or pins under reduced motion (in the
`reduce` branch set counters to their end value). Tested on 2026-12-17: a Vite build of these recipes runs in
headless Chromium with no console errors.
CSS: `.js [data-reveal] { visibility: hidden; }` (GSAP `autoAlpha` sets it back). Load fonts before you
split text: `document.fonts.ready.then(...)`.

## 2. Hero entrance

```js
function heroEntrance() {
  const split = SplitText.create("[data-hero] h1", { type: "lines,words", mask: "lines" });
  gsap.timeline({ defaults: { ease: "expo.out", duration: 1.1 } })
    .from(split.words, { yPercent: 110, stagger: 0.06 })
    .from("[data-hero] .lede", { y: 24, autoAlpha: 0, duration: 0.8 }, "-=0.7")
    .from("[data-hero] .actions > *", { y: 16, autoAlpha: 0, stagger: 0.08, duration: 0.6 }, "-=0.5")
    .from("[data-hero] .visual", { scale: 1.06, autoAlpha: 0, duration: 1.4 }, 0.2);
}
```

## 3. Scroll reveals (batched)

```js
function scrollReveals() {
  gsap.set("[data-reveal]", { y: 40, autoAlpha: 0 });
  ScrollTrigger.batch("[data-reveal]", {
    start: "top 85%",
    once: true,
    onEnter: (els) => gsap.to(els, { y: 0, autoAlpha: 1, duration: 0.9, ease: "power3.out", stagger: 0.08 }),
  });
  // Image wipe: the frame clips, the image settles.
  gsap.utils.toArray(".reveal-img").forEach((frame) => {
    gsap.timeline({ scrollTrigger: { trigger: frame, start: "top 80%", once: true } })
      .from(frame, { clipPath: "inset(100% 0 0 0)", duration: 1.1, ease: "power4.inOut" })
      .from(frame.querySelector("img"), { scale: 1.15, duration: 1.4, ease: "power3.out" }, 0);
  });
}
```

## 4. Big moments (pick one or two)

Pinned steps (scrub through 3-4 panels while the section stays on screen):
```js
const steps = gsap.utils.toArray(".pin-steps .step");
gsap.timeline({ scrollTrigger: { trigger: ".pin-steps", start: "top top", end: `+=${steps.length * 100}%`,
  pin: true, scrub: 0.6 } })
  .from(steps.slice(1), { yPercent: 100, autoAlpha: 0, stagger: 1 });
```

Horizontal gallery:
```js
const track = document.querySelector(".h-track");
gsap.to(track, { x: () => -(track.scrollWidth - innerWidth), ease: "none",
  scrollTrigger: { trigger: ".h-gallery", pin: true, scrub: 1, end: () => `+=${track.scrollWidth}`,
  invalidateOnRefresh: true } });
```

Word highlight (a statement lights up word by word):
```js
const words = SplitText.create(".statement", { type: "words" }).words;
gsap.fromTo(words, { opacity: 0.15 }, { opacity: 1, stagger: 0.1, ease: "none",
  scrollTrigger: { trigger: ".statement", start: "top 70%", end: "bottom 40%", scrub: true } });
```

Parallax layers: `gsap.to(".layer-back", { yPercent: -20, ease: "none", scrollTrigger: { trigger: ".hero",
scrub: true } })` (use a different value per layer, only `yPercent`).

Count-up (real numbers only):
```js
document.querySelectorAll("[data-count]").forEach((el) => {
  const end = Number(el.dataset.count); const o = { v: 0 };
  gsap.to(o, { v: end, duration: 1.6, ease: "power2.out", snap: { v: 1 },
    scrollTrigger: { trigger: el, start: "top 85%", once: true },
    onUpdate: () => (el.textContent = o.v.toLocaleString()) });
});
```

Marquee: duplicate the row once, then `gsap.to(".marquee-row", { xPercent: -50, repeat: -1, duration: 30,
ease: "none" })`; pause on hover.

## 5. Micro-interactions (CSS first)

```css
.btn { transition: transform .18s ease, background-color .18s ease, box-shadow .18s ease; }
.btn:hover { transform: translateY(-2px); }
.btn:active { transform: translateY(0) scale(.97); }
.card { transition: transform .25s ease, box-shadow .25s ease; }
.card:hover { transform: translateY(-4px); box-shadow: var(--shadow-lg); }
.photo { overflow: hidden; } .photo img { transition: transform .6s cubic-bezier(.2,.7,.2,1); }
.photo:hover img { transform: scale(1.03); }
a.link { background: linear-gradient(currentColor 0 0) 0 100% / 0 1px no-repeat; transition: background-size .3s; }
a.link:hover { background-size: 100% 1px; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition-duration: .01ms !important;
  animation-duration: .01ms !important; animation-iteration-count: 1 !important; } }
```

For a magnetic primary button, a cursor, a tilt card or a text scramble, use the ready-made effect from
`effects/INDEX.md` instead of writing your own.

## 6. Motion (React projects, or small vanilla sites)

```jsx
import { motion, useScroll, useTransform } from "motion/react";
<motion.h1 initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }}
  transition={{ type: "spring", stiffness: 120, damping: 20 }} />
<motion.section initial={{ opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }}
  viewport={{ once: true, amount: 0.3 }} />
<motion.button whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }} />
```
Wrap the app in `<MotionConfig reducedMotion="user">`. In plain JS: `import { animate, inView, scroll }
from "motion"`, for example `inView(".card", (el) => { animate(el, { opacity: 1, y: 0 }); })`.
In React with GSAP instead, use `@gsap/react` `useGSAP()` (see `gsap/gsap-react.md`).

## 7. anime.js (SVG drawing, grids)

```js
import { animate, stagger, svg } from "animejs";
animate(svg.createDrawable(".logo path"), { draw: ["0 0", "0 1"], duration: 1600, ease: "inOutQuad",
  delay: stagger(120) });
animate(".grid .cell", { scale: [0.6, 1], opacity: [0, 1], delay: stagger(40, { grid: [12, 6], from: "center" }) });
```
Check the API in `node_modules/animejs` if a call fails: version 5 may differ from older examples online.

## 8. Lottie (only with a real .json animation)

```js
import lottie from "lottie-web";
const anim = lottie.loadAnimation({ container: document.querySelector(".lottie"), renderer: "svg",
  loop: true, autoplay: !matchMedia("(prefers-reduced-motion: reduce)").matches, path: "/anim/brand.json" });
```
Never invent Lottie JSON by hand. No file: use GSAP or an SVG drawing instead.
