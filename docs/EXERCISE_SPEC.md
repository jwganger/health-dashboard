# EXERCISE_SPEC.md — the living-room routine

Designed 2026-08-08 with the owner. The design brief is one sentence he said
before anything else was discussed:

> *"I hate exercising. It does not make me feel good, I don't enjoy any part of
> it, and the only reason we're talking about it now is that I feel that I need
> to do it."*

Everything here optimises for **adherence**, not training effect. A perfect
programme he abandons in week two is worth nothing.

## Locked constraints (all his)

| # | Constraint | Consequence |
|---|---|---|
| 1 | **He will not go to a gym** — nearest is 20 minutes away | Home only. A 40-minute round trip for a 30-minute session guarantees quitting. |
| 2 | **He will not buy anything** until he's sure he'll use it | Bodyweight, a chair, a kitchen counter, a part-filled water jug. |
| 3 | **Everything hurts**; sample age and weight | No floor work — getting up and down is its own obstacle. No jumping, no deep knee flexion. |
| 4 | **5 minutes/day, Mon–Fri, weekends off** — his proposal, and the right one | Week 1 is deliberately below capability. |
| 5 | He'll **walk more at work** rather than schedule cardio | Step target set off his own Garmin average, never a generic 10k. |

## The plan

Four movements, chosen so nothing needs equipment and nothing needs the floor:

| Movement | Why it's here |
|---|---|
| **Sit-to-stands** | Legs and balance. The single most valuable movement on the list — it's what keeps you independent later. |
| **Counter push-ups** | Pushing, at an angle he can actually do. Lower the surface to progress. |
| **Jug rows** | Pulling. A part-filled gallon jug is ~8 lb and he already owns one. Nothing to break, unlike the door-handle version that was considered and rejected as unsafe. |
| **Marching in place** | A little aerobic work to finish. |

12 weeks, growing **reps before rounds**. Two rounds start at week 7 — with reps
dropped, so total work rises without the session feeling brutal. Week 12 is
roughly a gym session's worth of work, done at home, having bought nothing.

Full table: `app/modules/exercise/index.ts` → `PLAN`.

## The rules that matter more than the numbers

1. Stop every set with two or three left in you. Never grind one out.
2. If a week felt hard, **repeat it**. Repeating is normal, not failure.
3. Miss a day and just carry on — no making it up.
4. Stop and call a doctor for chest pressure, unusual breathlessness, or dizziness.
   (Said once, because he's a former smoker in his 40s starting exercise.)

## Progression logic — the part that must not be "optimised" later

- **Advance at 4 of 5 weekdays, not 5.** One missed day must not cost a week, or
  the plan punishes exactly the thing it exists to absorb.
- **Never advance off a hard week.** If most sessions were logged `hard`, the
  week repeats. There is no override for this.
- **Weekends do not break a streak.** Breaking a streak on a scheduled rest day
  would be both wrong and demoralising.
- **Today being unlogged does not zero the streak.** The day isn't over.
- The UI offers "drop back a week" as a normal, unremarkable button.

## Step target

`stepTarget()` takes his own trailing 4-week Garmin average and adds 1,000 —
about ten minutes of walking. It refuses to set a target at all with fewer than
7 days of data rather than inventing one. Once the target is automatic, add
another thousand.

## Where it shows up

- **Dashboard** — one low-key line: week, minutes, done or not.
- **Routine page** — today's movements with instructions, one tap to log with
  how it felt (that answer drives progression), step target, progress, rules.
- **Coach** — the morning direction states the routine plainly and never
  oversells it. Drift only mentions adherence below 50% over 14 days, and phrases
  it as a fact plus the suggestion to drop back a week, never as a scolding.

## Gating test

`tests/modules/exercise.test.ts` — 23 tests. The important ones prove the plan is
forgiving: a missed Wednesday still advances the week, four `hard` sessions do
not, the weekend doesn't break a streak, and no movement anywhere in the 12 weeks
requires getting on the floor.
