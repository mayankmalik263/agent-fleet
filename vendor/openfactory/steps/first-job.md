# The first job in a new project

For the agent that leads, once the person has said what they want to build.

## Done means

All four, or the job isn't finished, however good the page looks:

- One thing works from start to finish, **for everyone who will use it.** What several people share, like bookings, needs one place that holds it: a
  page that saves in each visitor's own browser is not that.
- **One command checks it.** It starts the real program, uses it, and tests each rule that must never be wrong. You saw it pass, and you saw it fail
  with each rule broken in a copy.
- `AGENTS.md` is still there with all its parts, plus Product, Design, Security, Commands and "Check your work". Only "First job" is gone.
- You ran `openfactory check`. What still fails needs the person, like a repo online, and your report says so.

## Steps

1. **Ask only what you can't settle yourself,** in one message, with your best guess for each, so that "yes" is a full answer. Skip what they
   already said. Usually that leaves: who it is for, which rules must never be wrong, and what needs protecting. Pick the stack yourself and
   say why in a sentence, unless they named one. After their answer, build it to the end without more questions.
2. **Write the smallest version that runs.** One thing that works from start to finish, made with the stack's own usual tool and layout. No
   features they didn't ask for. Pin the versions with a lockfile when there are packages.
   If it has a port or saves data, both can be set from outside, so the check can use its own. Two kinds of rules have a trap:
   - **Dates:** "today" is the day in the person's time zone, not in UTC. Let the test set the time and the zone, and try 23:30 and 00:30.
   - **Limits:** two requests at the same moment must not both get the last place. Test it by sending several at once.
3. **Finish `AGENTS.md`** with `openfactory guide build`: Product, Design and Security from their answers, with *(guess)* on what you
   concluded; the commands you ran; and "Check your work". Then take out the part "First job", and nothing else. Write the CI job too: it waits there for the day
   the project gets a remote.
4. **Prove it** with step 4 of `openfactory guide setup`. Run the check, then break each rule in a temporary copy of the program and see the
   check fail. The program already breaks a rule? Then fix the program: it is yours. An audit that passes doesn't show that the program is
   there and runs: only this does.
5. **Report** with step 5 of the same guide. Where the code will live online, schedules and a merge rule on the server need the person: give
   the exact step for each.

`openfactory` here means `npx --yes github:AgentlyLabs/openfactory#v1.33.0`.
