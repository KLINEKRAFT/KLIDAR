# KLIDAR

A private, phone-first web app for browsing bare-earth lidar terrain across North America and flagging possible Native American mounds and earthworks. Every flag is a possibility, not a site: never dig, never share locations, and report anything promising to the Oklahoma Archeological Survey.

- Design: [docs/superpowers/specs/2026-12-11-klidar-design.md](docs/superpowers/specs/2026-12-11-klidar-design.md)
- Data endpoint tests: [docs/endpoint-tests.md](docs/endpoint-tests.md)

## Build and deploy

The Vercel project `klidar` builds every push: `npm run build` (type check, then Vite) to `dist/`, plus the `api/` functions. Keep deployment protection on (Standard Protection: it covers preview and per-deployment addresses, not the production address, where the Supabase sign-in guards the data).

Tests: `npm test`.
