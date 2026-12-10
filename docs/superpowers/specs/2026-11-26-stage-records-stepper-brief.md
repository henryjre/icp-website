# Stage Records: accordion → stepper brief

The Stage Records section (apps/web/src/app/components/stages/*) currently renders one foldable row per stage (accordion). Replace that frame with the stepper + horizontal track from the updated prototype:
`docs/superpowers/specs/2026-11-26-stage-records-prototype.html` (serve the folder and click through: Editor/Client, the three sample elements, Desktop/Mobile, switching steps both directions, adding/editing batches while on a stage).

Keep everything inside a stage exactly as it is now (batch cards, inline add/edit/remove, photos, document, draft + Save record, summary modal, header with View summary). Only the frame changes:

- One white card. Its top band is the stepper (`<ol aria-label="Stages">`, light #fbfcfe band, bottom divider). Three steps, each a button: circle (navy check = recorded, sky ring with number = next to record, filled sky when that step is selected, grey lock = locked and disabled), stage name, date, result badge (or "Not yet recorded" / "After X"). Connector between circles: navy only between two recorded stages; recorded → next is a navy→grey gradient; otherwise grey. Circles have a 4px ring in the band colour so lines stop at the edge.
- Selected step: bold navy name and a single navy underline (3px) that glides between steps (transform + width transition, ~380ms, ease-out); re-measure on resize. `aria-current="step"` on the selected step.
- Below the band: all three stage panels side by side in a horizontal track inside an overflow-hidden window; selecting a step translates the track to that panel (~420ms ease-out) and the window height animates to the selected panel's height; keep it sized with a ResizeObserver while content changes. Inactive panels are `inert`/`aria-hidden`.
- Default selected step: editors → the next stage to record (if any) else the latest recorded; clients → the latest recorded (else the first).
- Locked stage panel: "Available after X." Client + unrecorded: "This stage hasn't been recorded yet."
- The per-stage header (name, date by person, badge) is hidden on wide screens (the stepper already shows it) and shown on narrow screens, where the stepper collapses to circles + short labels "Inspection" / "Receiving" / "Installation" with dates and badges hidden.
- `prefers-reduced-motion`: no glide, no scroll animation, no height animation.
- Remove the accordion-only code (fold rows, chevrons) that is no longer used.

Constraints: branch `feat/element-stage-records`, commit, don't push. No real S3 uploads. Verify with `pnpm build` and a browser pass on the local app (servers may already be running on :4000/:5173 — reuse them; local DB `icp-local-pg` with sample data; logins editor.sample@icp.test / client.sample@icp.test, password Sample123!) at desktop and 375px: step switching both ways, underline glide, track scroll, height follows when adding a batch, client view, locked step disabled.
