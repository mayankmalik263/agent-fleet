---
name: website-craft
description: Agent Fleet's design pack for websites and landing pages. Load it before you design or build any web page. It gives the art direction rules, the motion system (GSAP + ScrollTrigger, Lenis, Motion, anime.js, Lottie, three.js), 84 ready-made effects, and the checks a page must pass. Bold and animated, never generic.
---

# Website craft

You build websites that look designed for this one client and that MOVE: a hero that enters, sections that
reveal on scroll, one or two big moments, and hover and press states on everything you can click. Never a
generic template. Follow the brief first: when the brief gives colours, fonts, sections or motion, build
exactly that. These rules fill what the brief leaves open.

Files in this pack (read only what you need, when you need it):
- `references/motion.md`: setup and recipes for GSAP + ScrollTrigger + Lenis, Motion, anime.js, Lottie.
- `references/three.md`: a three.js hero scene with pmndrs/postprocessing, and when to use it.
- `references/gsap/*.md`: the official GSAP skills (core, scrolltrigger, timeline, plugins, utils, react,
  performance). Open one only for an API detail that `motion.md` does not cover.
- `effects/INDEX.md`: 84 ready-made effects (shader backgrounds, text effects, cursors, cards, buttons).
  Read the index, then the `HOW.md` and `preview.html` of each effect you use.

## 1. Read the brief as a designer

Write down, before any code: the kind of business, who buys, the ONE main action (Book a table, Start a free
trial, Order now), and the real material (name, products, prices, place, photos). The kind sets the look:

| Kind | Leads with | Motion character | Shader / 3D |
| --- | --- | --- | --- |
| Software, AI, developer tool, fintech | the product's own UI, built in HTML | precise, fast, technical | yes: one effect |
| Gaming, music, nightlife, creative studio | key art, type set huge | bold, dramatic, scroll scenes | yes: one effect or scene |
| Hardware or a tech device | the product, big | cinematic, pinned reveals | 3D only if the brief asks |
| Food, cafe, restaurant, shop, hotel, local place | photographs (many) | warm, smooth reveals, image motion | no: photographs instead |
| Service (clinic, agency, firm) | people and the work, photographs | calm, confident reveals | no |
| Physical product brand | the product in photographs | tactile, image-led | 3D only if the brief asks |

"Bold" means a strong idea carried all the way, not more decoration. Pick ONE signature (the thing a visitor
remembers: the menu set as a giant type wall, a pinned product that turns as you scroll, a shader hero in the
brand colours) and make it great.

## 2. Art direction (decide once, use everywhere)

- **Tokens.** Put every colour, font, size, space and radius in CSS custom properties on `:root`. No literal
  colour or font outside the token block. One accent colour for actions; one or two support colours.
- **Colour.** A palette from the trade and the brand, not the default. Never the purple-to-blue gradient.
  Dark pages only for tech, gaming, nightlife or when the brief asks. Check contrast: body text at least 4.5:1.
- **Type.** Two families at most: a display face with character for headings, a clean text face for body.
  Load them from Google Fonts or Fontsource with `font-display: swap`. Headings big: hero headline 64-120 px
  on desktop (use `clamp()`), body 16-18 px, line length 60-75 characters. One heading weight.
- **Layout.** One idea per screen. The hero alone on the first screen: headline (7 words or fewer), one
  sentence, one or two actions, all visible at 1280 x 800. Six to nine sections. A capped, centred container
  (`max-width` about 1200-1320 px) with equal left and right edges. Use a 12-column grid and vary the
  compositions: never three equal cards in a row in every section.
- **Images.** Real photographs, big, in the brand's treatment (crop, duotone, grain only if it fits). Save
  them into the project (for example `assets/img/`), never hot-link. Use `width`/`height` or `aspect-ratio`
  to stop layout shift, `loading="lazy"` below the fold, WebP or AVIF when you can. Credit stock photos in
  one footer line. No emoji as icons; use an icon set (Lucide, Phosphor) or real brand icons.
- **Copy.** Plain and specific: say what is sold, to whom, and why it is better. A noun in every heading, a
  verb and an object on every button. Never invent numbers, quotes, logos or reviews; leave a clear slot.
- **Never:** a centred hero with a gradient blob, glassmorphism cards on everything, an eyebrow label in
  tracked capitals over every heading, emoji icons, fake browser windows, "Trusted by" walls without real
  logos, stock "team handshake" photos, lorem ipsum.

## 3. The motion system (every site moves)

Every page has these layers. Each layer has a fallback for `prefers-reduced-motion: reduce` (content shows at
once, no movement) and the content is visible when JavaScript fails (animate FROM a hidden state that JS sets,
never hide it in CSS alone).

1. **Hero entrance (on load, once).** A short timeline: headline lines or words rise and fade in (stagger
   0.06-0.1 s), then the sentence, then the actions, then the visual. 0.8-1.4 s in total. `power3.out` or
   `expo.out`.
2. **Scroll reveals.** Section headings and blocks rise 24-48 px and fade in when they enter the view
   (ScrollTrigger `start: "top 80%"`, once). Images reveal with a clip-path wipe or a slight scale (1.08 to 1).
   Lists and cards stagger.
3. **One or two big moments** (the signature). Choose from: a pinned section that scrubs through 3-4 steps,
   a horizontal scroll gallery, a word-by-word highlight of a statement, parallax layers in the hero, a
   number that counts up (real numbers only), a shader or 3D hero scene (tech and creative kinds only), a
   marquee of real names. Two at most per page.
4. **Micro-interactions.** Buttons lift or fill on hover and press down on click (`scale(0.97)`), links draw
   an underline, cards lift 2-4 px with a deeper shadow, photos zoom 1.03 inside their frame. 150-250 ms.
   Every interactive element has a visible `:focus-visible` style.
5. **Smooth scroll** (optional, for image-led and creative sites): Lenis, synced with ScrollTrigger.

Which library:
- **GSAP + ScrollTrigger** (default for scroll and timelines; free, all plugins included; `npm install gsap`).
  SplitText for line and word reveals.
- **Motion** (`npm install motion`): React projects (`motion/react`), springs, layout and presence
  animations; in plain JS `animate()` and `scroll()` are fine for small sites.
- **anime.js** (`npm install animejs`): SVG line drawing, staggered grids, small timelines.
- **Lottie** (`npm install lottie-web`): only for a real Lottie JSON file (an icon or a brand animation).
- **three.js + postprocessing**: one WebGL hero scene or object, tech and creative kinds only.
- **Ready-made effects** (`effects/INDEX.md`): shader backgrounds, text effects, cursors, card hovers,
  magnetic buttons. Plain JS/CSS; copy the files. Respect each effect's "most per screen".

Rules: animate only `transform` and `opacity` (and `clip-path` for reveals); never `width`, `height`, `top`,
`left` or `transition: all`. Never scroll-jack or block scrolling. Kill ScrollTriggers on page change in SPAs.
Do not put a shader behind text without a scrim. At most one WebGL canvas per screen.

## 4. Stack

- An existing project: use its stack, its components and its styling. Add only the libraries you need.
- A new site with no stack in the brief: Vite (vanilla JS or React if the brief needs app logic), plain CSS
  with custom properties. Write the files yourself (interactive scaffolders can hang in this session):
  `package.json` with `"scripts": {"dev": "vite", "build": "vite build", "preview": "vite preview"}`,
  `index.html`, `src/main.js`, `src/style.css`. Then `npm install -D vite` and `npm install gsap` plus the
  other libraries the plan names.
- Keep it one page unless the brief names pages. Semantic HTML: `header`, `nav`, `main`, `section` with an
  `h2`, `footer`; one `h1`. Meta title, description and a favicon.

## 5. Before you finish (check, then report)

1. `npm run build` passes with no errors (or the project's own build).
2. Open the built page in a headless browser if one is available (`npx playwright screenshot` at 1440 and
   390 widths) and look at the screenshots: the hero fits, nothing overflows sideways, no empty boxes, fonts
   loaded, images show. Fix what you see once.
3. Reduced motion: the page still shows all content with `prefers-reduced-motion: reduce`.
4. No console errors.
5. Report: the files you made, how to run it (`npm run dev`), the sections, the motion you built, and the
   photos used with their source. Say plainly what you could not check.
