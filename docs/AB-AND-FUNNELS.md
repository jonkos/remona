# A/B auto-winner and conversion funnels

## A/B experiments

Each demo can split new sessions 50/50 between variant A and variant B. Variant B can override the opening line and CTA label/URL. Configure in **Editor → Flow & script → A/B experiment**:

- `ab.enabled` — turn the split on/off.
- `ab.openingB`, `ab.ctaLabelB`, `ab.ctaUrlB` — variant B copy.
- `ab.autoWinner` — automatically pick and lock the winning variant once the experiment is decisive.
- `ab.metric` — `completion` (default) or `lead` (lead capture rate).
- `ab.minSessions` — minimum sessions in each variant (default 5, range 2–1000).
- `ab.minLift` — minimum absolute lift in percentage points (default 10, range 0–100).

The experiment has a `startedAt` timestamp. Sessions created before that timestamp are ignored, so resetting starts a clean evaluation window.

### Auto-winner

When a session ends, Remona evaluates the experiment. The evaluation is also available via:

```bash
curl https://remona.example.com/api/flows/<id>/ab
curl -X POST https://remona.example.com/api/flows/<id>/ab/evaluate \
  -H "Authorization: Bearer $REMONA_TOKEN"
curl -X POST https://remona.example.com/api/flows/<id>/ab/reset \
  -H "Authorization: Bearer $REMONA_TOKEN"
```

A winner is ready when both variants have at least `minSessions` and the leader is ahead by at least `minLift` points:

- `completion` — completed/ended sessions divided by sessions.
- `lead` — sessions with a captured visitor email divided by sessions.

With `autoWinner` on, a ready winner is stored on the demo as `ab.winner`, `ab.winnerAt`, `ab.winnerReason`. New sessions (without an explicit `variant` preview) are then assigned to the winning variant, and `variantFlow` serves that variant's copy. Evolving the variant B copy or changing the metric/threshold clears the locked winner when the demo is saved.

`POST /api/flows/:id/ab/evaluate` can also be called manually; it applies the leader when ready and reports `applied` + `message`. Reset clears the winner and restarts the window.

Dashboard **Insights** shows an **A/B experiment** card with both variant rates, the leader/winner, evaluation reason, **Evaluate & apply winner** and **Reset experiment** buttons. The learning plan (`GET /api/learning/plan`) continues to provide a text A/B recommendation.

## Conversion funnels

`GET /api/dashboard/insights` (and `GET /api/v1/insights`) now returns:

- `funnel.stages` — ordered stages `started`, `engaged`, `completed`, `email`, `ready`. Each stage has `count`, `rate_from_start` (percent), `conversion_from_previous` (percent) and `dropoff` (count lost since the previous stage).
- `funnel_by_variant` — the same funnel for each variant with sessions.
- `funnel_by_source` — the funnel for the top five sources/pages.

The Insights view renders a **Conversion funnel** card with proportional bars, per-stage conversion/drop-off and compact tables for funnel by variant and by source. Existing `funnel.started`, `funnel.engaged`, `funnel.completed`, `funnel.email` and `funnel.ready` fields remain for compatibility.

## Notes

- Session creation accepts an explicit `variant: "A" | "B"` for previews even after a winner is locked; otherwise new sessions follow the locked winner.
- Auto-winner only runs when `ab.enabled` and `ab.autoWinner` are on and no winner is locked yet.
- `winnerReason` is stored on the flow and surfaced in the editor and Insights.
