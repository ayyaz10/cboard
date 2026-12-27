# Final Release Candidate Verification

Date: 2026-12-23  
Latest authoritative verification: 2026-12-25; historical results below are superseded by the final section.  
Candidate: `G:\git_repos\calculators-release-candidate-final-2026-12-23`  
Git status: standalone directory with no `.git` metadata; `git rev-parse --show-toplevel` fails in the candidate, confirming it is not linked to the main workspace.  
Verdict: **NO-GO**

## Verification evidence

Checks were run in the requested order.

| Command | Result |
|---|---|
| `npx playwright test --workers=1` | 86 passed, 40 failed of 126; duration 14.3 minutes. The full run used a synthetic candidate-local `.env.local` and dummy key. Authenticated fixtures still rendered the sign-in page. The temporary file was removed after test runs. A focused eight-test habit run and a one-test retry also failed on the same fixture/authentication state. |
| `npm run build` | Passed after fixing the candidate source-encoding check, missing output-directory creation in the PWA plugin, a missing dashboard Realtime adapter module, and an invalid `useSavedFoods` import. Vite emitted large-chunk warnings; the largest listed chunk was 1,034.62 kB. |
| `npm run verify:pwa` | Passed: 98 public assets, valid icons, manifest, scope and integrity hashes. Build fingerprint `f088446ff619d2c0d79e`. |

Focused regression checks: `node --test scripts/pwa-build.test.js src/services/realtimeSubscription.test.js` passed 3/3.

## Candidate corrections

- Replaced five corrupted Profile page strings with correctly encoded punctuation; the existing `npm run check:source` build gate passes.
- `scripts/pwa-build.js` now creates its output directory before writing manifest and service worker files. The regression test calls `buildPwa` with a missing nested output directory and verifies both generated files.
- Added the missing `src/services/realtimeSubscription.js` used by `TodayDashboard.jsx`; table filters remain user-scoped and the unsubscribe handle is idempotent. Added a synthetic adapter test.
- Changed `useSavedFoods` to call the existing user-scoped `getRecipes` export.

## Gemini provider routes

Candidate source contains four Gemini-backed Edge Functions: `parse-recipe`, `parse-finance`, `nutrition-label`, and `estimate-recipe-fibre`. They can make provider calls if deployed with server-side `GEMINI_API_KEY` configured. Each handler verifies the caller's Supabase user. Their deployment and secret configuration were not checked. No provider request was made and the routes were not disabled.

## Release blockers and remaining evidence

- Resolve the authenticated Playwright fixture/session mismatch and rerun the full 126-test suite with one worker. Do not suppress or skip failing cases.
- Complete the read-only production compatibility audit described in `RELEASE_CANDIDATE_MANIFEST.md`; no production access was performed.
- Keep CB-BKP-001 P0 and backup/restore deferred. The legacy Backup/Restore entry is removed from the candidate profile page.
- Confirm product approval for the four existing Gemini-backed routes if the release policy requires those calls to be disabled; do not infer deployment state from source.
- Review oversized production chunks before release.

No production access, migration, restore, deployment, commit, or push occurred. The independent release-readiness plan was not present as a separate file in the candidate directory; the candidate manifest was the available scope and release-plan record.

## Auth fixture diagnostic follow-up â€” 2026-12-24

- Command: `npx playwright test --config playwright.auth-diagnostic.config.js tests/ui/habit-responsive.spec.js --workers=1 --grep "remains usable at 360px"` with a temporary config enabling trace, failure screenshot, and retained video, plus synthetic candidate-local Supabase settings. Result: **1 failed** at the existing signed-in heading assertion; the sign-in screen remained visible.
- The candidate fixture derives `sb-127-auth-token` from the synthetic loopback URL. The installed Supabase client derives its default key from the URL hostname's first label using the same format. The fixture's `expires_at` was one hour ahead, and the synthetic JWT expiry was also in the future; no token values are recorded here.
- A temporary token-free browser storage probe observed the seed but no subsequent read of that exact storage key. Captured console output contained only Vite connection and React DevTools informational messages; no browser error was observed. App modules loaded successfully. Mocked Supabase responses are not represented in the HAR network entries.
- These observations do not distinguish an unconfigured/stale Vite environment from a different runtime storage key or another session-hydration path. Root cause remains **unconfirmed**. No application or test-fixture correction was retained, no assertions were changed, and no authenticated related tests or full-suite rerun were performed.
- Temporary environment/config files and trace/error-context artifacts containing fixture source were removed after inspection. Port 4173 had no listener after the run. Release verdict remains **NO-GO**.
## 2026-12-24 â€” Dedicated-port authenticated test diagnosis

- Candidate boundary: the candidate has no `.git` directory. Port 4173 and dedicated port 4179 had no listening process before the run; there was no 4173 owner or working directory to inspect.
- Server isolation: Playwright launched Vite from the candidate working directory with `--host 127.0.0.1 --port 4179 --strictPort` and `reuseExistingServer: false`. A temporary BOM-free `.env.local` contained synthetic loopback Supabase configuration only; the file and temporary Playwright config were removed after the run.
- Run: one 360px habit test, one worker, trace enabled, screenshot on failure, video retained. Result: 1 failed by the 30-second `page.goto` timeout before the test reached its signed-in UI assertions.
- Trace evidence: observed origins were only `http://127.0.0.1:4179` and its local Vite WebSocket. No Supabase origin/request was observed. Forty-two local requests completed with HTTP 200; 37 local module requests were still unresolved when navigation timed out. The screenshot is blank. Therefore this run did not establish the browser's Supabase storage-key selection or session hydration.
- Artifacts retained under `test-results/auth-dedicated-port/habit-responsive-Habit-Imp-99a0d--UI-remains-usable-at-360px/`: failure screenshot, video, trace, and Playwright error context. The artifacts are diagnostic only; no token values were copied into this record.
- Assessment: an earlier trace reported a runtime storage key different from the fixture-derived key, but this dedicated-port run did not reproduce that observation because app modules failed to finish loading. The key mismatch remains unconfirmed as the root cause of the current failure. No app or fixture change was made. A candidate-specific Claude report was not available in the candidate files inspected.
- Verdict remains **NO-GO**. Next diagnostic step is to explain why Vite module requests remain pending in the isolated run, then repeat the test with token-free auth-key/session telemetry. Do not change auth fixtures or application behavior until the mismatch is reproduced.

## 2026-12-24 â€” Full candidate Playwright run on isolated 4179

- Command: `npx playwright test --config playwright.auth-full-4179.config.js --workers=1`. The temporary config launched Vite with `npm run dev -- --host 127.0.0.1 --port 4179 --strictPort`, `cwd` set to this candidate, and `reuseExistingServer: false`. The normal 30-second test timeout and assertions were unchanged. Trace, screenshots, and video were retained on failure.
- Environment: temporary candidate-local `.env.local` used only synthetic `http://127.0.0.1:59321` Supabase configuration and a synthetic anon-key placeholder. No real `.env` values were opened. After the run, `.env.local` and the temporary Playwright config were absent, and port 4179 had no listener.
- Result: **114 passed, 12 failed, 0 skipped; 126 total; 790,619.866 ms (~13m10.6s)**. JSON report: `test-results/auth-full-4179/report.json`; failure artifacts: `test-results/auth-full-4179/artifacts/`.
- The previously failing 360px Habit Improvement test passed in 5.5 seconds with the warmed Vite cache. This supports cold Vite module-loading delay as an explanation for the earlier navigation timeout, but does not prove the previously reported storage-key mismatch or explain all suite failures.

Failure groups from the report:

1. **Receipt ledger row absent after save â€” 2 tests.** `finance-receipt-import.spec.js` could not find the saved Corner Market row; `finance-receipt-items.spec.js` could not find the saved ALDI row. Both failed after their save dialogs closed. This is reproducible in this suite run; the product-versus-fixture cause is not yet established.
2. **Today/dashboard test timeout â€” 6 tests.** Desktop Today layout, receipt draft sign-out cleanup, calendar settings, integration disconnect, My Life summaries, and backup summary/dry-run exceeded the unchanged 30-second limit. Traces and screenshots are retained. The desktop layout screenshot shows the dashboard rendered; the timeout traces do not establish one shared underlying cause.
3. **Dashboard control/accessibility assertions â€” 4 tests.** The skip link was not found; the Profile tab locator was not found while checking selected state; the dashboard navigation test found one theme selector where it expected none; and the floating controls test could not find â€œShow timers.â€ These are distinct failed expectations; no source fix was attempted without a focused root-cause review.

No application or test source was changed. The earlier NO-GO verdict remains. Follow-up should first reproduce the two receipt-row failures and inspect the six dashboard timeout traces individually; then review the four control/accessibility failures against current intended UI behavior. Keep backup and production compatibility gates unchanged.

## 2026-12-24 release-readiness triage stop

Reconciled the retained Playwright JSON report at `test-results/auth-full-4179/report.json`: 114 passed, 12 failed, 0 skipped (126 total). These counts match the runner summary. The failures span two receipt-save row assertions, six dashboard-related 30-second test timeouts, and four distinct dashboard/UI assertions. The available evidence does not establish a shared root cause for the timeouts or confirm whether the non-timeout failures are application defects or stale test expectations. Per the release-readiness instruction to stop when causes are unclear or tests repeatedly hang, no code/test changes or further suite runs were made. The release verdict remains **NO-GO**. The production compatibility audit and deployment/rollback checklist already recorded in the candidate manifest remain preparation only; no production access or deployment occurred.

## 2026-12-24 Playwright failure reconciliation and verification

The retained 2026-12-24 report originally recorded 114 passed, 12 failed, and 0 skipped. Each failure was checked against the candidate manifest and source before correction:

1. **Receipt import ledger row absent** (`finance-receipt-import.spec.js`): the test used 2026-11-18 while `Transactions` defaults to the real current month, December 2026. The transaction saved correctly but was filtered from the visible list. Added a Playwright clock fixed at 2026-11-18 for that test.
2. **Itemized receipt row absent after reload** (`finance-receipt-items.spec.js`): same stale November fixture date against the December current-month filter. Added the same fixed test clock. No Finance application change was needed.
3. **Skip link expectation**: candidate `PageShell` has no skip link or `#app-shell-module-content`; it ships top-level module navigation. Replaced the unshipped skip-link assertion with keyboard-focusable module-link coverage.
4. **Desktop Today timeout**: test looked for account controls in `.global-nav-sidebar-footer`; candidate `PageShell` renders the account menu in the top header. Updated the test to use `.profile-menu` and retain the sign-out assertion.
5. **Receipt draft sign-out timeout**: the private draft cleanup is present in `clearPrivateLocalData`; only the test's drawer-footer account locator was stale. Updated the locator to the shipped header profile menu and retained owner scoping, sign-out cleanup, and unrelated-preference preservation assertions.
6. **Calendar settings timeout**: candidate profile navigation uses section anchors (`#connected-apps`), not ARIA tabs. Updated the test to navigate through the shipped section link and retain calendar selection/save coverage.
7. **Gmail/Calendar disconnect timeout**: same stale tab assumption. Updated to the candidate's Connected apps section link; retained independence and refresh assertions.
8. **My Life timeout**: the My Life summary checks passed; the final account-menu lookup expected the removed sidebar. Updated only that sign-out path to the header profile menu.
9. **Profile tabs assertion**: the manifest candidate ships a Profile page with section links, not persistent internal tabs. Replaced tab/backup panel assumptions with responsive section navigation, profile save, password mismatch feedback, integration disclosure, theme persistence, and deep-link checks.
10. **Backup export/dry-run timeout**: export and restore UI are explicitly deferred and excluded by the candidate manifest. Replaced the test with assertions that Profile exposes no backup/restore action, file input, or backup summary.
11. **Dashboard navigation theme assertion**: the old test expected the shell to omit header theme/account controls and to have a permanent sidebar. Candidate source puts theme and profile controls in the header and uses a mobile navigation drawer. Replaced those expectations with desktop header, account-menu, theme, mobile drawer, Escape/focus return, and module navigation coverage.
12. **Scroll/timer test**: `.app-shell-content`, desktop sidebar, and mobile-visible scroll-control selectors do not exist in this candidate; its scroll control is hidden below 768px. Replaced these checks with the actual `.page-shell-layout` and desktop scroll behavior. Separately, a delayed synthetic `focus_sessions` response reproduced the “Show timers” miss: `getActiveFocusSession()` could resolve after a newer `cboard:focus-session-changed` event and overwrite it with `null`. `ReminderProvider` now preserves a newer event over the older initial load, with a controlled regression test.

Candidate files changed in this verification pass:

- `src/features/focusTimer/ReminderProvider.jsx`
- `tests/ui/finance-receipt-import.spec.js`
- `tests/ui/finance-receipt-items.spec.js`
- `tests/ui/today-dashboard.spec.js`

Verification evidence, run sequentially in this candidate:

| Check | Result |
|---|---|
| Focused receipt regression run | 4 passed across the two receipt specs |
| Focused dashboard/profile/timer regressions | Final rerun passed 3/3; the complete Playwright run below also covered all revised dashboard cases |
| `npx playwright test --config <temporary isolated 4183 config> --workers=1` | **127 passed, 0 failed, 0 skipped**, 7.8 minutes |
| `node --test --test-concurrency=1` | **1,218 passed, 0 failed, 0 skipped**, 45.824 seconds |
| `npm run build` | Passed; source encoding check passed. Vite retains large-chunk warnings; largest generated JS chunk was 1,034.63 kB. |
| `npm run verify:pwa` | Passed: 98 public assets, icons, manifest, scope and integrity hashes; fingerprint `8a4eea9ca2fe65d4e4a0`. |

The full Playwright run used one worker, candidate Vite on loopback port 4183, and temporary synthetic local Supabase settings. Afterward the temporary Playwright config and `.env.local` were removed and port 4183 had no listener. The existing listener on port 4173 belonged to the main workspace and was not changed.

The prior 114/12 result remains as historical evidence and is superseded by this 127/0 run. No production access, migration, restore, commit, push, or deployment occurred. The release verdict remains **NO-GO**: the read-only production compatibility audit has not been performed, deployed state of the four existing Gemini-capable routes is unknown, and CB-BKP-001 remains P0 with backup/restore deferred.

## 2026-12-25 Gemini default-off candidate overlay and final verification

Candidate scope added exactly eight files: handler and focused test pairs for `parse-recipe`, `parse-finance`, `nutrition-label`, and `estimate-recipe-fibre`. Each handler requires server-side `GEMINI_ENABLED=true` after caller authentication and before quota reservation/provider invocation. Missing or false flag returns a safe 503; authenticated behavior is preserved. Tests use injected provider mocks and prove missing-flag requests make zero provider calls, zero quota reservations, and unauthenticated calls remain 401. No client code, migration, receipt Gemini feature, live provider request, or production setting changed. The overlay list contains 76 non-empty paths and the candidate has no `.git` linkage.

Candidate-only tests and checks, run sequentially:

| Check | Result |
|---|---|
| Four Gemini handler suites | 19 passed, 0 failed |
| `node --test --test-concurrency=1` | 1,222 passed, 0 failed, 0 skipped |
| `npx playwright test --config=playwright.release-isolated.config.js --workers=1` | 127 passed, 0 failed, 0 skipped; 8.2 minutes; Vite used 127.0.0.1:4184, `reuseExistingServer=false`, and 30-second test timeout |
| `npm run build` | Passed; source encoding check passed; 4,860 modules transformed. Vite retained large-chunk warning; largest JS chunk 1,034.63 kB. |
| `npm run verify:pwa` | Passed; 98 public assets; fingerprint `8a4eea9ca2fe65d4e4a0` |

The first Playwright process stopped at test-file setup because PowerShell wrote a UTF-8 BOM in the temporary `.env.local`; no test cases ran in that attempt. Rewriting that synthetic loopback-only file as BOM-free UTF-8 allowed the complete run above. The temporary `.env.local` and `playwright.release-isolated.config.js` were removed after the run; port 4184 had no listener. No real credentials or Supabase endpoint were used.

### Production compatibility and security status

Available owner-provided evidence records production migration versions through `202610230001`; 13 later candidate migration files still need exact schema-postcondition reconciliation. The production column and privilege exports were capped at 100 rows and policy output is absent, so current column/grant/RLS compatibility is not established. No migration was replayed. The available Finance RPC evidence is catalog metadata only; its body was not supplied here, so authentication/ownership, SQL construction, concurrency, and search-path safety remain unverified. The broad `202612200001` and narrow `202612260001` privilege migrations overlap; select one after verifying deployed migration state rather than replaying both.

All four Gemini handlers are disabled by default in candidate source and locally tested. This does not change already deployed production functions. The four function updates still require an approved production rollout with `GEMINI_ENABLED` false and read-only post-deployment endpoint verification. Backup/restore remains excluded, restore remains disabled, and CB-BKP-001 remains P0 in the main backlog.

**Release verdict: NO-GO for production release.** Candidate-specific checks are green. The remaining blockers are incomplete read-only production schema/RLS/ACL evidence and unverified deployment of the Gemini-off handlers. No production access, migration, provider request, commit, push, or deployment occurred.
