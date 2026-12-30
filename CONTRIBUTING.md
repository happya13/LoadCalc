# Contributing

Use a fictional load schedule when reporting a problem. Include the steps to reproduce it, the expected and observed values with units, browser version and project format. Remove client names, site details and template libraries from shared backups.

## Local checks

Run `npm test`, `npm run check:motor` and `npm run check:ranges`. CI targets Node.js 18, 22 and 24 on Linux, and 24 on Windows. Prefer a supported runtime. No build or npm install is required. Start the demo with `npm start`.

For browser and PDF checks, leave the server running. In another terminal, use a Python virtual environment with Chromium and a font that supports Chinese text. CI uses Python 3.12 and Noto CJK.

```sh
python -m pip install playwright==1.61.0 pymupdf==1.28.2
python -m playwright install chromium
python tests/project_workflow.py
python tests/network_workflow.py
python tests/electrical_workflow.py
python tests/linked_schedule.py
python tests/simulation_workflow.py
python tests/workbench_workflow.py
python tests/storage_workflow.py
python tests/load_editor_workflow.py
python tests/profile_review.py
python tests/profiles_workflow.py
python tests/methods_workflow.py
python tests/editor_modules_workflow.py
```

If you use a custom `PORT` for the server, set `LOADCALC_URL` to the matching URL in the test terminal, for example `http://127.0.0.1:4174/`. The workflows use isolated browser profiles.

CI installs locked wheels using `python -m pip install --require-hashes --only-binary=:all: -r requirements-browser-ci.txt` on CPython 3.12, Linux x86_64. These hashes are platform-specific. See [third-party terms](THIRD_PARTY.md) before distributing test tools. For architecture, releases and rollbacks, see [Maintenance](docs/maintenance.md).

## Support and review

Use the official repository's issue tracker, when available, for reproducible bugs and questions. Use [private reporting](SECURITY.md) for sensitive issues. Be specific and respectful, avoid personal remarks and do not share others' private information. Maintainers should review calculation changes against independent examples and record compatibility decisions. No response time is promised for development builds.

## Pull requests

- Keep changes focused. Describe the user-visible effect, tests run and any saved-file compatibility change.
- Edit the source directly in `dist/`. The engine validates project and template data, `network.js` manages nodes and modes, and `electrical.js` handles phase and starting calculations.
- Start a customized distribution in `dist/config/`. See the [customization guide](docs/customization.md) and check a generated profile before adding a new switch or extension.
- Include a test with expected kW, kvar, kVA and line currents for formula changes. For mode changes, verify that each mode keeps its own `steps` array after a v1 JSON round trip.
- Check both languages, desktop and mobile layouts, and the printed report after interface changes.
- Confirm that any new code, data or assets can be redistributed with the project. Record third-party sources and include any required notices. Keep `LICENSE` and `dist/LICENSE.txt` identical.
- State that you have permission to submit your contribution under MIT or identify the separate terms for third-party material. Disclose material AI assistance and describe the human checks performed. Keep confidential data out of prompts, fixtures and screenshots.
