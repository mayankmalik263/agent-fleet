# Start from an empty folder

For the coding agent doing the setup, when the audit found an empty folder. The rules in `openfactory guide setup` hold here too: ask
nothing, make nothing up. You set up how the work goes. The program comes with the first job, once the person says what they want.
`openfactory` below means `npx --yes github:AgentlyLabs/openfactory#v1.33.0`.

`openfactory new` has put the building blocks in place: `AGENTS.md` with how the work goes, the file that points Claude Code to it, `factory/`
with a page for each role and each workflow, a file for each role in `.claude/agents/`, and `.gitignore`. It started Git too. Your part is short:

1. **Look that they are there** (`git status`). One is missing because the sandbox refused it? The command printed its text: write it yourself. Git
   didn't start? The person runs `git init`. That stops nothing else.
2. **Leave them as they are.** The part "First job" waits for the program, and "How we work" holds from the first change on.
3. **Run the audit** (`openfactory`). The rows that need a program fail until the first job is done. That is right: leave them, and write no answer
   and no empty file to make them pass.
4. **Report in a few lines:** what is there now, how many rows pass, that the rest come with the program, that the agent merges by itself once the check is green and a
   second agent finds nothing open, and anything that waits on them. Say that `openfactory lead` opens a chat with the one who leads, once the new files are committed. End with:
   **"What do you want to build?"**
