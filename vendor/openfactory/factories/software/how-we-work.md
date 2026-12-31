## How we work
- **One agent leads:** the one the person talks to. It cuts the work into tasks, hands them on where that helps, follows each to the end and
  answers for the result.
- **The roles are kept apart.** No agent holds two of them for the same change.
- **One task, one fresh session,** on its own branch in its own worktree. The parts of one feature join its branch at once. The review and
  the full check run once, before that branch goes to main.
- **Fix the cause.** A bug fix comes with a test that failed before it. When the same kind of problem shows up twice, change the design
  instead of patching it again. Never skip, delete or loosen a test to make it pass.
- **A second agent, in a fresh session that didn't write the change, reviews it before it merges,** a small fix included. It looks for what
  breaks, not for style. A change to what "Security" protects gets two reviewers.
- **After you open a pull request,** read failed checks and comments, fix the cause, and go on until it is through.
- **The agent merges by itself** once the check is green and the review has nothing open. A person decides the merge when the change touches
  something under "Ask first", and as long as no check uses the real program.
- **What the person agreed stays agreed.** Don't ask twice, and don't narrow or delay it without saying so.
- The last message about every change ends with one of these lines: `Reviewed by: <which agent, and what it found>` or `Not reviewed`.
- When a person corrects you, a review finds a real problem, or a check fails for a reason you should have known, add the missing fact to
  the file it belongs in, in the same pull request.

## The factory
`{{home}}/` says how this team is set up. Read your role's page, and follow the page of the work that fits. Give what you hand on the result
wanted, what is left out and how to check it.
- `{{home}}/roles/`: one page for each role, with what it does and never does
- `{{home}}/workflows/`: one page for each kind of work, with its steps, who does each, and where a person comes in

It can be changed: another role, another order, another place where a person decides. To do that:
1. Read `{{run}} guide factory`: it says what a page can hold.
2. Change the page, or add one.
3. Run `{{run}} setup`, which adds the agent files a new role needs.
4. Run `{{run}}` and repair what it finds about `{{home}}/`. Only when that is nothing is the change done.

## Ask first
Reading, tests, builds, edits in this project, branches and the merges above go without asking. Ask before you delete data, send a message,
spend money, change who has access, or do something in production that can't be undone.
