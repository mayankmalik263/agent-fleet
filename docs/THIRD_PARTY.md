# Third-party material

The coding quality rules in `apps/backend/agent_fleet/runner/coding_rules.py` are adapted from the projects
below. The texts were shortened and rewritten for Agent Fleet's agents.

## ponytail

- Source: https://github.com/DietrichGebert/ponytail (skills `ponytail` and `ponytail-review`)
- Used for: the smallest complete change, the "never cut" list, the `shortcut:` comment, and the review
  checklist with a concrete case for every finding.
- License: MIT

```
MIT License

Copyright (c) 2026 DietrichGebert

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without
limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the
Software, and to permit persons to whom the Software is furnished to do so, subject to the following
conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial
portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED
TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL
THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.
```

## andrej-karpathy-skills (LearnPrompt)

- Source: https://github.com/LearnPrompt/andrej-karpathy-skills (skills `karpathy-agentic-engineering`,
  `karpathy-minimalism`, `karpathy-supply-chain-hygiene`)
- Used for: checkable success criteria in every brief, and no new dependencies without approval.
- License: MIT, Copyright (c) 2026 LearnPrompt (same terms as above).

## andrej-karpathy-skills (multica-ai)

- Source: https://github.com/multica-ai/andrej-karpathy-skills
- This repository has no license file, so no text was copied. Agent Fleet uses only its ideas, in its own
  words: think before coding (state assumptions, ask when unclear), simplicity first, surgical changes, and
  goal-driven checks.

## Website design pack (`skills/website-craft/`)

- **motion-anything** (nexu-io): https://github.com/nexu-io/motion-anything, commit `2b78043` (2026-11-17).
  Copied: the 84 web effects in `recipes/web/` into `skills/website-craft/effects/` (code unchanged; each
  `SKILL.md` renamed to `HOW.md`; `INDEX.md` generated). License: Apache License 2.0 (`effects/LICENSE`);
  upstream credits, including the React Bits ports used with the author's permission, in
  `effects/ATTRIBUTION.md`; our changes in `effects/NOTICE.md`.
- **gsap-skills** (GreenSock): https://github.com/greensock/gsap-skills, commit `aed9cfd`. Copied: seven
  official skill files into `skills/website-craft/references/gsap/`. License: MIT, Copyright (c) 2026
  GreenSock (`references/gsap/LICENSE`).
- **taste-skill** (Leonxlnx): https://github.com/Leonxlnx/taste-skill, MIT. No text or code copied; the pack
  uses some of its ideas in its own words (the kind of business sets the look, one idea per screen, a hero
  entrance plus one or two big moments, hover states, real photographs, shaders only where the trade fits).
- Libraries the agents install from npm in the user's project (not shipped with Agent Fleet): GSAP (free
  "no charge" GreenSock license), Lenis (MIT), Motion (MIT), anime.js (MIT), lottie-web (MIT), three.js
  (MIT), postprocessing (Zlib).
- Not used: **mcp-for-blender** (GPL-3.0; the user chose "not now").

## OpenFactory

- Source: https://github.com/AgentlyLabs/OpenFactory, version 1.33.0, MIT license (`vendor/openfactory/LICENSE`).
- A copy of its check, standard, steps and templates is in `vendor/openfactory/`. Agent Fleet runs it for the project
  check, the pace and the set-up of a project (`services/factories.py`). Do not edit the copy.
- The layout of the workspace (accounts, usage, chats, factories, schedules) follows its terminal screen. The dashboard
  code is Agent Fleet's own. The logos of Agently and of the AI tools are not used.
