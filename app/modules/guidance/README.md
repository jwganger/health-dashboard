# guidance — the coach layer

**Purpose.** Make the dashboard *decide* things instead of only storing them.
Authoritative spec: `docs/GUIDANCE_SPEC.md`. Research behind it:
`docs/RESEARCH_GUIDANCE.md`.

| file | holds |
|---|---|
| `evidence.ts` | the curated, cited intervention library + the computed star rating |
| `labs.ts` | current lab picture, calculated markers, optimal ranges, percentiles, lab flags, critical values, ask-next list |
| `experiments.ts` | intervention → target marker → review date → verdict, plus the stopped log |
| `coach.ts` | react / direction / drift / recommendations / evaluate / adaptive targets |
| `notify.ts` | the notification queue (hard cap: 2 routine per day) and ntfy delivery |

## The three rules that must survive any edit

1. **A negative trial can never score above 1 star.** `stars()` enforces it. A
   well-run trial showing no effect is strong evidence of no effect.
2. **Contraindicated items are shown, never hidden.** He will hear about
   ashwagandha somewhere else; the dashboard's job is to explain why it's wrong
   for someone with a raised ALT, not to quietly omit it.
3. **Critical values bypass everything**, including the notification cap, and
   say one thing: seek care now.

## Gating test

`tests/modules/guidance.test.ts` — 46 tests built on a sample panel with the same pattern
of flags (the owner's real values are not in this public copy). It proves, among other things, that every documented
hepatotoxic supplement is blocked when ALT is raised, that HPS2-THRIVE's 25,673-person
trial scores 1 star for niacin, and that an experiment with no new blood work
returns "unclear" rather than a guess.

## Updating the evidence library

Update `best` and let `stars()` recompute. **Never hand-edit a rating.** Add a
source URL or don't add the entry — a test enforces this.
