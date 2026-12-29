# Security and data recovery

LoadCalc is a local browser application. The included Node server listens on loopback. For a shared deployment, use a dedicated HTTPS origin. Other scripts served from the same origin can access the same browser storage. The default stylesheet requests Google Fonts. The offline setup in the README explains how to disable these requests.

## Reporting a security issue

Use the official repository's private security reporting form if it is enabled. If it is unavailable, ask the distributor or a maintainer for a private channel without posting technical details. A monitored address and a response schedule have not yet been confirmed for this development build.

Provide the build version, platform, impact, steps using a fictional project and the first version known to be affected. Do not include credentials, customer records, raw browser storage, meter readings, complete backups or service logs containing private paths. Ordinary usage questions can follow the [contribution guide](CONTRIBUTING.md).

## Before upgrading

Export each project and the template library. Reopen copies in a separate browser profile and compare the load IDs, steps, totals and template count. Retain the original files, application version and site data. Opening the same origin in another tab shares the original storage. A damaged record may still contain recoverable snapshots.

If data is missing, stop saving on that origin. Preserve the original browser profile and use the recovery controls described in the README. Keep raw recovery files private. Do not lower format versions by hand. Use an isolated, compatible reader to verify recovery before clearing site data.

## Maintenance scope

Development builds have no guaranteed support lifetime. The release checklist requires the publisher to verify the private contact route, supported versions, patch process and notice to affected users before general availability.
