"""Generate the round-3 Agent Fleet boards (.dc.html) around the live spawn graph.

One timeline (seconds) drives both the animated boards (CSS keyframes) and the
static boards (a snapshot at a chosen second), so every frame tells the same story.
"""
import json, os

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "boards")
LOGO = json.load(open(os.path.join(ROOT, "logo", "b.json")))
T = 18.0          # loop length in seconds
SNAP = 13.0       # still frame for reduced motion: the reviewer waits for you
FADE = 0.25

def pct(s):
    return f"{max(0.0, min(100.0, s / T * 100)):.3f}%"

# ---------------------------------------------------------------- tokens
DARK = """--page:#0B0C0F;--surface:#121419;--surface-2:#191C22;--surface-3:#20242C;--line:#262A33;--line-strong:#353B46;
--text:#EDEEF2;--text-2:#A7ACB8;--text-3:#878D9A;--accent:#D4F25A;--accent-hover:#E2F87F;--on-accent:#0E0F12;
--live:#D4F25A;--live-soft:#D4F25A24;--needs:#FFB067;--needs-bg:#24180C;--needs-line:#6B3A12;
--done:#5EE2C4;--done-soft:#5EE2C41F;--fail:#FF8A8A;--fail-bg:#2A1416;--edge:#3A404C;--dot:#1D2129;--skel:#1E2129;
--a0:#C9CDD6;--a0-bg:#262A33;--a1:#8AB4FF;--a1-bg:#16233A;--a2:#F4A6C8;--a2-bg:#33192A;--a3:#B7A6FF;--a3-bg:#221C3D;
--add:#5EE2C4;--add-bg:#0F2A25;--del:#FF8A8A;--del-bg:#2E1517;--focus:#D4F25A;--shadow:0 8px 24px #0000005c;--seg-shadow:0 1px 2px #0000002e;--fail-line:#5A2326"""
LIGHT = """--page:#F4F3EF;--surface:#FFFFFF;--surface-2:#F0EEE9;--surface-3:#E7E4DD;--line:#E2DFD8;--line-strong:#CBC6BC;
--text:#15161A;--text-2:#4E535E;--text-3:#5F6470;--accent:#D4F25A;--accent-hover:#C6E648;--on-accent:#15161A;
--live:#5E7D00;--live-soft:#6E96001F;--needs:#9A4A0A;--needs-bg:#FFF4EA;--needs-line:#F0C394;
--done:#0F766E;--done-soft:#0F766E17;--fail:#B42318;--fail-bg:#FEF1F0;--edge:#C9C4BA;--dot:#E3E0D9;--skel:#ECE9E3;
--a0:#4E535E;--a0-bg:#ECEAE5;--a1:#2F6FDB;--a1-bg:#E6EEFC;--a2:#C2417E;--a2-bg:#FBEAF2;--a3:#6D55D6;--a3-bg:#EEEAFC;
--add:#0F766E;--add-bg:#E3F4F1;--del:#B42318;--del-bg:#FDECEA;--focus:#15161A;--shadow:0 8px 24px #15161a14;--seg-shadow:0 1px 2px #15161a1f;--fail-line:#F3B8B2"""

FONTS = ('<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&amp;'
         'family=JetBrains+Mono:wght@400;500&amp;display=swap" rel="stylesheet">')

BASE_CSS = """
:root{@@TOKENS@@;--font-ui:'IBM Plex Sans',system-ui,sans-serif;--font-code:'JetBrains Mono',ui-monospace,monospace;
--ease-out:cubic-bezier(0.16,1,0.3,1);--dur-micro:150ms;--dur-short:250ms}
html,body{margin:0;overflow-x:clip;background:var(--page)}
::selection{background:var(--accent);color:var(--on-accent)}
*{scrollbar-color:var(--line-strong) transparent;scrollbar-width:thin}
a{color:var(--text-2);text-underline-offset:3px;transition:color var(--dur-micro) ease-out}a:hover{color:var(--text)}a:active{opacity:.75}
:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.btn{min-height:36px;padding:0 16px;border-radius:9px;border:1px solid var(--line-strong);background:transparent;color:var(--text);font:500 14px/1 var(--font-ui);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;text-decoration:none;white-space:nowrap;transition:background-color var(--dur-micro) ease-out,border-color var(--dur-micro) ease-out}
.btn:hover{background:var(--surface-2);color:var(--text)}.btn:active{transform:translateY(1px)}.btn:disabled{opacity:.45;cursor:not-allowed}
.btn-primary{background:var(--accent);border-color:var(--accent);color:var(--on-accent);font-weight:600}.btn-primary:hover{background:var(--accent-hover);color:var(--on-accent)}
.btn-icon{width:36px;padding:0}
.nav{color:var(--text-2);text-decoration:none;padding:8px 12px;border-radius:8px;font-size:14px}.nav:hover{background:var(--surface-2);color:var(--text)}
.num{font-variant-numeric:tabular-nums}
.code{font-family:var(--font-code)}
.seg{display:inline-flex;padding:4px;border-radius:10px;background:var(--surface-2);border:1px solid var(--line)}
.seg a{padding:4px 12px;border-radius:7px;font-size:13px;color:var(--text-2);text-decoration:none}.seg a[aria-current]{background:var(--surface);color:var(--text);box-shadow:var(--seg-shadow)}
/* graph */
.stage{position:relative;width:940px;height:640px;margin:0 auto;background-image:radial-gradient(var(--dot) 1.2px,transparent 1.2px);background-size:20px 20px}
.edges{position:absolute;inset:0;width:940px;height:640px;overflow:visible}
.edge{fill:none;stroke:var(--edge);stroke-width:1.5;stroke-dasharray:1;stroke-dashoffset:0}
.edge-spawn{stroke-dasharray:.008 .012}
.beam{fill:none;stroke:var(--live);stroke-width:2.5;stroke-linecap:round;stroke-dasharray:.12 .88;stroke-dashoffset:1}
.beam-done{stroke:var(--done)}
@keyframes flow{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
@keyframes flow-rev{from{stroke-dashoffset:0}to{stroke-dashoffset:1}}
.node{position:absolute;width:216px;box-sizing:border-box;padding:12px;border-radius:14px;background:var(--surface);border:1px solid var(--line-strong);box-shadow:var(--shadow);display:flex;flex-direction:column;gap:8px;font-size:13px}
.node[aria-current]{border-color:var(--text-2)}
.node .ring{position:absolute;inset:-1px;border-radius:14px;border:1.5px solid transparent;pointer-events:none}
.ring-wait{border-color:var(--needs)!important;background:var(--needs-bg)}
.ring-done{border-color:var(--done)!important}
.ring-fail{border-color:var(--fail)!important;background:var(--fail-bg)}
.node-head{position:relative;display:grid;grid-template-columns:28px minmax(0,1fr) auto;gap:12px;align-items:center}
.tile{width:28px;height:28px;border-radius:8px;display:flex;align-items:center;justify-content:center}
.node-name{font-weight:600;font-size:14px;color:var(--text);line-height:1.2}
.node-model{font:12px var(--font-code);color:var(--text-3)}
.node-tok{font-size:12px;color:var(--text-2)}
.node-state{position:relative;height:18px;color:var(--text-2)}
.st{position:absolute;inset:0;display:flex;align-items:center;gap:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.st svg{flex:none}
.st-work{color:var(--text)}.st-wait{color:var(--needs)}.st-done{color:var(--done)}.st-fail{color:var(--fail)}.st-queued,.st-plan{color:var(--text-3)}
/* border beam: a moving light on the border while an agent works */
@property --ang{syntax:'<angle>';inherits:false;initial-value:0deg}
.beamring{position:absolute;inset:-1px;border-radius:14px;padding:1.5px;pointer-events:none;
 background:conic-gradient(from var(--ang),transparent 0 72%,var(--live) 88%,transparent 100%);
 -webkit-mask:linear-gradient(var(--text) 0 0) content-box,linear-gradient(var(--text) 0 0);-webkit-mask-composite:xor;mask-composite:exclude;
 animation:spin 2.4s linear infinite}
@keyframes spin{to{--ang:360deg}}
.spinner{animation:rot 1s linear infinite;transform-origin:50% 50%}
@keyframes rot{to{transform:rotate(360deg)}}
.ghost{position:absolute;width:216px;height:84px;box-sizing:border-box;border-radius:14px;border:1.5px dashed var(--line-strong);background:transparent;padding:12px;display:flex;flex-direction:column;gap:8px;font-size:13px;color:var(--text-3)}
.ghost b{color:var(--text-2);font-weight:600;font-size:14px}
/* panel */
.panel{color:var(--text);background:var(--surface);border:1px solid var(--line);border-radius:16px}
.tabs{display:flex;gap:4px;border-bottom:1px solid var(--line);padding:0 12px}
.tab{padding:12px 8px;font-size:14px;color:var(--text-2);text-decoration:none;border-bottom:2px solid transparent;margin-bottom:-1px}
.tab[aria-current]{color:var(--text);border-bottom-color:var(--text)}
.tab:hover{color:var(--text)}
.step{display:grid;grid-template-columns:20px minmax(0,1fr) auto;gap:12px;align-items:start;padding:8px 0;font-size:13px;line-height:1.45}
.step .ico{width:20px;height:20px;border-radius:6px;background:var(--surface-2);display:flex;align-items:center;justify-content:center;color:var(--text-2)}
.step time{font:12px var(--font-code);color:var(--text-3)}
.diff{font:12.5px/1.7 var(--font-code);border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--surface)}
.dl{padding:0 12px;white-space:pre;color:var(--text-2)}
.dl-add{background:var(--add-bg);color:var(--text)}.dl-del{background:var(--del-bg);color:var(--text)}
.dl b{display:inline-block;width:14px;font-weight:500}.dl-add b{color:var(--add)}.dl-del b{color:var(--del)}
.pill{display:inline-flex;align-items:center;gap:8px;min-height:28px;padding:0 12px;border-radius:999px;font-size:13px;font-weight:500;white-space:nowrap}
.stepper{display:flex;align-items:center;gap:4px;list-style:none;margin:0;padding:0;font-size:13px}
.stepper li{position:relative;display:flex;align-items:center;gap:4px;color:var(--text-3)}
.stepper .sp{position:relative;padding:4px 8px;border-radius:8px}
.stepper .sp-on{position:absolute;inset:0;border-radius:8px;background:var(--surface-3);opacity:0}
.stepper .sp span{position:relative}
.chev{color:var(--line-strong)}
.legend{display:flex;flex-wrap:wrap;gap:16px;font-size:12px;color:var(--text-2)}
.legend span{display:inline-flex;align-items:center;gap:8px}
.sw{width:14px;height:10px;border-radius:3px;display:inline-block}
.skel{background:var(--skel);border-radius:6px}
/* the graph keeps its shape and shrinks on narrow screens */
.graphbox{position:relative;overflow:auto;padding:84px 0 12px;min-height:736px}
@media (max-width:1100px){.stage{zoom:.8}.graphbox{min-height:0;padding-bottom:64px}}
@media (max-width:760px){.stage{zoom:.37}.graphbox{padding-top:232px}.legend-canvas{display:none!important}.stepper{flex-wrap:wrap}}
@media (prefers-reduced-motion:reduce){.tl,.tl *{animation:none!important;transition:none!important}.beam{display:none}.beamring{animation:none;background:none;border:1.5px solid var(--live)}}
"""

# ---------------------------------------------------------------- icons
def svg(d, size=14, sw=1.8, extra=""):
    return (f'<svg viewBox="0 0 24 24" aria-hidden="true" width="{size}" height="{size}" fill="none" stroke="currentColor" '
            f'stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"{extra}><path d="{d}"></path></svg>')
I = {
    "file": "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5",
    "edit": "M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4",
    "term": "M4 6l6 6-6 6 M12 18h8",
    "check": "M5 12.5l4.5 4.5L19 7.5",
    "msg": "M4 5h16v11H9l-5 4z",
    "send": "M7 17L17 7 M8 7h9v9",
    "shield": "M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z",
    "x": "M6 6l12 12M18 6L6 18",
    "clock": "M12 7v5l3 2 M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
    "plus": "M12 5v14M5 12h14",
    "minus": "M5 12h14",
    "fit": "M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5",
    "folder": "M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
    "branch": "M6 3v12 M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M18 9a9 9 0 0 1-9 9",
    "chevr": "M9 6l6 6-6 6",
    "sun": "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z M12 1v2 M12 21v2 M4.2 4.2l1.4 1.4 M18.4 18.4l1.4 1.4 M1 12h2 M21 12h2 M4.2 19.8l1.4-1.4 M18.4 5.6l1.4-1.4",
    "search": "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M21 21l-4.3-4.3",
    "web": "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M3 12h18 M12 3c2.5 2.7 2.5 15.3 0 18 M12 3c-2.5 2.7-2.5 15.3 0 18",
    "spark": "M12 3v4 M12 17v4 M3 12h4 M17 12h4",
}
SPIN = ('<svg viewBox="0 0 24 24" aria-hidden="true" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" '
        'stroke-linecap="round"><path class="spinner" d="M21 12a9 9 0 1 1-6.2-8.6"></path></svg>')
CHEV1 = '<svg viewBox="0 0 24 24" aria-hidden="true" width="16" height="16"><path fill="currentColor" d="M12 4l9 9-3.5 3.5L12 11l-5.5 5.5L3 13z"></path></svg>'
def mark(size=18):
    return f'<svg viewBox="0 0 256 256" aria-hidden="true" width="{size}" height="{size}"><path fill="currentColor" d="{LOGO["small"]}"></path></svg>'

STATE_ICON = {"work": SPIN, "wait": svg(I["shield"]), "done": svg(I["check"], sw=2.4), "fail": svg(I["x"], sw=2.2),
              "queued": svg(I["clock"]), "plan": svg(I["clock"])}

# ---------------------------------------------------------------- the run (timeline in seconds)
NODES = {
    "orch":  dict(name="orchestrator", model="opus", tint="a0", x=362, y=36, tok="152k", spawn=None, icon="mark",
                  states=[(0, 2.6, "work", "Writing the plan"), (2.6, 3.0, "work", "Sending 3 briefs"),
                          (3.0, 15.6, "work", "Watching 3 agents"), (15.6, T, "done", "Wrote the final answer")]),
    "cart":  dict(name="cart-coder", model="sonnet", tint="a1", x=122, y=236, tok="19k", spawn=3.0,
                  states=[(3.0, 4.0, "queued", "Starting"), (4.0, 6.0, "work", "Reading shop/cart.py"), (6.0, 8.5, "work", "Editing shop/cart.py"),
                          (8.5, 10.0, "work", "Running pytest -q"), (10.0, T, "done", "Done, 13 tests pass")]),
    "disc":  dict(name="discount-coder", model="sonnet", tint="a2", x=602, y=236, tok="24k", spawn=3.3,
                  states=[(3.3, 4.2, "queued", "Starting"), (4.2, 6.5, "work", "Reading shop/discounts.py"), (6.5, 9.5, "work", "Writing apply_discount()"),
                          (9.5, 10.6, "work", "Running pytest -q"), (10.6, T, "done", "Done, 9 tests pass")]),
    "rev":   dict(name="code-reviewer", model="sonnet", tint="a3", x=362, y=404, tok="9k", spawn=3.6,
                  states=[(3.6, 11.0, "queued", "Waits for both coders"), (11.0, 12.4, "work", "Reading the diff"),
                          (12.4, 14.6, "wait", "Waits for you"), (14.6, 15.6, "work", "Running the tests"), (15.6, T, "done", "Approved the change")]),
}
GHOSTS = {"cart": 0.5, "disc": 0.9, "rev": 1.3}
GHOST_TEXT = {"cart": "Fix Cart.remove for an unknown sku", "disc": "Add discount codes and total()", "rev": "Review the diff, run all tests"}
ORCH_ANCHOR = (470, 128)
EDGES = {
    "e1": dict(d="M470 128 C470 190 230 180 230 236", draw=3.0, beams=[(4.0, 9.8, "f")]),
    "e2": dict(d="M470 128 C470 190 710 180 710 236", draw=3.3, beams=[(4.2, 10.4, "f")]),
    "e3": dict(d="M470 128 L470 404", draw=3.6, beams=[], spawn=True),
    "e4": dict(d="M230 328 C230 380 400 360 400 404", draw=3.9, beams=[(10.0, 11.4, "f")]),
    "e5": dict(d="M710 328 C710 380 540 360 540 404", draw=4.1, beams=[(10.6, 12.0, "f")]),
    "e6": dict(d="M470 496 L470 556", draw=15.6, beams=[(16.0, 17.4, "f")]),
}
FINAL_AT = 15.8
STREAM = [  # cart-coder, the selected agent
    (4.0, "msg", "Read the brief from orchestrator", "0:04"),
    (4.6, "file", "Read <span class=\"code\">shop/cart.py</span>", "0:05"),
    (5.4, "file", "Read <span class=\"code\">tests/test_cart.py</span>", "0:05"),
    (6.0, "edit", "Edit <span class=\"code\">shop/cart.py</span> <span class=\"num\" style=\"color:var(--add)\">+4 −1</span>", "0:06"),
    (7.4, "edit", "Edit <span class=\"code\">tests/test_cart.py</span> <span class=\"num\" style=\"color:var(--add)\">+31</span>", "0:07"),
    (8.5, "term", "Run <span class=\"code\">python -m pytest -q</span>", "0:09"),
    (9.6, "check", "13 passed in 0.42 s", "0:10"),
    (10.0, "send", "Sent the result to orchestrator", "0:10"),
]
DIFF = [  # (t, kind, text)
    (6.0, "ctx", "    def remove(self, sku):"),
    (6.2, "del", "        self.items.pop(sku, None)"),
    (6.4, "add", "        if sku not in self.items:"),
    (6.6, "add", "            raise ValueError("),
    (6.8, "add", "                f\"unknown sku: {sku}\")"),
    (7.0, "add", "        del self.items[sku]"),
]
STEPS = [("Plan", 0, 2.6), ("Approve", 2.6, 3.0), ("Build", 3.0, 11.0), ("Review", 11.0, 15.6), ("Done", 15.6, T)]
STATUS = [(0, 3.0, "plan", "Planning"), (3.0, 12.4, "work", "Building"), (12.4, 14.6, "wait", "Waits for you"),
          (14.6, 15.6, "work", "Reviewing"), (15.6, T, "done", "Done")]
APPROVAL = (12.4, 14.6, 14.3)
TOAST = (1.6, 2.9, 2.6)
TOKENS = [("orchestrator", "a0", 152, [(0, 0), (3.0, 96), (15.6, 140), (T, 152)]),
          ("cart-coder", "a1", 19, [(0, 0), (4.0, 0), (10.0, 19)]),
          ("discount-coder", "a2", 24, [(0, 0), (4.2, 0), (10.6, 24)]),
          ("code-reviewer", "a3", 9, [(0, 0), (11.0, 0), (15.6, 9)])]
TOTAL = 204

# ---------------------------------------------------------------- keyframe helpers
class KF:
    def __init__(self):
        self.css = []
        self.n = 0
    def name(self, base):
        self.n += 1
        return f"{base}{self.n}"
    def window(self, a, b, fade=FADE, extra_in="", extra_out="", lift=False):
        """Opacity window [a,b] on the loop; returns an animation shorthand."""
        k = self.name("w")
        a = max(a, 0.0); b = min(b, T)
        frames = []
        if a <= 0.001:
            frames.append(f"0%{{opacity:1{';' if extra_in else ''}{extra_in}}}")
        else:
            t0 = "translateY(6px)" if lift else "none"
            frames.append(f"0%,{pct(a)}{{opacity:0;transform:{t0}}}")
            frames.append(f"{pct(a + fade)}{{opacity:1;transform:none}}")
        if b < T - 0.001:
            frames.append(f"{pct(b)}{{opacity:1}}")
            frames.append(f"{pct(min(b + fade, T))},100%{{opacity:0}}")
        else:
            frames.append("100%{opacity:1}")
        self.css.append(f"@keyframes {k}{{{''.join(frames)}}}")
        return f"{k} {T}s linear infinite"
    def win(self, a, b, lift=False):
        vis = 1 if a <= SNAP < b else 0
        return f"opacity:{vis};animation:{self.window(a, b, lift=lift)}"
    def raw(self, frames):
        k = self.name("k")
        self.css.append(f"@keyframes {k}{{{frames}}}")
        return f"{k} {T}s linear infinite"

def at(t, windows):
    return any(a <= t < b for a, b in windows)

# ---------------------------------------------------------------- building blocks
SIMPLE_NAMES = {"orch": "Planner", "cart": "Cart fixer", "disc": "Discount builder", "rev": "Checker"}

def node_html(nid, kf, t=None, selected=False, simple=False):
    n = dict(NODES[nid])
    if simple:
        n["name"] = SIMPLE_NAMES[nid]
    anim = kf is not None
    tint = n["tint"]
    icon = mark(18) if n.get("icon") == "mark" else CHEV1
    style = f"left:{n['x']}px;top:{n['y']}px"
    if anim and n["spawn"] is not None:
        s = n["spawn"]; dx = NODES["orch"]["x"] - n["x"]; dy = NODES["orch"]["y"] - n["y"]
        fly = kf.raw(f"0%,{pct(s)}{{opacity:0;transform:translate({dx}px,{dy}px) scale(.45);animation-timing-function:cubic-bezier(0.16,1,0.3,1)}}"
                     f"{pct(s + 0.15)}{{opacity:1}}{pct(s + 0.8)},100%{{opacity:1;transform:none}}")
        style += f";animation:{fly}"
    elif not anim and t is not None and n["spawn"] is not None:
        s = n["spawn"]
        if t < s:
            return ""
        if t < s + 0.8:  # mid-flight frame for the storyboard
            f = (t - s) / 0.8
            dx = (NODES["orch"]["x"] - n["x"]) * (1 - f); dy = (NODES["orch"]["y"] - n["y"]) * (1 - f)
            style += f";transform:translate({dx:.0f}px,{dy:.0f}px) scale({0.45 + 0.55 * f:.2f});opacity:{0.4 + 0.6 * f:.2f}"
    # rings and state lines
    rings, lines = [], []
    work_w = [(a, b) for a, b, k, _ in n["states"] if k == "work"]
    wait_w = [(a, b) for a, b, k, _ in n["states"] if k == "wait"]
    done_w = [(a, b) for a, b, k, _ in n["states"] if k == "done"]
    if anim:
        for a, b in work_w:
            rings.append(f'<span class="beamring" style="opacity:{1 if a <= SNAP < b else 0};animation:spin 2.4s linear infinite,{kf.window(a, b)}"></span>')
        for a, b in wait_w:
            rings.append(f'<span class="ring ring-wait" style="{kf.win(a, b)}"></span>')
        for a, b in done_w:
            rings.append(f'<span class="ring ring-done" style="{kf.win(a, b)}"></span>')
        for a, b, k, txt in n["states"]:
            lines.append(f'<span class="st st-{k}" style="{kf.win(a, b, lift=True)}">{STATE_ICON[k]}<span>{txt}</span></span>')
        tok = f'<span class="node-tok num">{n["tok"]}</span>'
    else:
        tt = SNAP if t is None else t
        cur = next(((k, txt) for a, b, k, txt in n["states"] if a <= tt < b), None)
        if cur is None:
            cur = ("queued", "Starting")
        k, txt = cur
        if k == "work": rings.append('<span class="beamring"></span>')
        if k == "wait": rings.append('<span class="ring ring-wait"></span>')
        if k == "done": rings.append('<span class="ring ring-done"></span>')
        lines.append(f'<span class="st st-{k}">{STATE_ICON[k]}<span>{txt}</span></span>')
        tok = f'<span class="node-tok num">{n["tok"]}</span>'
    if simple:
        tok = ""
    cur_attr = ' aria-current="true"' if selected else ""
    model = "" if simple else f'<div class="node-model">{n["model"]}</div>'
    return (f'<div class="node" role="listitem" tabindex="0"{cur_attr} style="{style}">{"".join(rings)}'
            f'<div class="node-head"><span class="tile" style="color:var(--{tint});background:var(--{tint}-bg)">{icon}</span>'
            f'<div style="min-width:0"><div class="node-name">{n["name"]}</div>{model}</div>{tok}</div>'
            f'<div class="node-state">{"".join(lines)}</div></div>')

def ghost_html(gid, kf, t=None):
    n = NODES[gid]; g0 = GHOSTS[gid]; g1 = n["spawn"] + 0.6
    if kf is None:
        if t is None or not (g0 <= t < g1):
            return ""
        anim = ""
    else:
        anim = f";{kf.win(g0, g1, lift=True)}"
    return (f'<div class="ghost" style="left:{n["x"]}px;top:{n["y"]}px{anim}">'
            f'<b>{n["name"]}</b><span>{GHOST_TEXT[gid]}</span></div>')

def edges_html(kf, t=None):
    out = ['<svg class="edges" viewBox="0 0 940 640" aria-hidden="true">']
    for eid, e in EDGES.items():
        cls = "edge edge-spawn" if e.get("spawn") else "edge"
        if kf is not None:
            dr = kf.raw(f"0%,{pct(e['draw'])}{{stroke-dashoffset:1;opacity:1}}{pct(e['draw'] + 0.8)},{pct(T - 0.4)}{{stroke-dashoffset:0;opacity:1}}100%{{opacity:0;stroke-dashoffset:0}}")
            if e.get("spawn"):
                dr = kf.window(e["draw"], T - 0.4)
            base = 0 if e["draw"] + 0.8 <= SNAP else 1
            out.append(f'<path class="{cls}" pathLength="1" d="{e["d"]}" style="stroke-dashoffset:{base};opacity:{1 if e["draw"] <= SNAP else 0};animation:{dr}"></path>')
            for a, b, direction in e["beams"]:
                fl = "flow" if direction == "f" else "flow-rev"
                done = " beam-done" if eid == "e6" else ""
                out.append(f'<path class="beam{done}" pathLength="1" d="{e["d"]}" style="opacity:{1 if a <= SNAP < b else 0};animation:{fl} 1.4s linear infinite,{kf.window(a, b)}"></path>')
        else:
            tt = SNAP if t is None else t
            if tt < e["draw"]:
                continue
            frac = min(1.0, (tt - e["draw"]) / 0.8)
            out.append(f'<path class="{cls}" pathLength="1" d="{e["d"]}" style="stroke-dashoffset:{1 - frac:.2f}"></path>')
            for a, b, direction in e["beams"]:
                if a <= tt < b:
                    done = " beam-done" if eid == "e6" else ""
                    out.append(f'<path class="beam{done}" pathLength="1" d="{e["d"]}" style="stroke-dashoffset:.55;animation:flow 1.4s linear infinite"></path>')
    out.append("</svg>")
    return "".join(out)

def final_html(kf, t=None, simple=False):
    style = "left:335px;top:556px;width:270px"
    if kf is not None:
        style += f";{kf.win(FINAL_AT, T - 0.4, lift=True)}"
    elif (SNAP if t is None else t) < FINAL_AT:
        return ""
    label = "Your answer is ready" if simple else "Final answer"
    return (f'<a href="#answer" class="node" style="{style};flex-direction:row;align-items:center;gap:10px;text-decoration:none;padding:12px 14px">'
            f'<span class="ring ring-done"></span><span class="tile" style="color:var(--done);background:var(--done-soft)">{svg(I["check"], 16, 2.4)}</span>'
            f'<span style="display:flex;flex-direction:column;gap:2px"><span class="node-name">{label}</span>'
            f'<span style="color:var(--text-2);font-size:12px">Branch <span class="code">agent-fleet/64bf9d24</span></span></span></a>')

def approval_html(kf, t=None, simple=False):
    a, b, press = APPROVAL
    if kf is not None:
        wrap = kf.win(a, b, lift=True)
        allow = f"animation:{kf.raw(f'0%,{pct(press)}{{transform:none;filter:none}}{pct(press + 0.08)}{{transform:scale(.96);filter:brightness(1.12)}}{pct(press + 0.25)},100%{{transform:none;filter:none}}')}"
    else:
        tt = SNAP if t is None else t
        if not (a <= tt < b):
            return ""
        wrap = allow = ""
    title = "A helper wants to delete test cache files" if simple else "code-reviewer wants to run a command that deletes files"
    return (f'<div role="alert" style="position:absolute;left:24px;right:24px;top:16px;z-index:3;{wrap}">'
            f'<div style="display:flex;flex-wrap:wrap;gap:12px 16px;align-items:center;padding:12px 14px;border-radius:12px;'
            f'background:var(--needs-bg);border:1px solid var(--needs-line);box-shadow:var(--shadow)">'
            f'<span style="color:var(--needs);display:flex">{svg(I["shield"], 18)}</span>'
            f'<div style="flex:1 1 360px;min-width:0;display:flex;flex-direction:column;gap:4px">'
            f'<span style="color:var(--needs);font-weight:600;font-size:14px">{title}</span>'
            f'<code style="font:12.5px var(--font-code);color:var(--text)">rm -rf .pytest_cache &amp;&amp; python -m pytest -q</code></div>'
            f'<div style="display:flex;gap:8px"><button type="button" class="btn">Deny</button>'
            f'<button type="button" class="btn btn-primary" style="{allow}">Allow</button></div></div></div>')

def toast_html(kf, t=None):
    a, b, press = TOAST
    if kf is not None:
        wrap = kf.win(a, b, lift=True)
        btn = f"animation:{kf.raw(f'0%,{pct(press)}{{transform:none;filter:none}}{pct(press + 0.08)}{{transform:scale(.96);filter:brightness(1.1)}}{pct(press + 0.25)},100%{{transform:none;filter:none}}')}"
    else:
        tt = SNAP if t is None else t
        if not (a <= tt < b):
            return ""
        wrap = btn = ""
    return (f'<div style="position:absolute;left:16px;right:16px;bottom:72px;max-width:560px;margin:0 auto;z-index:3;{wrap}">'
            f'<div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;padding:12px 14px;border-radius:12px;background:var(--surface);'
            f'border:1px solid var(--line-strong);box-shadow:var(--shadow)">'
            f'<div style="flex:1 1 200px;display:flex;flex-direction:column;gap:2px"><span style="font-weight:600;font-size:14px;color:var(--text)">The plan is ready</span>'
            f'<span style="font-size:13px;color:var(--text-2)">3 agents, 1 question answered</span></div>'
            f'<a class="btn" href="#plan">Review the plan</a><button type="button" class="btn btn-primary" style="{btn}">Approve and build</button></div></div>')

def stage_html(kf, t=None, selected="cart", simple=False, extra=""):
    parts = [edges_html(kf, t)]
    for g in GHOSTS:
        parts.append(ghost_html(g, kf, t))
    parts.append('<div role="list" aria-label="Agents">')
    for nid in NODES:
        parts.append(node_html(nid, kf, t, selected=(nid == selected), simple=simple))
    parts.append("</div>")
    parts.append(final_html(kf, t, simple))
    parts.append(extra)
    return "".join(parts)

def stepper_html(kf, t=None):
    items = []
    for i, (label, a, b) in enumerate(STEPS):
        if kf is not None:
            on = f'<span class="sp-on" style="{kf.win(a, b)}"></span>'
            col = kf.raw(f"0%,{pct(a)}{{color:var(--text-3)}}{pct(a + .2)},{pct(b)}{{color:var(--text)}}{pct(b + .2)},100%{{color:var(--text-2)}}" if b < T else
                         f"0%,{pct(a)}{{color:var(--text-3)}}{pct(a + .2)},100%{{color:var(--text)}}")
            still = "var(--text)" if a <= SNAP < b else ("var(--text-2)" if SNAP >= b else "var(--text-3)")
            style = f' style="color:{still};animation:{col}"'
            cur = ""
        else:
            tt = SNAP if t is None else t
            active = a <= tt < b
            on = f'<span class="sp-on" style="opacity:{1 if active else 0}"></span>'
            colr = "var(--text)" if active else ("var(--text-2)" if tt >= b else "var(--text-3)")
            style = f' style="color:{colr}"'
            cur = ' aria-current="step"' if active else ""
        sep = f'<span class="chev">{svg(I["chevr"], 14)}</span>' if i else ""
        items.append(f'<li{cur}>{sep}<span class="sp"{style}>{on}<span>{label}</span></span></li>')
    return f'<ol class="stepper" aria-label="Run steps">{"".join(items)}</ol>'

STATUS_STYLE = {"plan": ("var(--text-2)", "var(--surface-3)"), "work": ("var(--live)", "var(--live-soft)"),
                "wait": ("var(--needs)", "var(--needs-bg)"), "done": ("var(--done)", "var(--done-soft)")}
def status_html(kf, t=None):
    if kf is not None:
        spans = []
        for a, b, k, txt in STATUS:
            c, bg = STATUS_STYLE[k]
            spans.append(f'<span class="pill" style="position:absolute;right:0;top:0;color:{c};background:{bg};{kf.win(a, b)}">{STATE_ICON[k] if k != "plan" else SPIN}{txt}</span>')
        return f'<span role="status" style="position:relative;display:inline-block;width:150px;height:28px">{"".join(spans)}</span>'
    tt = SNAP if t is None else t
    a, b, k, txt = next(s for s in STATUS if s[0] <= tt < s[1])
    c, bg = STATUS_STYLE[k]
    return f'<span role="status" class="pill" style="color:{c};background:{bg}">{STATE_ICON[k] if k != "plan" else SPIN}{txt}</span>'

def stream_html(kf, t=None):
    rows = []
    for i, (s, ic, txt, clock) in enumerate(STREAM):
        if kf is not None:
            k = kf.name("ty")
            kf.css.append(f"@keyframes {k}{{0%,{pct(s)}{{opacity:0;transform:translateY(8px);clip-path:inset(0 100% 0 0)}}"
                          f"{pct(s + .25)}{{opacity:1;transform:none}}{pct(s + .6)},{pct(T - .4)}{{opacity:1;transform:none;clip-path:inset(0 0 0 0)}}100%{{opacity:0;clip-path:inset(0 0 0 0)}}}}")
            st = f' style="opacity:{1 if s <= SNAP else 0};animation:{k} {T}s linear infinite"'
        else:
            tt = SNAP if t is None else t
            if tt < s:
                continue
            st = ""
        col = "var(--done)" if ic == "check" else "var(--text-2)"
        rows.append(f'<li class="step"{st}><span class="ico" style="color:{col}">{svg(I[ic], 12, 2)}</span><span>{txt}</span><time class="num">{clock}</time></li>')
    first = STREAM[0][0]
    empty = ('<p style="margin:0;padding:8px 0;font-size:13px;color:var(--text-3)">cart-coder starts after you approve the plan. '
             'Its steps show here as it works.</p>')
    if kf is not None:
        empty = empty.replace('<p style="', f'<p style="position:absolute;inset:0 0 auto 0;{kf.win(0, first)};')
    elif (SNAP if t is None else t) >= first:
        empty = ""
    return (f'<div style="position:relative;min-height:276px">{empty}'
            f'<ol aria-label="cart-coder activity" style="list-style:none;margin:0;padding:0">{"".join(rows)}</ol></div>')

def diff_html(kf, t=None):
    rows = []
    for s, kind, txt in DIFF:
        cls = {"ctx": "dl", "add": "dl dl-add", "del": "dl dl-del"}[kind]
        sign = {"ctx": " ", "add": "+", "del": "−"}[kind]
        if kf is not None:
            st = f' style="{kf.win(s, T - .4, lift=True)}"'
        else:
            if (SNAP if t is None else t) < s:
                continue
            st = ""
        txt = txt.replace("&", "&amp;").replace("<", "&lt;")
        rows.append(f'<div class="{cls}"{st}><b>{sign}</b>{txt}</div>')
    return "".join(rows)

def tokens_html(kf, t=None):
    segs, legend = [], []
    for name, tint, final, pts in TOKENS:
        w = final / TOTAL * 100
        if kf is not None:
            frames = "".join(f"{pct(s)}{{transform:scaleX({v / final:.3f})}}" for s, v in pts) + f"{pct(T - .4)}{{transform:scaleX(1)}}100%{{transform:scaleX(0)}}"
            an = f";transform-origin:left;animation:{kf.raw(frames)}"
        else:
            an = ""
        segs.append(f'<span style="width:{w:.2f}%;height:8px;display:block"><span style="display:block;height:8px;border-radius:2px;background:var(--{tint}){an}"></span></span>')
        legend.append(f'<span><i class="sw" style="background:var(--{tint})"></i>{name} <span class="num" style="color:var(--text)">{final}k</span></span>')
    if kf is not None:
        tick = kf.raw("0%{--tok:0}" + f"{pct(3.0)}{{--tok:96}}{pct(10.6)}{{--tok:158}}{pct(15.6)}{{--tok:192}}{pct(T - .4)}{{--tok:{TOTAL}}}100%{{--tok:{TOTAL}}}")
        total = f'<span class="ticker num" style="animation:{tick}"></span>'
    else:
        total = f'<span class="num">{TOTAL}k tokens</span>'
    return (f'<div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px 24px">'
            f'<div style="display:flex;flex-direction:column;gap:2px;min-width:120px"><span style="font-size:12px;color:var(--text-3)">This run</span>'
            f'<span style="font-size:19px;font-weight:600;color:var(--text)">{total}</span></div>'
            f'<div style="flex:1 1 360px;min-width:0;display:flex;flex-direction:column;gap:8px">'
            f'<div style="display:flex;gap:2px;width:100%;background:var(--surface-2);border-radius:3px">{"".join(segs)}</div>'
            f'<div class="legend">{"".join(legend)}</div></div>'
            f'<div style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--text-2)">'
            f'<span style="display:inline-flex;gap:6px;align-items:center">{svg(I["folder"], 13)}<span class="code" style="color:var(--text)">D:\\Projects\\af-q-plan</span></span>'
            f'<span style="display:inline-flex;gap:6px;align-items:center">{svg(I["branch"], 13)}<span class="code" style="color:var(--text)">agent-fleet/64bf9d24</span></span></div></div>')

TICK_CSS = ("@property --tok{syntax:'<integer>';inherits:false;initial-value:" + str(TOTAL) + "}"
            ".ticker{counter-reset:tok var(--tok)}.ticker::after{content:counter(tok) \"k tokens\"}")

def topbar(mode_seg=True, simple=False):
    seg = (f'<div class="seg" role="tablist" aria-label="View"><a href="#" role="tab"{" aria-current=\"page\"" if simple else ""}>Simple</a>'
           f'<a href="#" role="tab"{"" if simple else " aria-current=\"page\""}>Detailed</a></div>') if mode_seg else ""
    return (f'<header style="display:flex;flex-wrap:wrap;align-items:center;gap:10px 20px;padding:10px 24px;border-bottom:1px solid var(--line);background:var(--surface)">'
            f'<a href="#" style="display:flex;align-items:center;gap:10px;color:var(--text);text-decoration:none"><span style="color:var(--text)">{mark(22)}</span>'
            f'<span style="font-size:15px;font-weight:600;letter-spacing:-0.01em">Agent Fleet</span></a>'
            f'<nav aria-label="Main" style="display:flex;gap:2px"><a class="nav" href="#" aria-current="page" style="color:var(--text);background:var(--surface-2)">Runs</a>'
            f'<a class="nav" href="#">Agents</a><a class="nav" href="#">Settings</a></nav>'
            f'<div style="display:flex;gap:8px;margin-left:auto;align-items:center">{seg}'
            f'<button type="button" class="btn btn-icon" aria-label="Switch light and dark">{svg(I["sun"], 16)}</button>'
            f'<button type="button" class="btn btn-primary">New run</button></div></header>')

def run_header(kf, t=None, title="Fix cart remove, add discount codes"):
    return (f'<div style="display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:12px 24px;padding:16px 24px 12px">'
            f'<div style="display:flex;flex-direction:column;gap:6px;min-width:0">'
            f'<nav aria-label="Breadcrumb" style="font-size:13px;color:var(--text-3)"><a href="#">Runs</a> / <span class="code">64bf9d24</span></nav>'
            f'<h1 style="margin:0;font-size:23px;line-height:1.2;font-weight:600;letter-spacing:-0.01em;color:var(--text)">{title}</h1></div>'
            f'<div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px 16px">{stepper_html(kf, t)}{status_html(kf, t)}'
            f'<button type="button" class="btn">Cancel run</button></div></div>')

def canvas_controls():
    return (f'<div style="position:absolute;left:16px;bottom:16px;display:flex;gap:6px;z-index:2">'
            f'<button type="button" class="btn btn-icon" aria-label="Zoom out" style="background:var(--surface)">{svg(I["minus"], 16)}</button>'
            f'<button type="button" class="btn btn-icon" aria-label="Zoom in" style="background:var(--surface)">{svg(I["plus"], 16)}</button>'
            f'<button type="button" class="btn btn-icon" aria-label="Fit the graph" style="background:var(--surface)">{svg(I["fit"], 16)}</button>'
            f'<label style="display:inline-flex;align-items:center;gap:8px;padding:0 12px;border-radius:9px;border:1px solid var(--line-strong);background:var(--surface);font-size:13px;color:var(--text-2);min-height:36px">'
            f'<input type="checkbox" checked style="accent-color:var(--live)"> Follow live</label></div>'
            f'<div class="legend legend-canvas" style="position:absolute;right:16px;bottom:24px;z-index:2">'
            f'<span><i class="sw" style="border:1.5px dashed var(--line-strong)"></i>Planned</span>'
            f'<span><i class="sw" style="border:1.5px solid var(--live)"></i>Working</span>'
            f'<span><i class="sw" style="border:1.5px solid var(--needs)"></i>Waits for you</span>'
            f'<span><i class="sw" style="border:1.5px solid var(--done)"></i>Done</span></div>')

def side_panel(kf, t=None):
    n = NODES["cart"]
    return (f'<aside class="panel" aria-label="Selected agent" style="flex:1 1 360px;max-width:420px;min-width:0;display:flex;flex-direction:column">'
            f'<div style="display:flex;align-items:center;gap:12px;padding:14px 16px">'
            f'<span class="tile" style="color:var(--a1);background:var(--a1-bg)">{CHEV1}</span>'
            f'<div style="flex:1;min-width:0"><div style="font-weight:600;font-size:15px;color:var(--text)">cart-coder</div>'
            f'<div style="font-size:12px;color:var(--text-3)">Fix Cart.remove for an unknown sku</div></div>'
            f'<span class="node-model">sonnet</span></div>'
            f'<nav class="tabs" aria-label="Agent views"><a class="tab" href="#" aria-current="page">Activity</a><a class="tab" href="#">Files</a><a class="tab" href="#">Brief</a></nav>'
            f'<div style="padding:8px 16px 4px">{stream_html(kf, t)}</div>'
            f'<div style="padding:8px 16px 16px;display:flex;flex-direction:column;gap:8px">'
            f'<div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0;font-size:14px;font-weight:600;color:var(--text)">Files changing</h2>'
            f'<a href="#" style="font-size:13px">Open the diff</a></div>'
            f'<div class="diff"><div style="display:flex;justify-content:space-between;padding:8px 12px;border-bottom:1px solid var(--line);font:12px var(--font-code);color:var(--text-2)">'
            f'<span>shop/cart.py</span><span class="num" style="color:var(--add)">+4 −1</span></div><div style="padding:6px 0">{diff_html(kf, t)}</div></div></div></aside>')

def page(title, tokens, body, extra_css="", kf=None, w=1440, h=960, stamp="app screen"):
    css = BASE_CSS.replace("@@TOKENS@@", tokens)
    stampline = (f"/* Hallmark · checked: 2026-12-16 · genre: modern-minimal · shape: {stamp} · theme: brand B Formation (inherited) · v2.0.0\n"
                 " * critique: the live spawn graph is the screen's one object; lime means alive (working, action), colour elsewhere is state\n"
                 " * answered F24: graph nodes keep edge plus shadow; the edge reads on the dot grid, the shadow lifts nodes above the lines */\n")
    allcss = stampline + css + TICK_CSS + extra_css + ("".join(kf.css) if kf else "")
    return (f'<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>{title}</title>\n'
            f'<meta name="description" content="Agent Fleet concept: {title}">\n<script src="./support.js"></script>\n</head>\n<body>\n<x-dc>\n<helmet>\n{FONTS}\n<style>\n{allcss}\n</style>\n</helmet>\n'
            f'{body}\n</x-dc>\n<script type="text/x-dc" data-dc-script data-props=\'{{"$preview":{{"width":{w},"height":{h}}}}}\'>\n'
            f'class Component extends DCLogic {{\n  renderVals() {{\n    return {{}};\n  }}\n}}\n</script>\n</body>\n</html>\n')

def live_run(tokens, title, animated=True):
    kf = KF() if animated else None
    loop = ""
    if animated:
        loop = f";animation:{kf.raw('0%{opacity:0}1.5%,97.5%{opacity:1}100%{opacity:0}')}"
    body = (f'<div style="min-height:960px;background:var(--page);color:var(--text);font-family:var(--font-ui);font-size:14px;display:flex;flex-direction:column">'
            f'{topbar()}<main class="tl" style="width:100%;max-width:1440px;margin:0 auto;box-sizing:border-box;display:flex;flex-direction:column">'
            f'{run_header(kf)}'
            f'<div style="display:flex;flex-wrap:wrap;gap:16px;padding:0 24px 24px;align-items:stretch">'
            f'<section aria-label="Live graph of the run" style="flex:999 1 640px;min-width:0;display:flex;flex-direction:column;gap:12px">'
            f'<div class="panel graphbox">'
            f'<div class="stage" style="{loop[1:] if loop else ""}">{stage_html(kf)}</div>{approval_html(kf)}{toast_html(kf)}{canvas_controls()}</div>'
            f'<div class="panel" style="padding:14px 16px">{tokens_html(kf)}</div></section>'
            f'{side_panel(kf)}</div></main></div>')
    return page(title, tokens, body, kf=kf, h=1080)


# ---------------------------------------------------------------- more boards
def shell(tokens, title, inner, kf=None, simple=False, h=960, extra_css=""):
    body = (f'<div style="min-height:{h}px;background:var(--page);color:var(--text);font-family:var(--font-ui);font-size:14px;display:flex;flex-direction:column">'
            f'{topbar(simple=simple)}<main class="tl" style="width:100%;max-width:1440px;margin:0 auto;box-sizing:border-box;display:flex;flex-direction:column">{inner}</main></div>')
    return page(title, tokens, body, kf=kf, h=h, extra_css=extra_css)

def plan_panel():
    agents = []
    for nid in ("cart", "disc", "rev"):
        n = NODES[nid]
        agents.append(f'<li style="display:grid;grid-template-columns:28px minmax(0,1fr) auto;gap:10px;align-items:start;padding:10px 0;border-top:1px solid var(--line)">'
                      f'<span class="tile" style="color:var(--{n["tint"]});background:var(--{n["tint"]}-bg)">{CHEV1}</span>'
                      f'<span style="display:flex;flex-direction:column;gap:2px;min-width:0"><span class="node-name">{n["name"]}</span>'
                      f'<span style="color:var(--text-2);font-size:13px">{GHOST_TEXT[nid]}</span></span>'
                      f'<span class="node-model" style="padding-top:2px">{n["model"]}</span></li>')
    return (f'<aside class="panel" aria-label="Plan review" style="flex:1 1 360px;max-width:420px;min-width:0;display:flex;flex-direction:column">'
            f'<div style="padding:16px 16px 12px;display:flex;flex-direction:column;gap:4px"><h2 style="margin:0;font-size:17px;font-weight:600;color:var(--text)">Review the plan</h2>'
            f'<p style="margin:0;color:var(--text-2);font-size:13px;line-height:1.5">The orchestrator split your task into 3 agents. They start when you approve.</p></div>'
            f'<div style="margin:0 16px;padding:12px;border-radius:10px;background:var(--needs-bg);border:1px solid var(--needs-line);display:flex;flex-direction:column;gap:8px">'
            f'<span style="color:var(--needs);font-weight:600;font-size:13px;display:inline-flex;gap:6px;align-items:center">{svg(I["msg"], 14)}A question for you</span>'
            f'<span style="font-size:13px;color:var(--text)">What should <span class="code">Cart.remove</span> do with an unknown sku?</span>'
            f'<div style="display:flex;flex-wrap:wrap;gap:6px"><button type="button" class="btn" style="min-height:32px;font-size:13px;border-color:var(--needs-line)">Raise ValueError</button>'
            f'<button type="button" class="btn" style="min-height:32px;font-size:13px;border-color:var(--needs-line)">Do nothing</button></div></div>'
            f'<div style="padding:14px 16px 0"><h3 style="margin:0 0 6px;font-size:13px;font-weight:600;color:var(--text)">Assumptions</h3>'
            f'<ul style="margin:0;padding-left:18px;color:var(--text-2);font-size:13px;line-height:1.6"><li>Discount codes live in <span class="code">shop/discounts.py</span>.</li>'
            f'<li>The tests run with <span class="code">python -m pytest -q</span>.</li></ul></div>'
            f'<div style="padding:14px 16px 0"><h3 style="margin:0 0 4px;font-size:13px;font-weight:600;color:var(--text)">Agents</h3>'
            f'<ul style="list-style:none;margin:0;padding:0">{"".join(agents)}</ul></div>'
            f'<div style="margin-top:auto;padding:16px;display:flex;flex-wrap:wrap;gap:8px;border-top:1px solid var(--line)">'
            f'<button type="button" class="btn btn-primary" style="flex:1 1 auto">Approve and build</button>'
            f'<button type="button" class="btn">Ask for changes</button><button type="button" class="btn">Copy the briefs</button></div></aside>')

def plan_board():
    t = 2.0
    inner = (run_header(None, t) +
             f'<div style="display:flex;flex-wrap:wrap;gap:16px;padding:0 24px 24px;align-items:stretch">'
             f'<section aria-label="Planned agents" style="flex:999 1 640px;min-width:0">'
             f'<div class="panel graphbox"><div class="stage">{stage_html(None, t, selected=None)}</div>{canvas_controls()}</div></section>'
             f'{plan_panel()}</div>')
    return shell(DARK, "Plan review, dark", inner, h=1000)

NARR = [(0.3, "plan", "The planner is reading your project."), (2.6, "plan", "It split your task into 3 jobs."),
        (3.0, "work", "3 helpers started work."), (6.0, "work", "The cart fixer is changing shop/cart.py."),
        (10.6, "done", "Two helpers finished. All their tests pass."), (12.4, "wait", "The checker needs your OK to delete test cache files."),
        (14.6, "work", "You allowed it. The checker runs all the tests."), (15.8, "done", "Done. Your answer is ready.")]

def simple_board():
    kf = KF()
    rows = []
    for s_, k, txt in NARR:
        c = {"plan": "var(--text-2)", "work": "var(--live)", "done": "var(--done)", "wait": "var(--needs)"}[k]
        rows.append(f'<li style="display:flex;gap:10px;align-items:flex-start;padding:8px 0;font-size:15px;line-height:1.45;{kf.win(s_, T - .4, lift=True)}">'
                    f'<span style="color:{c};display:flex;padding-top:3px">{STATE_ICON[k] if k != "plan" else svg(I["clock"])}</span><span>{txt}</span></li>')
    answer = (f'<div style="margin-top:auto;padding:16px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:10px;{kf.win(FINAL_AT, T - .4, lift=True)}">'
              f'<span style="font-weight:600;font-size:16px;color:var(--text)">Your answer</span>'
              f'<p style="margin:0;font-size:14px;line-height:1.55;color:var(--text-2)">Cart.remove now stops on an unknown sku, and the shop has discount codes. All 22 tests pass.</p>'
              f'<div style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" class="btn btn-primary">Open the answer</button>'
              f'<button type="button" class="btn">Open the folder</button></div></div>')
    side = (f'<aside class="panel" aria-label="What is happening" style="flex:1 1 340px;max-width:400px;min-width:0;display:flex;flex-direction:column">'
            f'<div style="padding:16px 16px 4px"><h2 style="margin:0;font-size:17px;font-weight:600;color:var(--text)">What is happening</h2></div>'
            f'<ol aria-live="polite" style="list-style:none;margin:0;padding:4px 16px 16px">{"".join(rows)}</ol>{answer}</aside>')
    loop = f"animation:{kf.raw('0%{opacity:0}1.5%,97.5%{opacity:1}100%{opacity:0}')}"
    inner = (f'<div style="padding:20px 24px 12px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:12px">'
             f'<div style="display:flex;flex-direction:column;gap:6px"><h1 style="margin:0;font-size:23px;font-weight:600;letter-spacing:-0.01em">Fix cart remove, add discount codes</h1>'
             f'<span style="color:var(--text-2);font-size:14px">Your helpers work in <span class="code">D:\\Projects\\af-q-plan</span></span></div>{status_html(kf)}</div>'
             f'<div style="display:flex;flex-wrap:wrap;gap:16px;padding:0 24px 24px;align-items:stretch">'
             f'<section aria-label="Your helpers at work" style="flex:999 1 640px;min-width:0">'
             f'<div class="panel graphbox"><div class="stage" style="{loop}">{stage_html(kf, simple=True, selected=None)}</div>'
             f'{approval_html(kf, simple=True)}{toast_html(kf)}</div></section>{side}</div>')
    return shell(LIGHT, "Simple view, light", inner, kf=kf, simple=True, h=1010)

def frame(t, n, title, text):
    return (f'<figure style="margin:0;display:flex;flex-direction:column;gap:10px;min-width:0">'
            f'<div class="panel" style="overflow:hidden;padding:8px 0"><div class="stage" style="zoom:.48">{stage_html(None, t, selected=None)}</div></div>'
            f'<figcaption style="display:grid;grid-template-columns:24px minmax(0,1fr);gap:10px">'
            f'<span class="num" style="width:24px;height:24px;border-radius:7px;background:var(--surface-3);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:600">{n}</span>'
            f'<span style="display:flex;flex-direction:column;gap:2px"><b style="font-size:14px;font-weight:600">{title}</b>'
            f'<span style="color:var(--text-2);font-size:13px;line-height:1.5">{text}</span></span></figcaption></figure>')

def spawn_board():
    frames = [
        (1.8, "Plan", "Dashed outlines show the agents the plan needs. Nothing runs yet."),
        (3.45, "Spawn", "Each agent flies out of the orchestrator to its slot in 700 ms, 300 ms apart. Its line draws behind it."),
        (8.0, "Work", "A light runs round each working agent. Lime pulses carry briefs down the lines."),
        (13.0, "Wait", "The agent that needs you turns orange. The approval bar opens above the graph."),
        (16.6, "Answer", "Teal means done. A teal pulse runs to the final answer, which grows out of the formation."),
    ]
    cells = "".join(frame(t, i + 1, a, b) for i, (t, a, b) in enumerate(frames))
    spec = (f'<div class="panel" style="padding:16px 18px;display:flex;flex-direction:column;gap:10px;font-size:13px;line-height:1.55;color:var(--text-2)">'
            f'<b style="font-size:14px;color:var(--text);font-weight:600">Motion rules</b>'
            f'<span>One focal moment: the spawn. Ease <span class="code">cubic-bezier(0.16,1,0.3,1)</span>.</span>'
            f'<span>State changes fade in 250 ms. Exits are faster than entrances.</span>'
            f'<span>Pulses loop every 1.4 s and stop while an approval waits.</span>'
            f'<span>Reduced motion: no flight, no pulses, no spinning light. State colour and text still change.</span>'
            f'<span>Colour is state only: lime works, orange waits for you, teal is done, red failed.</span></div>')
    body = (f'<div style="min-height:900px;background:var(--page);color:var(--text);font-family:var(--font-ui);padding:32px;box-sizing:border-box">'
            f'<h1 style="margin:0 0 4px;font-size:23px;font-weight:600">The formation: how a run comes alive</h1>'
            f'<p style="margin:0 0 24px;color:var(--text-2);font-size:14px">Five moments from one run. The live boards play the full 18-second loop.</p>'
            f'<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:28px 24px">{cells}{spec}</div></div>')
    return page("The formation, storyboard", DARK, body, w=1440, h=900, stamp="app screen storyboard")

def states_board():
    skel_nodes = "".join(f'<div class="skel shimmer" style="position:absolute;left:{x}px;top:{y}px;width:216px;height:84px;border-radius:14px"></div>'
                         for x, y in ((362, 36), (122, 236), (602, 236), (362, 404)))
    loading = (f'<div class="panel" style="overflow:hidden;min-height:300px;display:flex;align-items:center"><div class="stage" style="zoom:.34">'
               f'<svg class="edges" viewBox="0 0 940 640" aria-hidden="true">'
               + "".join(f'<path class="edge" style="stroke:var(--skel)" d="{EDGES[e]["d"]}"></path>' for e in ("e1", "e2", "e3")) +
               f'</svg>{skel_nodes}</div></div>')
    def card(title, text, inner):
        return (f'<section style="display:flex;flex-direction:column;gap:10px;min-width:0"><h2 style="margin:0;font-size:15px;font-weight:600">{title}</h2>'
                f'<p style="margin:0;color:var(--text-2);font-size:13px;line-height:1.5">{text}</p>{inner}</section>')
    empty = (f'<div class="panel" style="min-height:300px;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center">'
             f'<span style="color:var(--text-3)">{mark(40)}</span><b style="font-size:16px;font-weight:600">No runs yet</b>'
             f'<span style="color:var(--text-2);font-size:13px;line-height:1.5;max-width:300px">Describe a task. The orchestrator plans it, then you watch each agent work here.</span>'
             f'<button type="button" class="btn btn-primary">New run</button></div>')
    error = (f'<div class="panel" style="min-height:300px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;gap:12px;padding:24px;background:var(--fail-bg);border-color:var(--fail-line)">'
             f'<span style="color:var(--fail);display:inline-flex;gap:8px;align-items:center;font-weight:600">{svg(I["x"], 16, 2.2)}The runner is not running</span>'
             f'<span style="color:var(--text);font-size:13px;line-height:1.5">Agents cannot start. Start the runner in a terminal:</span>'
             f'<code style="font:13px var(--font-code);padding:8px 10px;border-radius:8px;background:var(--surface);border:1px solid var(--line)">pnpm dev:runner</code>'
             f'<div><button type="button" class="btn">Check again</button></div></div>')
    failed = (f'<div class="panel" style="min-height:300px;box-sizing:border-box;position:relative;padding:24px;display:flex;align-items:center;justify-content:center">'
              f'<div class="node" style="position:relative">'
              f'<span class="ring ring-fail"></span><div class="node-head"><span class="tile" style="color:var(--a2);background:var(--a2-bg)">{CHEV1}</span>'
              f'<div style="min-width:0"><div class="node-name">discount-coder</div><div class="node-model">sonnet</div></div><span class="node-tok num">31k</span></div>'
              f'<div class="node-state"><span class="st st-fail">{STATE_ICON["fail"]}<span>2 of 9 tests fail</span></span></div>'
              f'<div style="position:relative;display:flex;flex-wrap:wrap;gap:6px"><button type="button" class="btn" style="min-height:32px;font-size:13px">Retry agent</button>'
              f'<button type="button" class="btn" style="min-height:32px;font-size:13px">See the error</button></div></div></div>')
    body = (f'<div style="min-height:420px;background:var(--page);color:var(--text);font-family:var(--font-ui);padding:32px;box-sizing:border-box">'
            f'<h1 style="margin:0 0 20px;font-size:23px;font-weight:600">The graph in every state</h1>'
            f'<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px">'
            + card("Loading", "The shape of the graph shows while the run loads.", loading)
            + card("Empty", "The first screen teaches what a run is.", empty)
            + card("Error", "The error says what broke and how to fix it.", error)
            + card("Agent failed", "The node turns red and keeps its next steps on it.", failed)
            + '</div></div>')
    css = (".shimmer{background:linear-gradient(90deg,var(--skel) 0%,var(--surface-3) 50%,var(--skel) 100%);background-size:200% 100%;animation:sh 1.6s linear infinite}"
           "@keyframes sh{from{background-position:200% 0}to{background-position:-200% 0}}@media (prefers-reduced-motion:reduce){.shimmer{animation:none}}")
    return page("Graph states", DARK, body, w=1440, h=480, extra_css=css)

if __name__ == "__main__":
    out = {"LiveRun": live_run(DARK, "Live run, dark"), "LiveRunLight": live_run(LIGHT, "Live run, light"),
           "PlanReview": plan_board(), "SimpleView": simple_board(), "Formation": spawn_board(), "GraphStates": states_board()}
    for k, v in out.items():
        open(os.path.join(OUT, k + ".dc.html"), "w", encoding="utf-8", newline="\n").write(v)
    print("ok", list(out))
