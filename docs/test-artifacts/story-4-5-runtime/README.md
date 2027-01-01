# Story 4.5 running UI captures

The [interactive review](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-12-05-story-4-5-running-review.html) selects 80 Chromium captures from the packaged API, Web and PostgreSQL. All accounts and visits are synthetic. The original captures use application revision `14e34f30f2a525a44af1bfc9b838c6e2c83dd41a`, with later states and replacements identified below. The reference links and sizes are inventoried in the [Phase 0 evidence](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-12-04-story-4-5-visual-evidence.md).

| Opened state | Light | Dark |
| --- | --- | --- |
| S-27 empty at 390 × 844 | [Capture](S-27-empty-390-light.webp) | [Capture](S-27-empty-390-dark.webp) |
| S-27 saved draft at 390 × 844 | [Capture](S-27-draft-390-light.webp) | [Capture](S-27-draft-390-dark.webp) |
| S-27 confirmation error at 390 × 844 | [Capture](S-27-error-390-light.webp) | [Capture](S-27-error-390-dark.webp) |
| S-27 concurrent edits at 1440 × 1024 | [Capture](S-27-conflict-1440-light.webp) | [Capture](S-27-conflict-1440-dark.webp) |
| I-05 keyboard focus at 390 × 844 | [Capture](I-05-focus-390-light.webp) | [Capture](I-05-focus-390-dark.webp) |
| S-17 long statement at 390 × 844 | [Capture](S-17-submitted-long-390-light.webp) | [Capture](S-17-submitted-long-390-dark.webp) |
| S-17 exact acknowledgement at 390 × 844 | [Capture](S-17-read-390-light.webp) | [Capture](S-17-read-390-dark.webp) |
| S-17 restricted at 390 × 844 | [Capture](S-17-restricted-390-light.webp) | [Capture](S-17-restricted-390-dark.webp) |
| S-27 cancelled at 390 × 844 | [Capture](S-27-closed-390-light.webp) | [Capture](S-27-closed-390-dark.webp) |
| S-02 neutral session expiry at 390 × 844 | [Capture](S-02-expiry-390-light.webp) | [Capture](S-02-expiry-390-dark.webp) |

Opened the empty S-27 and long S-17 captures at 1440 × 1024, 1024 × 768, 768 × 1024, 390 × 844 and 320 × 844 in both themes. Opened the exit dialog, conflict, field error, access refusal, draft, acknowledgement, cancellation and expiry pairs at 1440 × 1024 and 390 × 844. The package checks found no horizontal overflow in the captured states and no Axe violations at 390 × 844 in either theme. The browser test verified focus on the comparison heading, initial focus in the exit dialog, and focus and input restoration after Escape. The expiry screen was exercised against the real Spring Session database and showed no private answer text.

S-27 uses the patient paper shell and exposes the implemented appointment and preparation tabs. S-17 uses the practitioner shell and existing identity banner with a separate authorized record read. Its allergy and source actions belong to their existing record screens. The running acknowledgement is an author/date/version statement. I-05 uses the original editing/exit pattern in the patient shell. The neutral expiry notice implements B1 before returning to the existing sign-in flow. Aymen approved the presented running interface under [UD-149](../../planning-artifacts/decisions-assumptions.md#story-45-running-interface-approval--2026-12-06).

The I-05 keyboard-focus captures were replaced after the review at `f5cea8fed4b0d80786703de1d53837d0b3ea2a14`. The additional S-27 and S-17 loading and failed-read samples were captured and opened at the same revision, at 1440 × 1024 and 390 × 844 in both themes. The capture harness held the preparation read and returned a synthetic 503. Sign-in, booking, recovery after **Réessayer**, and the I-05 interaction ran through the real application. The patient and cabinet shells stayed visible during recovery, and Axe and horizontal overflow checks passed. The focused I-05 action measured at least 48 px.

The [PR #180](https://github.com/Aymenchaghoub/etaye/pull/180) follow-up uses the application sources from `5783b4adf072c1b056f841357fdb36fad54f1d30`. A separate Compose package served the corrected editor on port 4198. The new warning for unsaved text was captured and opened in both themes at 1440 × 1024 ([light](S-27-unsaved-1440-light.webp), [dark](S-27-unsaved-1440-dark.webp)) and 390 × 844 ([light](S-27-unsaved-390-light.webp), [dark](S-27-unsaved-390-dark.webp)). The patient shell and focused field were visible, with no horizontal overflow or Axe violations. The gallery now contains 80 captures and labels this state without a matching offline specimen.

The comparison captures at 1440 × 1024 ([light](S-27-conflict-1440-light.webp), [dark](S-27-conflict-1440-dark.webp)) and 390 × 844 ([light](S-27-conflict-390-light.webp), [dark](S-27-conflict-390-dark.webp)) were replaced with the running application at `e5c8e878b45fbe95a7a39510adb80271924f5271` on port 4202. A real PostgreSQL conflict between two synthetic patient tabs shows the current saved revision, author and date while preserving the original local text. All four captures were opened and passed Axe and horizontal overflow checks. Aymen approved the unsaved-text warning and updated comparison under [UD-150](../../planning-artifacts/decisions-assumptions.md#story-45-final-interface-and-delivery-approval--2026-12-06).

| Follow-up state | Light | Dark |
| --- | --- | --- |
| S-27 loading at 390 × 844 | [Capture](S-27-loading-390-light.webp) | [Capture](S-27-loading-390-dark.webp) |
| S-27 failed read at 390 × 844 | [Capture](S-27-failed-read-390-light.webp) | [Capture](S-27-failed-read-390-dark.webp) |
| S-17 loading at 390 × 844 | [Capture](S-17-loading-390-light.webp) | [Capture](S-17-loading-390-dark.webp) |
| S-17 failed read at 390 × 844 | [Capture](S-17-failed-read-390-light.webp) | [Capture](S-17-failed-read-390-dark.webp) |
