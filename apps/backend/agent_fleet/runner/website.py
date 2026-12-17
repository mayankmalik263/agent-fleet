"""Website runs: the planner becomes the art director, the builders get the website-craft pack.

When a coding task asks for a website, the planning prompt gets WEBSITE RULES: Opus writes the whole design
(tokens, sections, a motion table, effects, photos) into the builder's brief, and every builder gets the
`website-craft` skill (skills/website-craft in this repository). The planner also gets a short list of the
pack's ready-made effects, so it can name them without reading the pack.
"""

import re
from functools import lru_cache
from pathlib import Path

from ..core.config import BUILTIN_SKILLS_DIR

PACK = "website-craft"
INDEX_FILE = BUILTIN_SKILLS_DIR / PACK / "effects" / "INDEX.md"
EFFECT_DESC_CHARS = 70

_WEBSITE = re.compile(
    r"\b(web ?sites?|landing ?pages?|home ?pages?|web ?pages?|micro ?sites?|one-?pager|portfolio (?:site|page)|"
    r"marketing (?:page|site)|storefront|online shop)\b",
    re.IGNORECASE,
)


def is_website_task(*texts: str | None) -> bool:
    return any(_WEBSITE.search(text or "") for text in texts)


@lru_cache(maxsize=4)
def effects_list(index: Path = INDEX_FILE) -> str:
    """The effects index in short form: one line per effect, grouped by kind."""
    try:
        text = index.read_text(encoding="utf-8")
    except OSError:
        return ""
    lines: list[str] = []
    for line in text.splitlines():
        if line.startswith("## "):
            lines.append(line[3:] + ":")
        elif line.startswith("- ") and " | " in line:
            name, tech, desc, *_ = (part.strip() for part in line[2:].split(" | "))
            desc = desc.split(" \u2014 ")[0].rstrip(".")  # the part before the dash says what it is
            desc = re.sub(r"^A (distinctive|living) GPU shader background$", "shader background", desc)
            if len(desc) > EFFECT_DESC_CHARS:
                desc = desc[: EFFECT_DESC_CHARS - 3].rstrip() + "..."
            lines.append(f"  {name} ({tech}): {desc}")
    return "\n".join(lines)


def website_rules(skill_names: list[str], web_access: bool) -> str:
    """The planning prompt's website section, or "" when the website pack is not available."""
    if PACK not in skill_names:
        return ""
    photos = (
        "Name the photo subjects; the builder finds free photos (Unsplash or Pexels pages), saves them in "
        "assets/img/ and credits them in the footer."
        if web_access
        else "This run has no web access: the builder uses CSS, type and drawn SVG shapes, and leaves clearly "
        "marked image slots."
    )
    effects = effects_list()
    effect_block = (
        f"\nREADY-MADE EFFECTS IN THE PACK (name them in the brief; the builder copies the files)\n{effects}\n"
        if effects
        else ""
    )
    return f"""
WEBSITE RULES (this task is a website: bold, animated, made for this client)
- Give every agent that builds or styles the site the skill `{PACK}` and NO other design skill. The pack has the
  art direction rules, the motion system (GSAP + ScrollTrigger, Lenis, Motion, anime.js, Lottie, three.js),
  tested code recipes and 84 ready-made effects. The builder loads it; you do not need to read it.
- YOU are the art director. Write the whole design into the builder's brief, so Sonnet builds YOUR design and
  does not invent its own. The brief needs these sections (aim 4,000-8,000 characters for a website):
  1. Direction: the kind of business, the buyer, the ONE main action, the mood in a few words, and the ONE
     signature moment a visitor will remember.
  2. Tokens: 5-7 colours as hex (background, surface, text, muted text, accent, support), two fonts (Google
     Fonts names) with sizes for h1, h2 and body (clamp values), radius and spacing scale. Never the default
     purple-to-blue gradient; dark only when the kind fits it.
  3. Sections in order (6-9): for each, an id, the real headline and button text, the content, the
     composition (grid columns, where the picture sits, alignment) and its picture.
  4. Motion table, one row per motion: element | trigger (load / scroll / scrub / pin / hover) | from -> to |
     duration | easing. Always: the hero entrance, scroll reveals, one or two big moments, hover and press
     states. Reduced motion shows everything at once.
  5. Effects: up to 3 from the list below, each with where it goes and its colours. A shader or three.js scene
     only for tech, gaming, music or creative brands; places, food, shops and services get photographs.
  6. Photos: {photos}
  7. Stack: the project's own; in an empty folder, Vite + vanilla JS + GSAP (the pack says how). The checks:
     `npm run build` passes, and the screenshots at 1440 and 390 px look right.
- Agents for a website: usually ONE Sonnet builder that owns all site files. Split only a large site, by
  sections with their own files. review: false. Never invent numbers, quotes, logos or reviews: leave slots.
{effect_block}"""
