# Maintaining LoadCalc

## Data flow

`dist/config/` holds deployment choices. `configuration.js` checks names, ranges, dependencies and extension contracts before the app opens a project. `feature-access.js` maps those choices to routes and commands. `engine-runtime.js` binds the same local method registry to the page, workers and Node adapters. The [customization guide](customization.md) covers the profiles and build command.

```text
project-files → engine.normalize → network.prepare → electrical calculations
                       ↓                   ↓
              project-session       active mode and effective steps
                       ↓                   ↓
                project-store      report-data → printed report
                                           ↓
                          time-series → meter comparison → CSV
```

The browser entry point is `dist/app.js`. It wires up the active modules and owns the current project. The engine accepts plain data. Keep DOM access in the UI modules. The time-series module takes the engine lazily so both modules can initialize in Node and in a browser. Check script order in `index.html`, the worker imports and the browser tests after changing a module dependency.

| Task | Modules under `dist/` |
| --- | --- |
| Project, file and template actions | `app/projects.js`, `app/files.js`, `app/templates.js`. The pending operation lives in `app/dialogs.js` and is released on cancellation. |
| Load edits and sequence changes | `app/loads.js`, `app/sequence.js`. Pure data transforms live in `engine/schedule.js`. |
| Built-in strategies and examples | `engine/methods.js` and `engine/sample.js`. Put deployment-specific rules in `config/methods.js`. |
| Input forms | `editor/equipment.js`, `editor/motor-point.js`, `editor/pump.js`, `editor/duty-picker.js` |
| Reports | `report/basis.js` for formulas, `report/guide.js` for help and `report/print.js` for the printable document |
| CSV and meter comparison | `simulation/csv-jobs.js` and `simulation/measurements-ui.js` |

Use `data-feature` on the script or stylesheet in `index.html` to associate an optional asset with an existing feature switch. Add on-demand files such as Workers to `runtimeFiles` in `scripts/build-profile.cjs`. Preview the resulting build plan with `npm run check:profile -- lite`. Serve the generated directory to check that optional scripts can actually be absent.

- `navigation.js` tracks the last analysis step and scroll position per editing session. History entries carry only a session number and a view name.
- `conditions.js` keeps incomplete supply inputs separate from the project. Save, export and calculation validate those inputs. Opening help or the project library preserves them in memory.
- `load-editor.js` owns the unapplied load draft. Verify type changes by comparing exported load data before and after switching back. The dialog uses the same error formatter as submission.
- `time-series.js` compares electrical inputs for independent cycles within the current session. A comparison never changes an existing cycle. Check both preservation and explicit replacement of individual states.

- Accept only LoadCalc v1 JSON for projects, template libraries, combined backups and engineering parameters. Test direct project objects and standard file exports. Reject unknown formats and missing or incorrect versions.
- Require explicit `network.cases[].steps` for each operating mode. Use `[]` when all loads are off. Match active-mode steps across calculation, storage summaries, sensitivity, profiles and reports. Test an inactive row and a reordered mode.
- Custom algorithms are experimental. Bind the same engine to report, store and simulation adapters. Recompute whenever the algorithm changes. Report missing range data explicitly.
- Check the latest template snapshot at export time. Compare the original edit revision under the write lock. Keep damaged records available for raw download. Recover readable versions into independent copies.
- `trial-service.js` manages sensitivity jobs. `simulation-ui.js` owns simulation and meter requests. `meter-jobs.js` sends large comparisons and CSV exports to a worker. Ignore responses after cancellation or a context change. Test failures, a slow worker and a second request that finishes first.
- Projects, templates, drafts and history are origin-local. Multiple static hosts can distribute application files, but user records do not automatically follow the user. Additional tabs share storage and compete for the same write lock.

## Checking a release

1. Identify a maintainer, private reporting route, fallback operator and supported versions. Confirm names, copyright authority, data sources, licenses, required notices and any material use of AI assistance. Verify the exact files to be made public. Use synthetic examples.
2. Review CI with read-only permissions. Confirm branch protection and release approval in the host. Review changes to pinned Action commits and wheel hashes before merging. Recheck advisories for the selected Node.js, Chromium and Python tool versions. The app has no npm runtime dependencies.
3. Update the development or release version and matching changelog heading. Run all checks in CONTRIBUTING.md. In clean browser profiles, test v1 imports and exports with multiple modes, templates and engineering parameters. Verify that drafts and history reopen correctly.
4. From a clean standalone Git checkout, run `python scripts/package-source.py ../build-a` and repeat with `../build-b`. Use Python 3.10 or newer. The output directories must be outside the checkout. Compare both ZIP SHA-256 values. The JSON manifest records the commit, archive digest and every file digest. Keep one archive per version. This command does not sign, tag or publish the result.
5. Extract the final ZIP in a fresh directory. Run the checks again, start the server, verify the home page, worker scripts, example CSV, both notices and the bilingual print flow. Check the new archive against the approved commit. Verify the tag and signature separately if used.
6. For deployment, retain an immutable copy of the previous static directory and digest. Switch the complete site together. Verify a fresh page load without cached scripts. If reopening a backup fails or results disagree, pause updates, preserve the saved data and switch application files back in an isolated origin first. Follow SECURITY.md before restoring data.

## Diagnosing failures

Record the build, browser, file format, action and any validation code or line number. Avoid sending projects or meter data to logs. Check HTTP status and MIME types for missing assets. A 500 from the local server includes a filesystem error code in the server console. For worker failures, check that the entire static directory was deployed and that the site's policy allows workers from the same origin. Retry with a smaller synthetic input and confirm the printed report marks unavailable trials.

For performance reviews, record the browser and machine, fixed input, median and tail latency, main-thread pauses, cancellation time and memory. Include small projects and a 100,000-row meter series. Keep timing measurements separate from correctness assertions. No cross-platform performance target has been agreed.
