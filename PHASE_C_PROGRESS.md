# Phase C — Proposal workflow

Initial Git inspection found existing modifications to .gitignore, index.html, package.json, src/main.js and vite.config.js. Most application modules, tests, models, benchmarks and starter-kit are untracked. Preserve this working tree including Phases A and B. No staging, commits, downloads or starter-kit edits.

## Plan and acceptance criteria

- [x] C1. Bind previews and exports to current approved inputs. Customer changes require a new preview but allow reuse of an unchanged approved template. Reject stale edits, source changes and unresolved data. Check deterministic rendering with proposal tests.
- [x] C2. Persist and reopen approved dictionaries independently of templates. Invalidate affected approvals on edits. Preserve manual work, original data, structural validation and human review. Verify separate JSON round trips and reuse without inference.
- [x] C3. Exercise Studio in the browser, including switching customers and locales, invalidation, export and reopening. Run all Node suites, six-direction regression, frontend E2E, offline checks and production build.

## Resume

Start at the first unchecked item. Run npm.cmd run build before browser tests because they use dist. Record files, results and issues below after each checkpoint.

Initial checkpoint completed. Only PHASE_C_PROGRESS.md created. No tests yet. Known risks include stale cached previews and dictionary approvals not being bound to saved labels.

## C1 completed

Changed src/proposals/{renderer,templates}.js, src/views/proposalView.js, tests/proposals.test.mjs and this log. Checked saved variant, source and customer again at export, blocked warnings, invalidated stale previews and moved timestamp to JSON download. Rendered output now deep-equal for identical inputs. Studio syntax check and all five proposal tests passed. Next C2. Dictionary persistence and browser checks remain open.

## C2 completed

Changed src/localization/dictionaries.js, src/packs/manager.js, src/proposals/{renderer,templates}.js, src/views/{proposalView,glossaryView}.js, tests/proposals.test.mjs and this log. Glossary & Context now approves complete regional dictionaries separately. Same-locale label changes invalidate dictionary approval. Glossary edits also reset template review. Separate imports restore context, edits and matching approvals, with confirmation before conflicting replacements. Added unit checks and draft race guards. Passed proposal 5, localization 18, pack 5, both view syntax checks. Next C3 browser and full verification. Existing dictionaries require initial approval and snapshots do not authenticate JSON authors.

## C3 verification underway

Changed tests/frontend-e2e.mjs. Preview build passed. Browser E2E passed customer and locale switches, exported JSON content, stale-data rejection, label edit and reapproval, reload and model-free reuse using fixture labels. Localization 18 and proposal 5 passed again. Running pack, evaluation, six-direction, offline and final build in sequence. If interrupted resume at the first outstanding suite.

## C3 completed

Changed tests/frontend-e2e.mjs and this log. All final npm.cmd scripts exited 0. test:e2e passed. test:unit 18, test:proposals 5, test:packs 5, test:eval 4 passed. test:regression passed all six directions plus Marian pivot. test passed offline checks. build passed in 3.01 s with existing large chunk warning. No remaining Phase C tasks. The regional Studio browser test used fixture translations to isolate model-free reuse. No native language quality assessment. No commits or pushes.
