# Changelog

## 0.7.0-dev.1 — Development candidate

- Export the latest saved template library across tabs. Block unreadable template backups and allow private raw download and recovery from a verified nonempty library. Recover readable snapshots from a partially damaged project as separate copies.
- Compact large project and template JSON. Files over 10 MiB require confirmation before reading, up to 24 MiB. Preserve your original browser storage and verify backups in a separate profile before upgrading.
- Reject future formats before editing, align custom load steps with the active mode and disclose incomplete ranges. Bind the report, time-series and store adapters to the same custom engine.
- Move large meter comparisons and CSV exports to a cancellable worker. Reject inconsistent simulation results, show failed trials and allow retry.
- Include static third-party notices, document legacy migration and recovery, and provide deterministic packaging from a clean standalone commit. This build supersedes local development snapshots. It has no production accuracy guarantee.

### Changes since 0.6.0

- Check the version of bare projects with time profiles before migrating mode steps. Reject ambiguous load IDs, invalid power values, empty meter records and calibration underflow.
- Open saved projects even when the browser cannot persist the most recent selection. Show how to reopen them next time.
- Include the MIT notice in `dist/LICENSE.txt` for static deployments and test it against the source license.

- Reject zero pump flow and positive flow below a documented minimum. Record pump or fan condition and flag manufacturer efficiency for review on equipment in service. Leave efficiency unchanged.
- Flag low confidence for MotorMaster+ and quadratic P0 estimates at positive shaft loads below 25%. Keep the existing 30% curve warning.

- Label the ±10% synchronous flow scenario as an assumption about representativeness. Explain interpolation risk and include a validation template with sign counts and a mechanism check.

- Add pump flow provenance, net volume balance and speed ratio estimates at confirmed similar points. Use `pumpFlow` with either direct or pressure-derived head. Report the source of bores or velocities separately and identify missing corrections accepted for calculation.
- Parse 2–64 pump curve rows with `parsePumpCurve`. Use `pumpCurveAt` for efficiency within the flow range. Retain operating head and flag deviations above 15% from curve head. Vary interpolation by a separate ±5% relative engineering assumption at interpolated points.
- Calculate pump head from inlet and outlet pressures with `pumpHead`. Account for elevation, velocity and pipe losses. Preview missing corrections, require confirmation to use partial head and vary flow and the two gauges separately in power trials.
- `representativeDuty` rejects zero flow by default. Direct pump readings allow explicit exclusion of valid zero-flow rows with at least two valid positive-flow rows left. Apply and save to list excluded row numbers in both reports. The result covers normal duty only and cannot establish energy use over the full period.
- Rank Kd, Ku, Kmax, power density and motor inputs together with `projectRanges`. Existing sources determine the trial bands. Reports distinguish interpolation, missing bands and lookup fallback, and explain why simultaneous changes can exceed the single-input envelope.
- Estimate motor input ranges from source-based engineering assumptions with `inputRanges`. Reports show nominal kW, the range and the dominant parameter, with a warning when either bound deviates by more than 15%. The ±10% sensitivity ranking and file formats remain unchanged.
- Model repeating equipment states, fixed demand windows and time-integrated energy for the active operating mode.
- Compare meter CSV readings, fit an energy ratio on earlier windows and check it on later windows. Export the window results independently of the project.
- Calculate part-load motor input and losses from shaft loading and efficiency at the operating point. Preview kW alone or call `motorInput` directly.
- Record manufacturer, measured or nameplate efficiency at the operating point, or estimate it from a MotorMaster+ curve or measured no-load input. Eligible motors can use an explicitly selected IE2, IE3 or IE4 rated minimum.
- Derive shaft load from torque and speed, pump or fan duty, slip, measured input, current ratio or design estimates. Show separate confidence labels for shaft load and efficiency.
- Record pump or fan efficiency provenance in `motorPoint.drivenEfficiencySource` independently of motor efficiency. For fans and direct-head pumps without flow provenance or a curve, manufacturer data and measurements give medium-high shaft load confidence. Estimates give medium confidence. Missing sources retain medium-high confidence and require review. They are never labeled as measured.
- Clarify when medium confidence applies to slip estimates. Flag estimated shaft loads below 50% for review. Always warn about current-ratio estimates, with an extra check below 50% of rated current. Explain why a fixed model has a unique inverse and why light loads can amplify relative errors.
- Only saved exclusions in `motorPoint.dutySelection` require project v15 or standalone template v10. Condition (`drivenCondition`) and minimum flow (`minFlowM3h`) alone still use v14/v9. A backup containing a template with exclusions uses v15 and preserves the project version inside.
- Without those fields, use project v13 and standalone template v8 for `pumpFlow`, `pumpCurve`, `pumpPressure.velocitySource` or `unsynced` in `pumpPressure.flowSource`. Retain v12/v7 for other pump pressure inputs. Keep v11/v6 for pump or fan efficiency sources without pressure inputs. Otherwise keep v10/v5 for shaft load sources, v9/v4 for motor efficiency sources alone and v8/v3 for manual points without sources. Other projects with saved profiles use v7. Keep earlier formats otherwise. Include a synthetic eight-hour shift and reusable Node.js and browser APIs.

## 0.6.0 — 2026-12-16

- Keep an independent starting sequence for each operating mode. Empty groups disappear and the remaining steps retain their order. Editing a load preserves its group unless a move is requested.
- Export projects with operating modes as v6. Load older projects from their base steps and reject incomplete or inconsistent v6 groups. Keep a backup for use with older readers.
- Protect saved projects, draft revisions and templates from stale edits across tabs. Retain history when saving conflicts as copies.
- Align report rows and sensitivity calculations with the selected mode. Validate inputs before reusing a result and recognize numerically tied maxima.
- Include a Chinese quick start, a browser screenshot and four Chromium workflows alongside the Node.js tests.

## 0.5.0

- Match trials by ID, preserve edits during saves and repair invalid IDs in unlinked legacy files.
- Run large sensitivity analyses in a worker and share the ordered schedule and report metrics between views.

- Add coefficient and overlap checks, evidence status, sensitivity analysis, timed starts, phase assignment and harmonic current estimation. Extended files use project v5 and template v2.

## 0.4.0

- Add a distribution tree, independent P/Q coincidence factors and operating mode comparisons.
- Calculate effective count and weighted utilization for group Kmax lookup.
- Include project references, calculation details and a teaching example. Structured projects use v4.

## 0.3.0

- Add a browser project library, automatic drafts and up to five previous versions per project.
- Save conflicting edits to a separate project. Restore previous versions as copies.
- Separate project JSON, templates and combined backups. Continue reading v3 and legacy files.
- Share the numeric field rules between the load engine and the editor. Expose report statistics through `summarize`.

## 0.2.0

- Replace generator selection with load analysis and an electrical load report.
- Add single-phase and balanced three-phase current calculations, a load breakdown and a printable schedule.
- Read older projects and export v3 backups without product data.

## 0.1.0

- Initial source release of the bilingual generator sizing workbench.
- Includes step loading, dual kW and kVA sizing, catalog filters, project JSON import and export, and printable reports.
- Ships with a reproducible synthetic catalog covering 50 Hz and 60 Hz.
