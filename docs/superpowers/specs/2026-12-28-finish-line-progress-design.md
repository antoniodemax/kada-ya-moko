# Finish Line: checklist, progress, weakness, new robot

**Why:** the owner starts many projects and finishes few. They want to see real progress, know
the habit that stops them, and have boxes ticked for them.

**Design (approved 2026-12-28)**
- *Robot:* the headset robot photo, only in Finish Line. Eyes and mouth are drawn live for moods,
  blinking and talking. The start-screen robot is unchanged.
- *Checklist:* the AI splits "done" into 5-8 missing outcomes. On page open, every 3 minutes while
  visible, and on "Check my work", SYNTRA reads new commits. A tick must cite one of those commits;
  the server ignores any that does not. No new commits means no AI call.
- *Progress:* ticked boxes out of all boxes, never an AI estimate. Plus the last 14 days worked.
- *Weakness:* saved, reviewed weekly. The AI words it from counts the server worked out, and picks
  one rule the server can check: no styling commits, or a commit every day. Counted for 7 days,
  from the day after it is set. Earlier weaknesses stay listed with how the rule went.

**Approaches:** manual ticks (easy to cheat) and free AI ticks (guesses) were rejected in favour of
commit proof.

**Non-goals:** rewards, several projects at once, ticking work that is not on GitHub.

**Before going public:** the robot picture is third-party art; check its licence or replace
`surfaces/gui/src/assets/coach-robot.webp`.
