# Changelog

## 0.7.0-dev.1 — Development candidate

- Build five configurable profiles from one source tree. Customize branding, workflow, new item defaults, report sections and local tools.
- Preview effective profiles and excluded files with `npm run check:profile`. Separate project actions, editor forms, method registration, schedule operations, printable reports and meter comparison into focused modules.
- Share deployment methods across the browser, workers and Node adapters. Preserve hidden project inputs and protect complex rows when their editors are disabled.

- Keep project identity, draft status and file actions together. Restore navigation and preserve incomplete inputs while viewing help or projects.
- Align default motor starts, retain operating points across type changes and show the power basis and percentage warnings before applying a load.
- Review independent cycles after changes to steady demand, charging or network factors. Keep existing cycle data until explicitly updated.
- Check revisions before opening and downloading projects. Preserve history on unchanged saves and respect template import choices across language switches.

- Export the latest saved template library across tabs. Block unreadable template backups and allow private raw download and recovery from a verified nonempty library. Recover readable snapshots from a partially damaged project as separate copies.
- Compact large project and template JSON. Files over 10 MiB require confirmation before reading, up to 24 MiB. Preserve your original browser storage and verify backups in a separate profile before upgrading.
- Use only LoadCalc v1 JSON for projects, template libraries, combined backups and engineering parameters. Every operating mode requires an explicit `steps` array, including `[]` when no loads are active.
- Align custom load steps with the active mode and disclose incomplete ranges. Bind the report, time-series and store adapters to the same custom engine.
- Move large meter comparisons and CSV exports to a cancellable worker. Reject inconsistent simulation results, show failed trials and allow retry.
- Include static third-party notices, document data recovery, and provide deterministic packaging from a clean standalone commit. This build supersedes local development snapshots. It has no production accuracy guarantee.

### Changes since 0.6.0

- Reject ambiguous load IDs, invalid power values, empty meter records and calibration underflow.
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
- Estimate motor input ranges from source-based engineering assumptions with `inputRanges`. Reports show nominal kW, the range and the dominant parameter, with a warning when either bound deviates by more than 15%. The ±10% sensitivity ranking remains unchanged.
- Model repeating equipment states, fixed demand windows and time-integrated energy for the active operating mode.
- Compare meter CSV readings, fit an energy ratio on earlier windows and check it on later windows. Export the window results independently of the project.
- Calculate part-load motor input and losses from shaft loading and efficiency at the operating point. Preview kW alone or call `motorInput` directly.
- Record manufacturer, measured or nameplate efficiency at the operating point, or estimate it from a MotorMaster+ curve or measured no-load input. Eligible motors can use an explicitly selected IE2, IE3 or IE4 rated minimum.
- Derive shaft load from torque and speed, pump or fan duty, slip, measured input, current ratio or design estimates. Show separate confidence labels for shaft load and efficiency.
- Record pump or fan efficiency provenance in `motorPoint.drivenEfficiencySource` independently of motor efficiency. For fans and direct-head pumps without flow provenance or a curve, manufacturer data and measurements give medium-high shaft load confidence. Estimates give medium confidence. Missing sources retain medium-high confidence and require review. They are never labeled as measured.
- Clarify when medium confidence applies to slip estimates. Flag estimated shaft loads below 50% for review. Always warn about current-ratio estimates, with an extra check below 50% of rated current. Explain why a fixed model has a unique inverse and why light loads can amplify relative errors.
- Include a synthetic eight-hour shift and reusable Node.js and browser APIs.

## 0.6.0 — 2026-12-16

- Keep an independent starting sequence for each operating mode. Empty groups disappear and the remaining steps retain their order. Editing a load preserves its group unless a move is requested.
- Reject incomplete or inconsistent starting groups.
- Protect saved projects, draft revisions and templates from stale edits across tabs. Retain history when saving conflicts as copies.
- Align report rows and sensitivity calculations with the selected mode. Validate inputs before reusing a result and recognize numerically tied maxima.
- Include a Chinese quick start, a browser screenshot and four Chromium workflows alongside the Node.js tests.

## 0.5.0

- Match trials by ID, preserve edits during saves and repair invalid IDs in projects without linked data.
- Run large sensitivity analyses in a worker and share the ordered schedule and report metrics between views.

- Add coefficient and overlap checks, evidence status, sensitivity analysis, timed starts, phase assignment and harmonic current estimation.

## 0.4.0

- Add a distribution tree, independent P/Q coincidence factors and operating mode comparisons.
- Calculate effective count and weighted utilization for group Kmax lookup.
- Include project references, calculation details and a teaching example.

## 0.3.0

- Add a browser project library, automatic drafts and up to five previous versions per project.
- Save conflicting edits to a separate project. Restore previous versions as copies.
- Separate project JSON, templates and combined backups.
- Share the numeric field rules between the load engine and the editor. Expose report statistics through `summarize`.

## 0.2.0

- Replace generator selection with load analysis and an electrical load report.
- Add single-phase and balanced three-phase current calculations, a load breakdown and a printable schedule.
- Export backups without product data.

## 0.1.0

- Initial source release of the bilingual generator sizing workbench.
- Includes step loading, dual kW and kVA sizing, catalog filters, project JSON import and export, and printable reports.
- Ships with a reproducible synthetic catalog covering 50 Hz and 60 Hz.
