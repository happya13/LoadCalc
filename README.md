# LoadCalc

[简体中文](README.zh-CN.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT license](LICENSE) · [Third-party sources](THIRD_PARTY.md)

LoadCalc estimates running demand and starting peaks for a single electrical supply point. Compare operating modes, arrange motor starts, simulate production cycles and check the results against meter readings. Print load reports in English or Chinese. Calculations and project storage stay in your browser.

**The production error bound is unknown.** The [eight-hour teaching example](#load-profiles-and-meter-readings) reproduces 1.24% WAPE after calibration on synthetic data. Before relying on a result, compare independent readings at the same supply point, operating mode and time windows. The [validation guide](docs/validation-template.md) includes synthetic inputs for the offline scoring tool.

![LoadCalc demo showing 140.81 kW running demand and a 204.33 kVA starting peak](docs/loadcalc-overview.png)

## Quick start

Unpack the source ZIP or clone the repository. Run these commands in its root. Node.js 18 is the minimum. Prefer a supported release of Node.js 22 or 24. No npm packages are required to run the app.

```sh
npm test
npm start
```

Open [127.0.0.1:4173](http://127.0.0.1:4173/) and select **EN**. In a fresh browser profile, open **Load analysis**. The demo shows how staggering the same loads reduces the starting peak from 272 kVA to 204.33 kVA. Open **Starting sequence** to try another order, then **Load report** to print or save a PDF.

For a larger example, open **Distribution & modes** and choose [Distribution example](dist/load-network-example.json) or [Engineering example](dist/load-quality-example.json). The first compares five operating modes. The second covers phase assignment, harmonics and timed starts. Export your project before switching examples.

Set the `PORT` environment variable before starting to use a different port. For static hosting, serve the contents of `dist/` over HTTPS with the directory structure intact. The included server listens on the local loopback address. Changing host, port or browser changes which local projects you can access.

Use a current Chrome or Edge browser for printing. Browser workflow tests use Chromium. Load the site over HTTP or HTTPS so the browser can fetch examples and run workers. The [operating guide](#limits-and-troubleshooting) covers file limits, recovery and rollback.

### MIT license and redistribution

The [MIT license](LICENSE) permits commercial use, modification and redistribution. Include the copyright and permission notices in all copies or substantial portions of the software. Keep `LICENSE` and `THIRD_PARTY.md` with the source. For static-only deployments, retain [LICENSE.txt](dist/LICENSE.txt) and [THIRD_PARTY.txt](dist/THIRD_PARTY.txt). See [Maintenance](docs/maintenance.md) for reproducible packaging.

The stylesheet requests fonts from Google Fonts. This exposes connection details such as your IP address to that service. No font files are bundled. For an offline or isolated installation, remove the Google Fonts `@import` from `dist/styles.css` before opening the site. System fonts then apply. Check PDF pagination after changing fonts. Review the [third-party sources](THIRD_PARTY.md) before redistributing added assets.

## Prepare a report

1. Start a new project or explore the example. Use one supply point per project. Enter line-to-line voltage for a balanced three-phase system or supply voltage for a single-phase system.
2. Enter motor shaft power, UPS output power or electrical input at 100% efficiency. Provide running PF, efficiency and demand as appropriate.
3. Group simultaneous starts together. Split equipment across entries to stagger starts. Previous groups stay on.
4. Review the selected mode alongside independent maxima across saved modes. Expand the calculations and sensitivity trials as needed.
5. Print the standard report for findings, checks and the active load schedule. Switch to the full report to include calculation assumptions, parameter sources and available engineering details. Current Chrome and Edge support printed project headers and page numbers.

For multi-step or delayed starts, the simultaneous reference starts all entries at time zero and retains each motor stage. Both scenarios use the same peak calculation over the complete startup sequence. Untimed inrush is held throughout the step.

### Saved file versions

Projects and standalone template libraries each use the highest format version required by their fields. A combined backup keeps the project version inside. Templates with saved zero-flow exclusions raise the outer version to v15. Condition or minimum flow requires at least v14. Earlier template fields leave the outer version unchanged.

| Motor operating point data | Project `loadcalc-project` | Standalone library `loadcalc-templates` |
|---|---|---|
| Pump duty selection with zero-flow exclusions `motorPoint.dutySelection` | v15 | v10 |
| Pump or fan condition `motorPoint.drivenCondition` or minimum pump flow `motorPoint.minFlowM3h` | v14 | v9 |
| `motorPoint.pumpFlow`, `pumpCurve`, `pumpPressure.velocitySource` or `pumpPressure.flowSource` set to `unsynced` | v13 | v8 |
| Other pump pressure readings `motorPoint.pumpPressure` | v12 | v7 |
| Pump or fan efficiency source `motorPoint.drivenEfficiencySource` | v11 | v6 |
| Shaft load source `motorPoint.shaftSource` without a pump or fan efficiency source | v10 | v5 |
| Motor efficiency source `motorPoint.efficiencySource` only | v9 | v4 |
| Operating point without sources | v8 | v3 |

Without motor operating points, projects use v7 for saved `timeSeries` settings, v6 for operating modes, v5 for advanced electrical inputs, v4 for distribution or references and v3 otherwise. Standalone libraries use v2 for other advanced inputs and v1 otherwise. When reading older projects, LoadCalc assumes three phases if omitted and discards legacy product settings. Keep your original backup because older releases reject newer formats.

**Check the sequence after migration.** A legacy v4 or v5 file may omit a mode’s `steps`. LoadCalc rebuilds missing groups from the base steps, which can change the starting peak if a custom sequence was lost. A v6 mode requires an explicit plan. For v7–v15 features the declared versions must match the required formats, including the outer backup version. Version checks cannot detect every edit. Never relabel a file to downgrade it.

**Export JSON** saves the current project. **Backup with templates** also includes the latest saved local template library, including changes from another tab. Check the contents before sharing. An empty imported library leaves the current one intact. To replace the library, select the checkbox when importing a project with nonempty templates.

## Project library

Use Projects to open, copy or download saved projects. Each project keeps up to five previous versions. Restoring a version or an automatic draft opens a copy. Save it to keep it as a separate project. Valid changes are backed up locally after a short idle period. Each backup has its own revision. A stale Projects list cannot delete a newer backup. A brief overlap between revisions requires enough space for both. Values in an unfinished load dialog are excluded. Concurrent edits to a stale version are saved separately. Export your work before changing browsers, origins or devices or clearing local storage.

Project saves, deletions and template updates share a browser lock. If Web Locks is unavailable, the app serializes writes through IndexedDB. If both are unavailable, export JSON to preserve edits. A stale deletion or template update is rejected. Keep a copy of your edits before reloading.

Use My Templates to export or import the library separately. Template import asks for confirmation before replacing the library.

Internal load IDs must be unique, nonblank and at most 256 characters long. Line breaks and NUL characters are invalid. Import repairs missing, invalid or duplicate IDs only when both `network` and `timeSeries` are absent. Files containing either structure require valid IDs so branch, mode and load profile references stay intact.

## Limits and troubleshooting

| Resource | Limit |
|---|---|
| Project | 200 load rows, 20 starting steps, 30 modes, 201 distribution nodes including the root |
| Libraries | 100 templates, 500 parameter entries, up to 100 values on each Kmax axis |
| Project, template and combined backup JSON | Large exports use compact JSON. Imports over 10 MiB require confirmation. The limit is 24 MiB. If a combined export exceeds it, back up the project and templates separately. |
| Parameters and readings | Up to 10 MiB per parameter file or meter CSV. Maximum 100,000 readings per CSV. |

Large projects, long cycles, CSV processing and full reports can temporarily slow the browser. The input limits do not guarantee a completion time. Save before large runs. Shorten the period or increase the demand interval to reduce the number of windows, then align the meter data to the new interval.

Meter comparison and CSV export use a background worker for large jobs when available. Select **Cancel** to stop a pending job. If the browser cannot start the worker, processing may run on the main thread, delaying clicks. After a timeout, retry with fewer windows. Check the displayed filename and coverage before exporting.

| Symptom | What to check |
|---|---|
| Server fails to start or an example fails to open | Check for a port conflict. Try another `PORT` and open the matching URL. For static hosting, verify that `index.html`, scripts, workers and the example JSON and CSV files from one build are served with their original names. Retry the example. |
| Saves fail or projects seem missing | Check the browser profile, protocol, host and port. Export changes before reloading. Browser storage quotas also cover drafts and history. Free space only after checking your backups. If edits conflict across tabs, compare the saved copies before continuing. |
| One project or history entry is unreadable | In **Projects → Data recovery**, select **Download original data**. Choose **Recover as copy** on a readable snapshot, verify it and save it separately. Preserve the original if no snapshot is readable. |
| Template exports fail | A damaged library blocks template and combined exports. Export the project separately. In **Data recovery**, choose **Download original templates**, then **Restore from template backup**. Confirm a valid nonempty standalone library or combined backup. This replaces the damaged library only. If another tab changed it, review the latest contents before retrying. |
| Trials or simulation fail | Check inputs and retry. Verify that the host serves worker scripts. Check for missing trials before relying on a printed report. |

For help, record the version from [package.json](package.json), browser version, operation and any error code. Follow [Contributing](CONTRIBUTING.md) for a fictional reproduction and [Security](SECURITY.md) for sensitive issues. Only open files from trusted sources. Project files, local browser records and downloaded reports may contain site details. Use a dedicated origin and browser profile to keep records separate from other applications and users.

### Upgrade, rollback and removal

1. Before switching builds, keep the original application files and export each project and the template library separately. Save any needed draft or historical version as a copy. Keep the original meter CSV separately. JSON exports do not include recovery history or session readings.
2. Try the new build in a separate browser profile or on a different port. A different folder on the same origin shares storage. Import copies, verify each mode’s sequence, peaks and templates, then save and reopen.
3. For rollback, run the previous build in isolation. Restore backups verified with that build. Keep the newer build available for newer formats. Opening mixed history in an older build can hide a readable project.
4. To remove a local installation, verify your backups, stop the server with **Ctrl+C** and remove the application directory. Browser data persists separately. Clearing site data affects every app on that origin. Check downloaded files separately.

## Part-load motor input

In **Load schedule → Add load**, choose **Motor** and **Motor operating point**. Group motors only if their ratings and operating points match.

With positive shaft output, **running electrical kW = rated shaft kW per motor × running units × shaft load fraction ÷ efficiency at that load**. Enter the ratios as percentages, e.g. 50 for 50%. Shaft load is actual shaft power divided by rated shaft power. Duty cycle and demand factor cannot substitute for shaft load.

### Shaft load sources

Set `shaftSource` and `efficiencySource` separately in `motorPoint`. The result distinguishes `shaftConfidence` for shaft load from `confidence` for motor efficiency. In the formulas, `x = shaft kW / rated shaft kW`. Enter per-motor data and convert percentages to fractions in calculations.

| Source and confidence | `shaftSource` and per-motor inputs | Calculation and limits |
|---|---|---|
| A Measured torque · high | `torque` · `torqueNm`, `rpm` | Measure torque T (N·m) and speed n (rpm) together. Shaft kW = `2πnT / 60000` |
| B Direct-coupled pump · medium-high, medium or low | `pump` · `flowM3h` or `pumpFlow`, `headM` or `pumpPressure`, `fluidDensity`, `drivenEfficiency` or `pumpCurve` | Shaft kW = `ρ × 9.80665 × Q × H / (1000 × ηpump)` with density ρ in kg/m³ and head H in m |
| B Direct-coupled fan · medium-high or medium | `fan` · `flowM3h`, `pressurePa`, `drivenEfficiency` | Shaft kW = `Q × Δp / (1000 × ηfan)` with pressure rise Δp in Pa. Both methods use `Q = flowM3h / 3600` in m³/s |
| C Slip · medium (conditional) | `slip` · `syncRpm`, `rpm`, `fullSlip` (%) | `x ≈ (synchronous rpm − measured rpm) / (synchronous rpm × full-load slip fraction)`. Requires `slipDuty: 'fixedCage'` |
| D Inferred from input · medium-low | `input` · `measuredKw` | Solve for x by bisection using measured motor-terminal kW and either a MotorMaster+ curve or the measured P0 loss model. The same reading cannot independently validate the result |
| E Current ratio · low | `current` · `runAmps`, `ratedAmps` (A) | `x ≈ running line current / rated line current` |
| F Design or experience · low | `design` · `shaftLoad` (%) | Use the supplied estimate |

**Checks before use**

- **B Pump and fan.** Enter operating efficiency (%) as `drivenEfficiency` and optionally record its source in `motorPoint.drivenEfficiencySource`. Pumps also support a curve lookup. Record motor efficiency separately with `efficiencySource`. Older entries with missing sources keep their values and require review.
- **Equipment condition.** Only pumps and fans accept `motorPoint.drivenCondition`. Use `new` for newly installed equipment, `inService` for equipment in service without maintenance, `serviced` after maintenance or `aged` for aging equipment. Omit the field if unknown. For the last three states, using manufacturer pump or fan efficiency triggers a reminder to check for changes in service. Condition leaves efficiency and power unchanged.
- **C Slip.** Use the medium rating only for line-fed squirrel-cage induction motors with constant-torque loads, accurate full-load slip and estimated shaft load of at least 50%. Exclude variable-frequency drives, synchronous motors and wound rotors. Lower estimates trigger an extra check. Match synchronous speed to frequency and pole count. See the US Department of Energy (DOE) guide on [nameplate speed rounding and voltage effects, p. 7](https://www.energy.gov/sites/prod/files/2014/04/f15/10097517.pdf#page=7).
- **D Inferred load.** For a fixed model and parameters, electrical input rises strictly with shaft load, so a valid reading has one solution, though relative reading errors can grow at light load.
- **E Current ratio.** A warning always accompanies this rough estimate. A ratio `runAmps / ratedAmps` below 50% triggers an extra check. Below about 50% **actual shaft load**, current becomes nonlinear and magnetizing current can cause substantial overestimation. Distinguish current ratio from actual shaft load and check voltage. See DOE [p. 4](https://www.energy.gov/sites/prod/files/2014/04/f15/10097517.pdf#page=4) and [p. 5](https://www.energy.gov/sites/prod/files/2014/04/f15/10097517.pdf#page=5). Both 50% checks prompt engineering review and cannot establish accuracy.

Omit `shaftSource` to keep a manual `shaftLoad` with unspecified provenance. Only manual and `design` entries store `shaftLoad`. For A–E supply the raw per-motor parameters and read the percentage from the `shaftLoad` field returned by `E.motorInput`. Positive shaft loads outside 0.01%–100% are rejected.

Method D saves the per-motor input kW with the operating point. Imported time-series meter readings stay in the current session. Method C sensitivity trials hold synchronous speed fixed and vary operating and full-load slip separately by ±10%.

### Establish flow per pump and operating efficiency

Choose the flow source under **Motor operating point → B · Pump duty point**. **Two pressure readings alone cannot determine flow.** For fixed-speed pumps, prefer synchronized ultrasonic or electromagnetic meter readings. You can also estimate average flow from a volume balance.

- **Direct entry.** Use `motorPoint.flowM3h` in m³/h. With direct head, record a synchronous reading as `pumpFlow: { source: 'measured' }`. Other sources are `estimated`, `unsynced` and `unknown`. Check sampling windows before using non-synchronous readings. With pressure-derived head, you may keep `pumpPressure.flowSource` for direct flow. Supply only one of that field and `pumpFlow`.
- **Net volume and time.** Set `pumpFlow.source = 'balance'`. Average flow is `3600 × volumeM3 / elapsedSeconds`. Isolate the volume delivered by one pump, accounting for other inflows, branches, recirculation and storage changes. Use head from the same steady interval.
- **Speed ratio at similar duty.** Set `pumpFlow.source = 'affinity'`. Flow is estimated as `referenceFlowM3h × actualRpm / referenceRpm` using actual speed in r/min. Confirm `similar: true` only for corresponding points on the same pump and impeller with comparable fluid viscosity and adequate cavitation margin. Changes in static lift, throttling or bypass flow can invalidate this assumption. A rated point and drive frequency alone cannot establish the operating point. The ratio estimates flow only. Supply head separately for the power calculation.
- Omit `flowM3h` for either derived method. The project saves the underlying inputs. `E.pumpFlow` returns flow per pump and the confidence associated with its source. See the trial bands below.

**Shutoff and low flow.** A pump may draw power at zero flow. The operating point method rejects zero flow, including a net volume of zero in a balance (`pumpShutoff`). For pumps only, use `motorPoint.minFlowM3h` to record a positive minimum flow per pump in m³/h from a manufacturer or test. A positive flow below that minimum raises `pumpMinFlow`. A flow at the minimum is allowed within the curve domain. Without a documented minimum, LoadCalc prompts a review near shutoff and applies no universal cutoff.

Use the flow through the pump, including bypass flow. A zero change in stored volume alone cannot establish shutoff. Check every sample used to select a representative point. The flow trials respect both the stated minimum and the curve domain. A calculated pump shaft load below the existing 0.01% motor limit raises `pumpLowDuty`. Near shutoff, use measured shaft power or the measured electrical input for that operating state. Bare motor P0 excludes pump losses.

Under **Pump efficiency method**, choose **From a Q–H–η table**. Paste 2–64 rows for the same model, impeller, speed and fluid conditions. Use three comma- or tab-separated columns without a header, in strictly increasing flow order. Each row contains flow per pump (m³/h), total head (m) and pump efficiency (%). Save the numeric rows in `motorPoint.pumpCurve`. Supply `drivenEfficiencySource` (`manufacturer`, `measured` or `estimated`) and omit `drivenEfficiency`. The speed ratio method leaves the curve unchanged. Provide a table appropriate for the current speed.

`E.pumpCurveAt(rows, flowM3h, headM?)` looks up head and efficiency by flow. It uses exact entries or linear interpolation between adjacent points and rejects extrapolation. The result includes `interpolated`, `lowQ` and `highQ`. **Shaft power uses operating head.** Curve head is a cross-check. An operating head differing by more than 15% from curve head triggers a review and lowers shaft load confidence.

In this synthetic example, 2.5 m³ in 100 seconds gives 90 m³/h. Interpolated efficiency is 73% and curve head is 21 m. Power uses the supplied 20 m.

```js
const E = require('./dist/engine.js')
const pumpFlow = { source: 'balance', volumeM3: 2.5, elapsedSeconds: 100 }
const pumpCurve = E.parsePumpCurve('60,24,70\n120,18,76')
const q = E.pumpFlow({ pumpFlow }).flowM3h
console.log(E.pumpCurveAt(pumpCurve, q, 20))
console.log(E.motorInput({ kw: 15, qty: 1, shaftSource: 'pump', pumpFlow, pumpCurve,
  headM: 20, fluidDensity: 1000, drivenEfficiencySource: 'manufacturer', pointEfficiency: 90 }))
```

### Calculate pump head from pressure readings

Under **Motor operating point → B · Pump duty point**, choose **Calculate from pressure readings**. If you already know total head, enter `headM` directly. Use only one method. Representative duty pairs still require total head.

**Check the installation first.** Read flow and both pressures together on one direct-coupled pump. Fill both sensing lines with the pumped liquid, vent air and check for blockage. Choose straight pipe away from bends, valves, reducers and tees. The balance assumes constant liquid density and equal flow through both sections. Use one pressure reference in kPa, elevations, head and losses in m, and `g = 9.80665 m/s²`.

`H = 1000 × (pOut − pIn) / (ρg) + sectionRiseM + outOffsetM − inOffsetM + (vOut² − vIn²) / (2g) + lossM`

| `motorPoint.pumpPressure` inputs | How to enter and check them |
|---|---|
| `inKpa`, `outKpa` with `inType`, `outType` | Keep the sign for `gauge`. Enter `vacuum` as a positive magnitude for conversion to negative gauge pressure. When mixing `absolute` with relative readings, supply local `atmosphereKpa` for subtraction from absolute pressure. Check the inlet sign for suction lift. |
| `densitySource` | For `water` or `other`, set `motorPoint.fluidDensity` to actual density at operating temperature (kg/m³). The default `assumedWater` uses 1000 and flags missing density evidence. |
| `flowSource` | For direct flow, use `measured`, `estimated`, `unsynced` or `unknown`. Omit this field when using `motorPoint.pumpFlow`. |
| `basis`, `sectionRiseM`, `inOffsetM`, `outOffsetM` | Use `flange` for flange centrelines. For `other` sections, use `lossM` only for losses between each measuring section and its pump flange. Exclude losses elsewhere in the system. Section rise is outlet minus inlet. Each gauge offset is positive above its section and negative below. Enter 0 to confirm equal levels. Blank heights assume equal levels. |
| `inDiameterMm`, `outDiameterMm` or `inVelocityMs`, `outVelocityMs` | Provide both inside diameters at the taps (mm) or both mean velocities (m/s). Diameters use per-pump `flowM3h` to calculate `v = Q/A`. Equal diameters cancel the velocity head difference. |
| `velocitySource` | Record `measured`, `estimated` or `unsynced` for the diameters or velocities supplied. Omit if unknown. For unequal diameters, velocity head also depends on the source of flow. Direct velocities are assessed independently. |
| `inClassPct` with `inSpanKpa`, `outClassPct` with `outSpanKpa` | Optionally pair each accuracy class (%) with its span (upper minus lower scale limit). Trials vary one gauge by ±class percentage × span. Check the scale if the limit reaches 10% of the reading magnitude or the magnitude exceeds the span. The sum of both limits covers the instruments alone. |
| `designHeadM` | Optional. Check installation and readings when head differs from design by over 15%. Both 10% and 15% are engineering review thresholds. |

**A partial estimate cannot guarantee a lower bound on head.** Omitting velocity head understates head with a faster outlet and overstates it with a slower outlet. Preview available terms if density is assumed, elevations or velocity head are unknown, or remote tap losses are missing. Using this estimate for power requires explicit confirmation (set `pumpPressure.acceptPartial` to `true`) and carries low shaft load confidence. Missing gauge specifications or flow provenance leave unknown contributions to uncertainty without blocking calculation. The report lists the missing head terms accepted for calculation. This records confirmation only, without a signature, identity or timestamp.

**Mixed pressure example.** With local atmospheric pressure of 91.39 kPa, convert an inlet pressure of 71.39 kPa absolute to −20 kPa gauge. Subtracting it from 180 kPa gauge at the outlet gives 200 kPa. At 1000 kg/m³ the pressure term alone is 20.3943 m.

The following example uses illustrative inputs. `E.pumpHead` can preview head without flow. A null `velocityM` means the velocity term was omitted. The `partial` flag covers head terms, while `missing` also lists gaps in uncertainty data. `E.motorInput` requires positive flow and head and the relevant efficiencies to calculate electrical input.

```js
const E = require('./dist/engine.js')
const pumpPressure = {
  inType: 'absolute', inKpa: 71.39, outType: 'gauge', outKpa: 180, atmosphereKpa: 91.39,
  basis: 'flange', sectionRiseM: 0.5, inOffsetM: 0, outOffsetM: 0,
  inDiameterMm: 150, outDiameterMm: 125, densitySource: 'water', flowSource: 'measured'
}
const duty = { pumpPressure, fluidDensity: 1000, flowM3h: 90 }
console.log(E.pumpHead(duty))
console.log(E.motorInput({ ...duty, shaftSource: 'pump', kw: 15, qty: 1,
  drivenEfficiency: 75, pointEfficiency: 90 }).p)
```

### Select a representative pump or fan duty point

Under **Motor operating point**, choose pump duty with **Enter total head** and direct flow or fan duty and expand **Choose a representative duty point from readings**. Paste 2–10,000 equally spaced synchronous pairs from one direct-coupled unit in one steady operating mode. Use two columns, commas or tabs, decimal points, no header or gaps, and at most 1,048,576 characters.

| Equipment | First column | Second column | Basis |
|---|---|---|---|
| Pump | Flow per pump in m³/h | Total head in m | At constant density hydraulic power is proportional to Q × H |
| Fan | Flow per fan in m³/h | Pressure rise in Pa matching the static or total efficiency basis | Air power is estimated from Q × Δp |

The calculator selects the **observed pair** whose product is closest to the arithmetic mean of the products, taking the earliest tie. Each included observation has equal weight, including repeated readings. By default, nonpositive values block application. No gaps are filled. For example, `E.representativeDuty('pump', '10,30\n30,15\n40,10')` selects row 3. The products are 300, 450 and 400 with mean 383.33.

**Normal pump duty only.** When entering flow and total head directly for one pump, you can opt to exclude zero-flow rows or call `E.representativeDuty('pump', text, minFlowM3h, {excludeZeroFlow: true})`. Only an explicit Q = 0 with a valid nonnegative H (including zero) qualifies. At least two valid positive-flow rows must remain. Positive flow below a specified minimum, zero head at positive flow, negative or out-of-range values, malformed rows and missing values block application. **The pump may still draw power during excluded intervals. This selection cannot establish energy use over the entire period.**

Choose **Use this pair in draft** and save the load. If any rows were excluded, the project also stores `motorPoint.dutySelection = {total, line, zeroLines, flowM3h, headM}` for the original row count, selected and excluded row numbers, and selected readings. The full sample table stays out of the project. Both standard and full reports list the excluded row numbers. Changing flow, head, minimum flow, calculation method or flow source clears the record. Reapply the readings to restore it.

Check sampling times, operating mode, both efficiencies and their sources. Record the sampling period in the source field. Separate stops, speed changes and different states. Product deviation describes fluid power within this sample only. It gives no guarantee for average electrical input, later loads, peaks, demand or energy.

### Operating efficiency

- **Known efficiency at this load.** Use manufacturer data, a measurement or a nameplate entry for this specific load and speed. Auto uses a supplied value directly. Legacy v8 inputs retain their values and carry no measured label.
- **Rated efficiency only.** Leave operating efficiency blank in Auto or select MotorMaster+. LoadCalc uses coefficients from [EnergyPlus Table 7](https://bigladdersoftware.com/epx/docs/24-1/engineering-reference/air-system-fans.html#table:example-motor-normalized-efficiency-curve) in `F(x) = ax/(b+x) + cx` and scales the curve to `η(x) = ηrated × F(x)/F(1)`. Four-pole curves cover 1–125 hp with coefficient interpolation on log power. The eight-pole curve applies only at 1 hp. Only the curve method assumes four poles when omitted and flags that assumption. Outside the curve range it reports an error without falling back to rated efficiency.
- **No-load test.** Select **Estimate from measured no-load input**. Enter total input P0 (kW) per uncoupled motor at rated voltage and frequency. At zero shaft load the row draws running units × P0 and efficiency is undefined. Otherwise the estimated loss per motor is `P0 + (full-load loss − P0) × shaft load fraction²`. For balanced three-phase motors, optionally enter both no-load line current I0 (A) and terminal-to-terminal DC resistance R (Ω) at test temperature. No-load copper loss `1.5 × I0² × R / 1000` kW is diagnostic only and is never subtracted from input.

**Light load.** At `0 < shaft load < 25%`, MotorMaster+ and the quadratic P0 model flag low confidence and prompt review. The 25% threshold is an engineering assumption. MotorMaster+ also keeps its warning below 30%. These warnings leave power unchanged and cannot identify the cause of a discrepancy.

Use documented **rated efficiency** where available. For confirmed three-phase, 50 Hz, four-pole motors, you can explicitly select an IE2, IE3 or IE4 minimum from [EU 2019/1781, Annex I, Tables 1–3](https://www.legislation.gov.uk/eur/2019/1781/annex/I/adopted). LoadCalc never infers the class. The 18 supported shaft ratings in kW are 0.75, 1.1, 1.5, 2.2, 3, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90.

Confidence labels describe the data basis. They give no accuracy guarantee. The optional iron and mechanical loss check assumes 25–31% of full-load losses. This assumption neither enters the calculation nor determines whether measured P0 is usable.

- To save, supply rated efficiency and running PF at that load. Multiplier starts use rated electrical kW divided by rated true PF. Rated PF is optional with known starting current. Check whether drive losses are already included.
- Node Kp and Kq still apply. Check for duplicate reductions when entering actual running counts. Profile kW covers the entire row. Changing the operating point prompts a review and leaves profile kW intact.
- A motor row keeps `method: 'demand'` and replaces the `demand` coefficient with e.g. `motorPoint: { shaftLoad: 50, pointEfficiency: 89, ratedPf: 0.85 }` (illustrative values). Set `efficiency` to rated efficiency and `pf` to running PF. In the project result, `inputKw` is rated input for the row, `localP` is running input and `p` is the project contribution.

Active power alone needs no PF. This check uses a 40 hp, 1,800 rpm ODP standard-efficiency motor from [US DOE, Attachment C, p. 14](https://www.energy.gov/sites/prod/files/2014/04/f15/10097517.pdf#page=14), using 1 hp ≈ 0.7457 kW. The table gives industry averages. It cannot establish efficiency or accuracy for a specific machine.

```js
const E = require('./dist/engine.js')
const x = E.motorInput({ kw: 29.828, qty: 1, shaftLoad: 50, pointEfficiency: 89 })
console.log(x.shaftKw, x.p, x.lossKw) // 14.914, 16.7573…, 1.8433… kW
```

For active power alone, `E.motorInput({ kw: 29.828, qty: 1, shaftLoad: 50, efficiency: 90.1, poles: 4 })` estimates the point from a curve. Supply measured `noLoadKw` per motor for the loss model. Where available, `curveCheckKw` is a separate comparison for the row and has no effect on totals.

In project rows, set `motorPoint.efficiencySource` to `manufacturer`, `measured`, `nameplate`, `curve` or `noLoad`. Omit `pointEfficiency` for estimates. On import the engine rechecks any stored `method`, `confidence` and `shaftConfidence` against the inputs. When changing inputs via the API, omit derived labels to allow recalculation.

Run `npm run check:motor` to verify curves, losses, input ranges, power factor, starting, operating modes and profile handling.

## Running power ranges

The standard report shows nominal running kW, the range and the dominant input for the selected mode. The analysis view and full report rank inputs by the **width of the mode kW range**, widest first. A deviation **greater than 15%** on either side of nominal prompts review. The report flags bounds clipped at model limits. The 15% threshold is an engineering review rule.

**This is a single-input envelope.** LoadCalc varies one input at a time, holds the others at nominal values and recalculates dependent quantities. It checks nominal values and the endpoints of each trial. Pump flow trials also check curve knots and any turning points within each segment. The envelope does not cover all combinations of inputs. Simultaneous changes may give a wider range.

For two fans drawing 22.5 kW in total, assume ±20% duty and ±10% fan efficiency at fixed motor efficiency. The separate ranges are 18–27 kW and 20.455–25 kW, giving an envelope of **18–27 kW**. A manual check illustrates the limitation. Reducing duty by 20% while increasing fan efficiency by 10% gives `22.5 × 0.8 / 1.1 ≈ 16.364 kW`. Reducing both gives `22.5 × 0.8 / 0.9 = 20 kW`.

**All variations below are engineering assumptions without external statistical support.** Tags identify the basis of the input. They do not attribute the percentages to the cited source. Check instrument specifications, model data and site conditions. An input with no applicable band stays at its nominal value and appears as missing. This leaves its uncertainty unknown. The range gives neither a statistical confidence interval nor a production accuracy guarantee. The upper bound on production error remains unknown.

### Factors and power density

Keep the citation in **Parameter source / revision** and add a tag such as `[measured] Panel submeter, July day shift`. Use separate tags such as `[Ku:standard] [Kmax:experience]` for different inputs on one row. Tags for `Kd`, `Ku`, `Kmax` or `density` take priority over general tags in the same source. Density also needs a building type, for example `[office] [standard] Design reference and revision`. Missing, unrecognized or conflicting classifications need review.

| Input | `[measured]` | `[manufacturer]` | `[standard]` | `[experience]` |
|---|---:|---:|---:|---:|
| Kd and Ku (%) and Kmax (multiplier) | ±5% | ±5% | ±10% | ±20% |
| W/m² · `[office]`, `[residential]` | ±5% | ±5% | ±10% | ±20% |
| W/m² · `[commercial]`, `[industrial]` | ±5% | ±5% | ±15% | ±25% |

- **Row source.** A `references` snapshot matching the input key and value takes priority. An unclassified match leaves the band missing. Only when no snapshot matches does LoadCalc use the row's `source`. Building type can come from either record. Conflicting types leave the band missing. Changes are relative, e.g. 60% Kd with a ±10% band gives 54% and 66%.
- **Group Kmax.** Manual factors use the node source and lookups use the matrix source. A single group trial covers the node's direct, active utilization loads. When the nominal lookup requires interpolation and the source is classified, a separate **±5%** engineering assumption applies to effective Kmax. It never adds to the source band. An exact grid point has no interpolation trial.
- **Ku and lookup.** Varying one Ku recalculates weighted Ku and table Kmax, which can affect other rows in the group. Outside the table, LoadCalc returns to row factors without extrapolation and flags the switch. If the nominal mode already uses this fallback, Kmax trials use row sources.
- **Power basis.** Row and group kW precede distribution factors. The mode total includes cumulative Kp once per path. Extra UPS charging stays fixed and enters after load factors. Motor operating points replace Kd, so those rows have no Kd trial.

### Motor sources, confidence and variations

| Input and source | Existing confidence | Engineering assumption |
|---|---|---:|
| A Torque and speed | High | ±2% |
| B Fan or direct-head pump without flow provenance or curve, manufacturer or measured equipment efficiency | Medium-high | ±10% |
| B Fan or direct-head pump without flow provenance or curve, estimated or unspecified equipment efficiency | Medium for estimates, medium-high with a review prompt if unspecified | ±20% |
| B Flow per pump · synchronous field reading | High source confidence, representativeness unchecked | ±10% representativeness scenario |
| B Flow per pump · volume balance | Medium | ±10% estimation scenario |
| B Flow per pump · estimate / speed ratio | Low flow confidence for both | ±20% estimation scenario each |
| B Flow per pump · non-synchronous / unspecified | Flow confidence low / unknown | Missing |
| B Pump efficiency interpolation | Only between adjacent table entries | Separate ±5% |
| C Slip | Medium under the line-fed, constant-torque conditions above | ±15% |
| D Inferred from electrical input | Medium-low | ±10% |
| E Current ratio | Low | ±30% |
| F Design estimate or manual shaft load without provenance | Low or unknown | Missing |
| Motor operating efficiency from manufacturer | High | ±1% |
| MotorMaster+ estimated operating efficiency | Medium or low | ±3% |
| MotorMaster+ using an IE class minimum | Low | ±5% |
| Measured, nameplate or unspecified motor operating efficiency | High, medium or unknown, respectively | Missing |
| Measured P0 loss model | Medium, low with a variable-frequency drive, an IE minimum or positive shaft load below 25% | Missing |
| Pump or fan efficiency | Separate source only | Manufacturer ±3%, estimated ±10%, missing for measured or unspecified |

With a pump flow source, pressure readings or a pump curve, the flow band replaces the generic shaft load trial. A flow change updates velocity head from bore sizes and looks up pump efficiency again. Direct velocity entries stay fixed. Trials check table knots and internal extrema. Bounds are clipped and flagged at curve and model limits. Each gauge uses its own class and span. Unquantified bore or velocity errors remain unknown.

For example, [the pump flow check](scripts/check-pump-flow.cjs) uses two pumps at 18 m head, water density 1,000 kg/m³ and 90% motor efficiency. The speed ratio gives 90 m³/h per pump. The ±20% trial spans 72–108 m³/h. With pump efficiencies of 75%, 90%, 58% and 80% at 70, 82, 95 and 110 m³/h, the two interior knots set the combined electrical input bounds. The minimum is 9.93 kW at 82 m³/h and the maximum is 17.85 kW at 95 m³/h.

Synchronous flow and head readings may represent only a moment in the operating interval. The ±10% scenario tests representativeness as an engineering assumption without measured statistics. Check meter uncertainty separately using the calibration certificate, operating range and installation conditions. Record WAPE, sign counts and mechanism consistency with the [validation template](docs/validation-template.md).

At an interpolated nominal point, `pumpInterpolation` varies pump efficiency by a separate relative ±5%. Exact table hits skip it. This reuses the Kmax interpolation assumption, without manufacturer or statistical backing. Sparse points and strong curvature can give larger errors. When the efficiency curve lies above the chord, linear interpolation underestimates efficiency and raises shaft power at fixed flow and head. The signs reverse below the chord. The trial stays separate from the source band. Motor efficiency has its own trial.

Flow confidence and shaft load confidence are separate. Partial head, unknown or non-synchronous flow, speed ratio estimates, non-synchronous bore or velocity data and head deviations above 15% from the curve give low shaft load confidence. Otherwise, volume balance or estimated flow, estimated bores or velocities and estimated pump efficiency give medium confidence. Other cases retain medium-high confidence.

Confidence labels carry no probability. MotorMaster+ flags low confidence below 30% load, with a variable-frequency drive, with pole counts other than four or when four poles are assumed. Only one motor efficiency band applies. B varies duty separately from pump or fan efficiency. D starts from the inferred shaft load and recalculates forward. The original reading cannot independently validate the result.

For one 10 kW motor at a 50% current ratio and 80% manufacturer operating efficiency, varying shaft load by ±30% gives 35%–65%. At fixed efficiency, the low, nominal and high electrical inputs are 4.375, 6.25 and 8.125 kW. Verify shaft load first.

### Range API

Reports use `E.projectRanges(project, result?)` for mode `low`, `nominal`, `high`, the `dominant` trial, ranked `trials` and detailed `rows`. The existing `E.inputRanges(project, result?)` still covers only motor operating points. Both return `null` when no applicable entries are active. Both bounds are `null` when entries exist but no trial is available. The ±10% ranking in `E.sensitivity` remains separate. Range calculations leave project files, ratings, starts and explicit load profiles unchanged. Run `npm run check:ranges` to verify trials across methods.

## Distribution and modes

All example coefficients are illustrative. Use verified references for real calculations.

The load schedule follows the tree order. Select a branch to include its descendants, or click a load’s node path to return to the tree. New loads and templates default to the selected branch. Move existing entries individually or in batches without changing their startup steps or operating modes. Search and branch filters affect only the schedule subtotal. Both views show each load’s contribution to the project and the local demand before cumulative Kp.

Assign each entry to one node. At each level, add direct demand and child outputs, then apply Kp to active power and Kq to reactive power. Both default to 100%. Steady contributions include the entire path. Explicit starting currents and multiplier starts are applied in full. Each mode has its own active entries and starting sequence. New entries are enabled in every mode. The report compares the saved modes and details the selected mode.

Direct utilization loads on each node use unit electrical input p and count n. Effective count is (Σnp)² / Σ(np²). Weighted Ku is Σ(npKu) / Σ(np). Both exclude extra UPS charging. A group Kmax replaces row values. The reference editor accepts CSV or tab-separated cells with Ku percentages across the top and effective counts down the first column, both ascending. Bilinear interpolation stays inside the matrix. Missing or out-of-range data triggers a warning and uses row values. Verify that interpolation is appropriate for your table.

Export or import the project library as `loadcalc-parameters` v1 JSON. Applied single parameters retain a snapshot of their source. Updating the matrix recalculates all lookup groups.

For CSV and tab-separated matrices, enter `ne` in the top-left cell. Each row must have the same number of columns as the header.

Each mode stores its starting groups in `network.cases[].steps`. Empty groups are removed and the remaining groups keep their order. For example, steps 1 and 4 become steps 1 and 2. Moving loads, reordering or merging groups affects only the selected mode. A mode with no active loads has zero steps. Older projects and newly enabled loads use the base project steps. In v6 through v15, each active load must appear exactly once. Missing plans, empty groups, duplicate IDs, unknown IDs and inactive loads are rejected. Use an empty array for a mode with no active loads.

## Load profiles and meter readings

1. Open **LOAD PROFILES** in the top navigation. Select **Open example**, then **Load sample readings**. Both the [project](dist/time-example.json) and the [readings](dist/time-example.csv) use illustrative data. Back up your current project before switching examples.
2. Set the simulation duration and demand interval. Edit a load's cycle, enter its initial off time, then add the states in order. Give each state a name, duration, total electrical input in kW and lagging displacement PF. The cycle repeats from the first state. Use 0 kW for an off state.
3. Import meter readings from a CSV file for the same supply point, start time and demand interval. Export the curve as CSV to keep simulated values, matched readings and trial adjustments. Readings stay in the current session and are cleared when you switch projects or modes or change the simulation period. Project JSON keeps only the simulation settings.

Profiles are shared across modes. Only active loads in the selected mode contribute. Each state's kW covers the entire load row, including all units and any UPS charging. The simulation retains the phase assignment and THDi. It applies no further quantity, efficiency, demand, utilization or diversity adjustments. Loads without a profile keep their steady contribution after all existing factors. Operating profiles run independently of the starting sequence. Include an explicit starting state to account for startup energy.

The simulator integrates at state transitions. Peak power is the highest value reached during the run. Maximum demand is the highest average kW over complete, consecutive, non-overlapping windows starting at zero. A short final window contributes to energy and the curve but is excluded from maximum demand and meter comparisons. Times are in whole seconds. The limits are 365 days per run, 32 states per profile, 100,000 windows and 500,000 state entries per run.

### Meter CSV and calibration

The first column gives each window's start in seconds from the simulation origin. The second gives its nonnegative mean kW. Two readings at 15-minute intervals look like this.

```csv
start_s,kw
0,81.5
900,76.2
```

The file limit is 10 MiB and 100,000 readings. Use a decimal point and one consistent separator throughout the file. The reader accepts commas, full-width commas, semicolons and tabs. It rejects duplicate, misaligned and out-of-range readings, including starts of incomplete windows. Gaps are allowed. Only matching complete windows contribute to errors. Coverage is the fraction of complete windows with a match.

Signed errors are simulated minus measured. Bias and mean absolute error are in kW. Peak error compares the two maxima of interval means. WAPE is the sum of absolute errors divided by the sum of readings, expressed as a percentage. It is undefined when all readings are zero.

With at least four matches, the earliest 70% of matched windows, rounded down, form the training set. The ratio of measured to simulated energy in that set gives a single multiplier for active power. Calibration is skipped if either total is zero. The remaining windows are held out for validation. Compare errors before and after adjustment on that same period. The trial leaves loads and the original simulation unchanged. It may increase errors, so check a separate production cycle before using the adjustment.

In the example's production mode, the eight-hour run uses 796.22 kWh. Active power peaks at 139 kW and maximum 15-minute demand is 131.32 kW. The first 22 of 32 sample readings determine the multiplier. On the last 10 readings, WAPE falls from 4.80% to 1.24%. These figures let you reproduce the example. Field accuracy depends on your own measurements.

## Engineering checks

Open the engineering example under Distribution & modes. Assign single-phase branches to line and neutral. Three-phase entries otherwise split equally. The main current is the highest phase RMS current. Current imbalance uses maximum absolute deviation from the mean divided by the mean. The neutral result covers only fundamental current. Under sinusoidal voltage the true PF is displacement PF divided by √(1 + THDi²), using THDi as a fraction. Within each phase, harmonic RMS magnitudes are summed as an upper estimate for known entries. Missing THDi is excluded.

Set a start delay and duration per motor, with an optional second interval using line current and PF. Intervals overlap within a step, then the next step begins after settlement. Untimed starts stay at inrush throughout a mixed step. The model uses piecewise constant current and does not simulate acceleration or voltage dynamics.

Unique equipment IDs prevent exact duplicates. Use the same coverage label to flag overlapping area and equipment entries. Review flags leave values intact. Confidence reflects documented sources and assumptions, not measured error. Sensitivity varies one parameter at a time by ±10% within bounds, recalculates the active mode and ranks the eight largest relative effects across running kW, running kVA, peak kVA and maximum running current.

The browser runs ±10% sensitivity trials in a worker when active loads and non-root distribution nodes total at least 25. Switching languages or report formats reuses the results until inputs or mode change. If the worker fails, takes longer than 15 seconds, or is still running when you print a full report, the browser tries a synchronous calculation. If that also fails, retry before printing. The full report flags missing trials. Standard reports skip the ±10% trials and retain the [running power range](#running-power-ranges) summary.

## Node.js API

```js
const { project } = require('./dist/load-network-example.json')
const report = require('./dist/report-data.js').build(project)
console.log(report.rows.length, report.schedule.length)
```

The `rows` array contains active entries. The `schedule` array also includes inactive entries and their distribution nodes. Active entries follow the selected mode's startup order and retain input order within each step. Inactive entries appear last with a null step.

In projects with modes, `loads[].step` is the base step. To move an existing load when editing it, pass an explicit `modeStep` option to `upsertLoad`. Otherwise the existing assignment is preserved. Use `removeLoad(project, id)` to remove an entry from the project, all modes, the distribution tree and the load profiles.

Read files with `E.readProject` before editing. Edit operations reject unknown project versions above v15. Removing the last field that requires a newer format can lower the export version.

The optional second argument to `build(project, result)` must come from the same normalized calculation inputs. Recalculate after edits. Missing or stale snapshots raise a validation error. Frequency and duty are part of the snapshot. The same normalization and operating-mode checks apply to calculation, sensitivity and running power summaries. Use `previewCalculate` only for temporary edits.

### Simulate a load profile

```js
const E = require('./dist/engine.js')
const T = require('./dist/time-series.js')
const M = require('./dist/measurements.js')
const { project: plant } = E.readProject(require('./dist/time-example.json'))
const series = T.simulate(plant, plant.timeSeries)
const readings = M.parseCsv(require('node:fs').readFileSync('./dist/time-example.csv', 'utf8'))
const check = M.compare(series, readings)
console.log(series.energyKwh, series.maxDemandKw, check.raw, check.calibration?.after)
const csv = M.exportCsv(series, check)
```

Browser globals are `LoadCalc`, `LoadCalcTimeSeries` and `LoadCalcMeasurements` respectively. Pass `{ duration, interval, profiles: [{ id, offset, states: [{ name, seconds, kw, pf }] }] }` as the second argument to `simulate(project, config, result?)`. Each load ID can have at most one profile. The optional third argument can reuse an `E.calculate(project)` result from the same project. Assign the configuration to `project.timeSeries` and call `E.exportProject(project)`. Projects without motor operating points then use v7. Motor operating points require v8 through v15 depending on the saved fields.

Call `T.normalize(config, project)` to validate a configuration separately. For custom load methods, bind the same `engine` instance to `T.withEngine(engine).simulate(project, config)`, `require('./dist/report-data.js').withEngine(engine).build(project, result)` and `require('./dist/project-store.js').withEngine(engine).create(storage, edition, uid)`. The bundled browser workers do not load custom methods automatically.

Custom calculations receive the active mode’s effective `load.step`. The saved project keeps its base steps. A custom row without a range strategy still contributes to nominal kW. `projectRanges` marks the result `partial: true` and lists `method` as missing for that row. Its uncertainty is unknown.

Each item in `series.bins` contains `start`, `end`, mean `kw`, mean `kvar` and `peakKw`. The `check.raw` metrics cover all matches. The `check.calibration.before` and `after` metrics cover only the validation period. An unavailable calibration returns `null`. Call `M.exportCsv(series)` to export just the simulated curve. Comparison CSV files use `split` to mark training and validation rows and leave missing readings blank.

## Calculation scope

Select one method per entry. Existing equipment without a method uses the demand factor. Both demand (Kd) and utilization (Ku) are entered as percentages. For utilization, enter the maximum factor Kmax from the applicable group data. The mean is full input × Ku and the design load is mean × Kmax. For a zone, enter area in m² and design active power density in W/m². The product divided by 1,000 gives kW without an additional inrush. Avoid counting the same demand twice.

The engine sums active and reactive demand before calculating apparent power. It assumes lagging power factors. Motor starts can use measured line current and starting PF. Multiplier-based starts use full input kVA and starting PF. Optional per-unit UPS charging power is an extra AC input at the same PF after demand and efficiency adjustments. Multi-step reports compare the scheduled peak with simultaneous startup. The steady planning reference divides running power by target utilization. Starting peaks represent short-duration demand. Verify site derating, voltage and frequency response, motor acceleration, harmonics and phase balance separately.

When a project uses a custom method, reuse only a result returned by the same engine instance. A different engine can register a different formula under the same name. Recalculate after copying a result through JSON or structured cloning, changing formula inputs or replacing the engine.
