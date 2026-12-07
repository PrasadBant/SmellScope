# Functional acceptance matrix

Each row names a user-visible control or flow, the expected behaviour, how it was verified, and the result.
"E2E" means a Playwright spec in `frontend/e2e/` run against a real backend with isolated storage
(no mocked results). "Crawl" means a scripted click-through of every non-destructive control on every route
that recorded zero console errors and zero failed HTTP requests. Rows marked **Not covered** are stated
as such rather than assumed to work.

| Workspace | Control / flow | Expected | Verification | Result |
|---|---|---|---|---|
| Shell | Sidebar, stepper, tabs, back navigation | Seven workspaces route correctly | E2E `shell.spec.ts` | Pass |
| Shell | Theme Light/Dark/System | Applies immediately, persists, no flash | E2E `shell.spec.ts` | Pass |
| Shell | Offline operation | No requests to external hosts | E2E `shell.spec.ts` | Pass |
| Shell | Cancel running audit | Cooperative stop, truthful state, nothing published | E2E `shell.spec.ts` | Pass |
| Settings | Detail level basic/advanced | Persists across reload | E2E `shell.spec.ts` | Pass (effect on each screen **not covered**) |
| Dataset | Upload valid file | Listed by backend, selectable | E2E `dataset.spec.ts` | Pass |
| Dataset | Upload invalid file | Rejected, Continue disabled | E2E `dataset.spec.ts` | Pass |
| Dataset | Health check | Infinite / non-numeric cells reported exactly | E2E `dataset.spec.ts` | Pass |
| Audit | Class selector | Smell scores change to the selected class's backend values | E2E `audit.spec.ts` | Pass |
| Audit | Compare Published toggle | Toggles literature comparison | E2E `audit.spec.ts` | Pass |
| Audit | Baseline partitions | Each card shows its own partition; locked test sealed | E2E `audit.spec.ts` | Pass (defect found and fixed: wrong field names) |
| Audit | SFI / GGI steps | Quote measured z, gap, grouping honestly | E2E `audit.spec.ts`, `findings.spec.ts` | Pass |
| Audit | Log table and stage filter | Matches backend log entries | E2E `audit.spec.ts` | Pass |
| Audit | Re-run | New run, old run kept | E2E `audit.spec.ts` | Pass |
| Findings | Tabs, class selector, action buttons | Navigate and show selected class | E2E `findings.spec.ts` | Pass |
| Findings | Scorecards, categories, conclusion | Backend scores; UNMAPPED stays unknown; conclusion derived from flags | E2E `findings.spec.ts` | Pass (defects found and fixed) |
| Improvement | Selection shortcuts, checkboxes, refresh, evidence | Agree with backend | E2E `improvement.spec.ts` | Pass |
| Remediation | Preview, apply, rollback | Matches backend; rollback restores original | E2E `improvement.spec.ts`, `rsm.spec.ts` | Pass (rollback defect fixed) |
| Remediation | RSM BLOCK / WARN | Reason shown, apply disabled / ack required | E2E `rsm.spec.ts` | Pass |
| Verification | Comparison, downloads, registry | Reflect the active repair; honest empty state | E2E `verification.spec.ts` | Pass |
| Verification | Final evaluation | One explicit action, recorded, replay idempotent | E2E `final-evaluation.spec.ts` | Pass |
| Reports | Generate, download, open offline | Self-contained HTML, hostile labels escaped, no scripts, no network | E2E `reports.spec.ts` | Pass |
| Reports | Final-evaluation section | "Not performed" until recorded, then lists protocol | E2E `reports.spec.ts` | Pass |
| History | List, active marker, reopen run | Restores active run, opens Findings | E2E `reports.spec.ts` | Pass |
| All routes | Click-through of non-destructive controls | No console or HTTP errors | Crawl | Pass |
| Dataset | Preprocessing step controls | — | — | **Not covered** by a strict spec |
| Overview | Status rows and single next action | Derived from the backend (dataset, audit, findings, improvement, verification); next action opens the right workspace | E2E `workstation.spec.ts` (`next-action`) | Pass |
| Shell | Narrow-screen navigation | Menu button opens an overlay drawer; Escape, overlay click and navigation close it; no horizontal scroll at 390 px; permanent sidebar at 1440 px | E2E `shell.spec.ts` | Pass |
| All routes | Text contrast (WCAG AA 4.5:1; 3:1 large) | Computed colour vs composited background, every route and tab, both themes | E2E `accessibility.spec.ts` | Pass (hover, focus and modal states **not covered**) |
| All routes | Accessible names and keyboard focus | Every visible button, link and input has a name; Tab reaches a control with a visible indicator | E2E `accessibility.spec.ts` | Pass (full tab-order audit **not covered**) |
| Workflow | Seven scientific scenarios | See `VALIDATION.md` | `tests/workflows/test_scenarios.py` (real backend) | Pass |

## Verified baseline (final run)

| Suite | Result |
|---|---|
| Backend pytest (`tests/`) | 259 passed |
| Frontend Vitest | 61 passed |
| `tsc --noEmit`, production build | clean |
| Playwright (isolated server, full suite, run three times) | 30 passed each time |

Defects found by this integrated run and fixed in the same commit:

| Defect | Evidence | Fix |
|---|---|---|
| Comparison score deltas guessed their unit from magnitude: 87.5 → 88.2 displayed as "+71.00pp", 34.9 → 33.9 as "-95.00pp" | Screenshot of `/comparison` in the failing Verification spec | `DeltaChip` takes an explicit unit (points / pp / count) and direction; row and column counts are uncoloured |
| Final-evaluation protocols were keyed by `split_hash`, which covers only row ids and seed, so a different dataset with the same row count looked like its locked test had already been exposed (blocked with a "new protocol" demand) | Verification spec failed whenever an earlier spec had finalized an equal-size dataset; `tests/server/test_final_evaluation.py::test_a_different_dataset_with_the_same_split_hash_is_a_separate_partition` | Protocols are keyed by a partition scope = split hash + dataset content hash; the record stores its scope at creation |
| `workstation.spec.ts` asserted a label renamed earlier ("Baseline Test F1") | Playwright failure | Spec follows the new label |

Commit `b5fd4de` was made while one unit test (a renamed card title) was failing; `6a5fb9e` repaired it. History was not rewritten; the current combined tree passes everything above.
