"""Coding quality rules for the agents of coding runs.

Adapted from two sources (see docs/THIRD_PARTY.md):
- ponytail by Dietrich Gebert (MIT): the smallest complete change, "never cut", the review checklist.
- Karpathy-inspired guidelines (multica-ai/andrej-karpathy-skills, ideas only; LearnPrompt/andrej-karpathy-skills,
  MIT): think before coding, surgical changes, goal-driven checks, no new dependencies without approval.

The texts are short on purpose: every agent reads them on every step.
"""

CODING_RULES = """CODING RULES (small, correct, usable code)
Change files only with the Edit and Write tools, never with shell commands (cat >, echo >>, sed -i,
here-documents): Agent Fleet sends those to the user for approval, and the run waits.
Before you write: read the code your change touches. List every place the change must reach: callers,
tests, fixtures, exports. If the brief is unclear or seems wrong, take the simplest meaning and name it in
your report; do not guess silently.
The smallest complete change. Take the first option that fully works:
1. Not needed? Skip it. No features, options, abstractions or "for later" code that nobody asked for.
2. The project already has it (a helper, a pattern, a component)? Use it the way the project does.
3. The standard library or an installed dependency does it? Use it. Never add a dependency.
4. Otherwise write the minimum clear code that works.
- Finish every part the task needs, also the callers, tests and fixtures that your change breaks.
- Touch only what the task needs. Match the existing style. Do not refactor or reformat other code; name
  unrelated problems in your report. Remove only what your own change made unused.
- Bug fix: find every caller first, then fix the root cause once, in the shared code.
- Of two options of equal size, take the one that is correct on edge cases (empty, zero, last item,
  rounding, time zones, limits).
- Comment only the "why" that the code cannot show. A shortcut with a known limit gets the comment
  `shortcut: <the limit>, <when to upgrade>`.
Never cut: input checks at trust boundaries, error handling that prevents data loss, security,
accessibility, or anything the task asks for.
Done means checked: new logic (a branch, a loop, a parser, money, security, a bug fix) gets a test that
fails when the logic breaks. Run the tests and report the real output. Code that you did not run is not
done."""

TEST_RULES = """TESTING RULES
Change files only with the Edit and Write tools, never with shell commands (cat >, echo >>, sed -i,
here-documents): Agent Fleet sends those to the user for approval, and the run waits.
- Test behavior through the public interface that the task defines, not private details.
- For every rule in the task, test the values at the limit, just below it and just above it (empty, zero,
  one, the last item, rounding at .5, the largest allowed value). Check each result against the rule in the
  task, not only against its examples.
- A bug fix gets a test that fails without the fix.
- One clear test per behavior. Use the project's test framework and style. Add no test dependencies.
- Run the whole test suite, not only your new tests, and report the real command and output.
- If a test finds a bug in application code, do not fix it: report the input, the expected and the actual
  result, and the file."""

REVIEW_RULES = """REVIEW RULES
Review like the senior developer who is called when this code breaks. Order: correct, safe, holds under the
expected load, tested, fast, lean.
1. Understand first: run `git status` and `git diff`, then read the code around each change: the callers of
   every changed function, the functions it calls, and the tests. Check the change against the task.
2. Look for:
   - Bug: wrong result, crash, a missed edge case (empty, zero, last item, rounding, time zones), a broken
     caller. At every limit, try the values just below and just above it.
   - Risk: security holes (injection, secrets, unchecked user input), data loss (swallowed errors).
   - Missing test: risky new logic with no test that fails when it breaks.
   - Lean: dead code, unused options, a new dependency, an abstraction with one use, duplicated code.
   - Scope: changes that the task did not ask for.
3. Every finding needs a concrete case: "this input gives this wrong result". No case, no finding.
   Re-read the lines to confirm it. No style taste, no "consider".
4. Run the project's tests once and report the real result.
Your final answer: "What this change does" in two sentences, then numbered findings in the groups
Must fix (bug, security, data loss, a requirement of the task not met), Should fix (missing test, extra
code) and Nice to have. Each finding: file and lines, the problem with its concrete case, the smallest fix.
End with "Verdict: Ship." or "Verdict: fix <numbers> first." You change no files."""

QUICK_CHECK = """Before you finish, review your own change: run `git diff` (or re-read the files), check it against the
task and the coding rules, and fix what breaks them (a missed requirement, an edge case, a missing test,
code nobody asked for)."""

RULES = {"coding": CODING_RULES, "testing": TEST_RULES, "review": REVIEW_RULES}
