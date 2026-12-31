# Repair a setup

For a coding agent in a project that has a setup already. The goal: what is there is true again. You add nothing new.

`openfactory` below means `npx --yes github:AgentlyLabs/openfactory#v1.33.0`. The rules in `openfactory guide setup` hold here too: ask nothing,
keep what works, commit nothing, never touch the app's code or its tests.

1. Run `openfactory --json` and save it outside the project.
2. Take each ✗ and each !, confirm it yourself, and fix the cause: a command that was renamed gets its new name, a pointer to a file that is gone
   goes, a hook gets the right path. Check in the history what changed (`git log -p -- <file>`) before you decide which side is right.
3. In a temporary copy of the project, without its `.env` files, run the tests, builds, linters and local starts the instructions name. One that
   fails is broken too, even when the audit passes it. **Never run one that reaches out of the copy or deletes:** a deploy, a push, a publish, a
   database reset or migration, anything that sends. Check only that it exists, and list it under "Not checked".
4. Read the instructions against what changed since they were last touched (`git log --since`), and correct what is no longer true.
5. Does the project have `factory/`? A finding there means two pages, or a page and an agent's own file, say different things. Look which one the
   team follows (`git log`), and correct the other. Never add or take out a role to make a finding go: who is on the team is theirs to decide.
6. Run `openfactory --compare <the file from step 1>`, and report with step 5 of `openfactory guide setup`. List what is **missing** as
   well, in one line each: `openfactory setup` adds it.
