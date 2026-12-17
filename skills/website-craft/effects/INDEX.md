# Effects index (84 ready-made web effects)

Plain JS/CSS, no build step, no npm package. Each folder has `HOW.md` (how to apply), the code, and
`preview.html` (a working demo; open it to see the markup). All respect `prefers-reduced-motion`.
Copy the files you use into the project (for example `src/effects/<name>/`). Effects marked `+_fx`
also need `effects/_fx/shaderbg.js`, loaded before them. Most effects mount on a class or a
`data-` attribute: read the effect's HOW.md and preview.html before you use it.
Source: nexu-io/motion-anything (Apache-2.0), many are ports of React Bits; see LICENSE and ATTRIBUTION.md.

Columns: name | tech | what it does | most per screen | do not use when

## ambient
- aurora | js | A living GPU shader background — faithful fragment shader run in dependency-free WebGL. | 1 | -
- balatro | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- blob-cursor | js | A soft gooey blob trails the cursor with a springy lag — a playful custom pointer. | 2 | -
- border-beam | css | A small bright comet of light travels around the border once and again — a lively accent for one card. | 1 | Several elements at once (competing beams = noise)
- circular-text | css,js | Text curves around a circle and slowly rotates — a decorative badge/seal accent. | 3 | -
- crosshair | js | A thin crosshair spans the viewport and tracks the pointer — a precise, techy custom cursor. | 2 | -
- dark-veil | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- dither | js +_fx | A retro Bayer-dithered noise wave — pixelated, quantized, faithful GPU shader. | 1 | -
- dot-field | js | A gradient dot lattice that bulges away from the pointer with a soft cursor glow. | 1 | -
- dot-grid | js | An interactive dot grid — pointer proximity glow, shove on fast moves, click shockwave, elastic return. | 1 | -
- electric-border | css | A jittery electric outline traces a card — an energetic accent for one hero element. | 1 | -
- faulty-terminal | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- ferrofluid | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- galaxy | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- gradient-blinds | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- gradual-blur | css | A soft progressive blur fades content out toward an edge — a premium way to hint "more below". | 2 | -
- grainient | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- image-trail | js | Thumbnails trail behind the cursor and fade — a gallery/portfolio hero flourish. | 2 | -
- iridescence | js | A living GPU shader background — faithful fragment shader run in dependency-free WebGL. | 1 | -
- light-rays | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- lightfall | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- lightning | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- line-waves | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- liquid-chrome | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- magnet-lines | css,js | A grid of little lines all point toward the cursor — a hypnotic interactive field. | 3 | -
- noise | js | A film-grain noise overlay — subtle animated texture over any background. | 1 | -
- orb | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- particles | js | A floating particle cloud — soft round sprites drifting in 3D with a slow scene wobble. | 1 | -
- pixel-blast | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- pixel-snow | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- plasma | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- plasma-wave | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- prism | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- prismatic-burst | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- radar | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- ripple-grid | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- shine-border | css | A soft band of light travels continuously around an element's border — quiet, premium ambient motion. | 1 | Many elements at once (competing lights = noise)
- side-rays | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- silk | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- soft-aurora | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- splash-cursor | js | A fluid-simulation cursor — pointer movement splats swirling, glowing dye (full multi-pass WebGL fluid sim). | 1 | -
- star-border | css | A soft light rotates around a pill/button border — a gentle animated outline for one CTA. | 1 | -
- strands | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- target-cursor | js | An animated target ring replaces the cursor and snaps onto interactive elements. | 2 | -
- threads | js +_fx | A distinctive GPU shader background — faithful fragment shader in dependency-free WebGL. | 1 | -
- waves | js | A perlin-warped line field with a pointer wake — organic flowing lines. | 1 | -

## attention
- attention-pulse | css | A soft expanding ring that draws the eye to one element — a CTA, a badge, a new dot. | 1 | More than one pulsing element on screen (attention splits, nothing wins)

## emphasis
- count-up | css,js | Animate a number counting up to its target when it scrolls into view. | 3 | Precise values the user must read exactly while it animates
- counter | css,js | Digits roll like an odometer up to the target number — a satisfying stat reveal. | 2 | -

## entrance
- bounce-cards | css,js | A stack of cards springs and fans into place on load — a lively hero for a small set. | 2 | -
- fade-in-up | css,js | A clean rise + fade for elements as they appear on the page (on load). | 3 | Long lists (use scroll-reveal so off-screen items animate as you reach them)
- stagger-list | css,js | List items rise + fade in one after another on load — for short, above-the-fold lists. | 2 | Long or off-screen lists — use scroll-reveal so items animate as you reach them

## feedback-delight
- click-spark | js | A quick burst of sparks flies from the point you click — a playful tap accent. | 6 | -
- elastic-slider | css,js | A slider whose track stretches elastically as you drag past the ends — playful, tactile input. | 2 | -
- like-burst | css,js | A celebratory particle burst on tap, for likes / favorites / reactions. | 1 | Destructive or neutral actions (delete, dismiss, close)
- ripple-press | css,js | A ripple blooms from the exact point you tap or click — clear, honest press feedback. | 8 | Destructive actions where you don't want to encourage repeated taps
- shimmer-button | css | A soft band of light sweeps across a CTA on hover (or slowly at rest) — premium, restrained. | 1 | Secondary or destructive buttons
- stepper | css,js | An animated step indicator fills as you advance — clear progress for a multi-step flow. | 2 | -
- toggle-spring | css,js | A switch whose knob springs across on toggle — a tactile, satisfying state change. | 6 | Conveying loading/progress (use a spinner/skeleton, not a toggle)

## hover-press
- card-lift-hover | css | A card that lifts toward the viewer on hover, with a deepening shadow. | 12 | Non-interactive cards (motion implies it is clickable)
- dock | css,js | A macOS-style dock whose icons magnify toward the cursor — a delightful app-launcher row. | 2 | -
- glare-hover | css,js | A soft glare sweeps across a card following the cursor on hover — a premium, tactile sheen. | 4 | -
- glass-icons | css | Glassmorphic icon buttons that lift and glow on hover — a tactile toolbar/social row. | 3 | -
- gooey-nav | css,js | A gooey pill slides under the active nav item with a liquid merge — a smooth segmented control. | 2 | -
- magnetic-button | css,js | A button that subtly leans toward the cursor as it approaches, then springs back. | 2 | Dense UIs with many buttons (it would feel chaotic)
- pixel-card | css,js | Pixel tiles light up in a wave across a card on hover — a subtle retro shimmer. | 3 | -
- pixel-transition | css,js | A card flips to a second face through a burst of pixel tiles — a retro reveal on hover. | 3 | -
- spotlight-card | css,js | A soft radial spotlight follows the cursor across a card, revealing a subtle glow and border. | 6 | Text-dense reading surfaces (the glow distracts)
- tilt-3d | css,js | A card tilts in 3D toward the pointer with a soft glare — tactile depth on hover. | 3 | Dense grids (many tilting cards feel chaotic and can induce motion sickness)

## loading
- loading-shimmer | css | Skeleton placeholders with a soft sweeping shimmer while real content loads. | 1 | Loads under ~300ms — a flash of skeleton is worse than nothing

## scroll-reveal
- fade-content | css,js | Content fades and rises gently as it scrolls into view — the calm default reveal. | 8 | -
- scroll-reveal | css,js | Content gently rises and fades into view as it scrolls into the viewport. | 3 | Above-the-fold hero content the user must see instantly

## text-kinetic
- blur-text | css,js | Words resolve from a soft blur, one after another — a calm, premium headline entrance. | 1 | -
- decrypted-text | css,js | Scrambled characters resolve into the real text on hover or view — a techy decode. | 2 | -
- falling-text | css,js | Letters drop into place one after another — a light, gravity-flavored headline entrance. | 1 | -
- glitch-text | css | An RGB-split glitch flickers across a headline — a techy, edgy reveal. | 1 | -
- gradient-text | css | A slow gradient drifts through a headline — quiet premium emphasis on one line of type. | 1 | Body copy or long text (hurts readability and contrast)
- kinetic-headline | css,js | Words (or letters) stagger in one after another — for a hero headline or a title card. | 1 | Body copy or anything the user must read immediately
- rotating-text | css,js | One word swaps for the next in place — a compact way to cycle a few phrases. | 1 | -
- scroll-float | css,js | Words float up and settle as the line enters view — a lively per-word scroll reveal. | 3 | -
- shiny-text | css | A soft highlight sweeps across muted text — a quiet premium shimmer for one short label. | 2 | Body text or anything that must stay high-contrast/readable
- shuffle-text | css,js | Letters shuffle through random neighbors then settle into the word — a quick playful reveal. | 2 | -
- text-scramble | css,js | Glyphs shuffle then resolve into the final word — a techy decode reveal for one short line. | 1 | Long text or body copy (unreadable while scrambling)
- true-focus | css,js | Words sit softly blurred; one snaps into focus at a time — draws the eye across a phrase. | 1 | -
