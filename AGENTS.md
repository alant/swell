# Agent Notes: swell.ahtang.com

**California Ocean Conditions**: a single static page (`index.html`) for checking the ocean before a dive. It shows every CDIP
wave-model nowcast and forecast frame for a California region at once, laid out like CDIP's deprecated "Swell Forecast summary"
page, plus tide, wind, weather and water temperature for a chosen spot. There's no build step or backend, and no dependencies.

## Rules

- **Never commit or push without the user's explicit permission.** Make changes, show the diff or test results, and ask. A push is a deploy: GitHub Pages publishes `main` to swell.ahtang.com within about a minute.
- Keep CDIP attribution intact, plus the NOAA CO-OPS and Open-Meteo credits (Open-Meteo's CC BY 4.0 license requires one) (footer: CDIP / Scripps Institution of Oceanography / UC San Diego, USACE, CA State Parks DBW, link to cdip.ucsd.edu/m/forecast, "unofficial viewer"). All data and imagery are CDIP's.
- Keep it one dependency-free HTML file unless the user asks otherwise.

## Deploy and infrastructure

- Repo `alant/swell`. Pages serves the `main` branch root. `CNAME` holds `swell.ahtang.com`, and `.nojekyll` turns off Jekyll.
- DNS is on Cloudflare (zone ahtang.com): CNAME `swell` → `alant.github.io`, **DNS only** (grey cloud), so GitHub can issue and renew the HTTPS cert. Wrangler can't edit DNS records (its OAuth scopes only include `zone:read`). DNS changes need the dashboard or a Cloudflare API token with Zone → DNS → Edit.
- **PR review:** `.github/workflows/pr-agent.yml` runs PR-Agent (Gemini, with fallback models, same setup as simapnea) on every PR and posts a review comment. It needs the repo secret `GEMINI_API_KEY`. The repo-specific checks are in `pr_reviewer.extra_instructions`, so update them when a rule above changes. It doesn't run on direct pushes to `main`.
- The main site ahtang.com is a separate repo (`/Users/alant/Developer/11ty`, `alant/11ty`).

## Analytics and monitoring

- **Google Analytics:** separate GA4 property `G-M1849692ZJ`, loaded through the Google tag container `GTM-TQPWR6LB` (the `gtm.js` snippet at the top of `<head>`). Don't reuse ahtang.com's `G-2C6GZ60BVJ`: the user wants swell as its own property. GA4 enhanced measurement counts the URL updates from control changes (`history.replaceState`) as extra page views.
- **Sentry:** project `hao-iv/swell` (same org as stelladict), browser CDN bundle pinned with SRI. The DSN in `index.html` is public by design. Besides uncaught errors, the page reports data-source problems via `report()`, one issue per source (`fingerprint: ['data-source', kind]`), at most once per page load. It's tuned so that one-off failures stay quiet:
  - Nothing is sent from crawlers or headless browsers (`BOT`, also applied in `beforeSend`). Google's smartphone crawler shows up as `Android 6.0.1; Nexus 5X Build/MMB29P` without "Googlebot", and Sentry's own crawler filter misses it.
  - Images: each failure is retried once after 3 s. A source (`wave-map`, `arrows`, `coastline`) is reported once 3 of its images have failed and none has loaded, and only as a `warning`. On 2026-12-09, `cdip.ucsd.edu/mops` overlays failed for one real Mac Chrome three times (Chrome blocked them with `ERR_BLOCKED_BY_ORB`), while 128 cookie-less requests all returned PNGs. The likely cause is CDIP's sticky load balancer (`AWSALB` cookie, 7 days) pinning that browser to a bad backend. The overlay host sends no CORS headers, so the page can't load them without cookies.
  - Fetches (`fetchJson`): network failures are retried once and then reported as `warning`, since they're usually the visitor's connection or a blocker. An HTTP error status or an unusable body (the provider changed something) is reported as `error`, as are "no forecast times" and a stale forecast (last frame < 24h ahead).
  - Sentry's default rule notifies on high-priority issues, so `warning`s don't alert. The health check below is the real outage alarm.
  - Sentry alert rule `CDIP map images failing for many visitors` (id 6484642) emails when an "images are not loading" warning in production is seen by more than 10 different visitors in 24 hours, at most once a day. That catches overlays failing widely even when the health check passes.
  - `environment` is `development` on localhost.
- **Health check:** `.github/workflows/healthcheck.yml` runs `healthcheck.mjs` every 3 hours (cron `17 */3 * * *`, kept in sync with `SCHEDULE` in the script). It checks the live site, every CDIP endpoint, and the NOAA tide and Open-Meteo endpoints, then checks in to the Sentry cron monitor `swell-healthcheck`. Each check-in sends the monitor config (`checkin_margin` 90 min, `failure_issue_threshold` 4). Sentry opens an issue after 4 failed or missed check-ins in a row, about 12 hours, so a single late or skipped GitHub run or a brief CDIP blip doesn't alert. That includes check-ins that stop arriving altogether (GitHub disables scheduled workflows after 60 days without repo activity; re-enable it in the Actions tab).
- Run locally: `node healthcheck.mjs http://localhost:8787/` (with `node dev.mjs` running). Check-ins only happen with `SENTRY_CHECKIN=1`.

## Local development

`node dev.mjs` (port 8787 by default, or `node dev.mjs 8788`), then open http://localhost:8787/. It has no dependencies, turns caching off, and reloads open pages whenever a file here changes; it injects the reload snippet as it serves, so `index.html` itself is unchanged. `python3 -m http.server 8787` also works, but without reload, and browsers may cache the page. The reload connection never closes, so headless Chrome's `--virtual-time-budget` screenshots hang against `dev.mjs`. Use the DevTools protocol (`Page.captureScreenshot`) or a plain server for those. Opening `file://` works too, but Sentry will tag events as production.

To check the theme, switch the Theme control (Light/Dark override the system, Auto follows it). To test Auto in both modes, use DevTools' command menu (Cmd+Shift+P → "Emulate CSS prefers-color-scheme: dark/light"). In headless Chrome, `--force-dark-mode` makes the system dark. A saved theme lives in `localStorage` (`swell.prefs`), so test it with a profile where it has been set, or clear storage to get back to Auto.

## CDIP data source (how the page works)

- Forecast dataset: `https://thredds.cdip.ucsd.edu/thredds/wms/cdip/model/MOP_grids/CA_0.01_forecast.nc` (ncWMS inside THREDDS). It sends `Access-Control-Allow-Origin: *`, which is why a static page can read metadata.
- Times: `REQUEST=GetMetadata&item=layerDetails&layerName=waveHs` gives `datesWithData`. **Months are 0-based** (`"11"` = December). Then `item=timesteps&day=YYYY-MM-DD` gives that day's times (currently 01/07/13/19 UTC, about 4 days ahead). `GetCapabilities` leaves the time `<Dimension>` empty, so don't use it for times.
- Nowcast: `.../MOP_grids/CA_0.01_nowcast.nc` (same server, layers and palette; `DATASETS` in `index.html`). It's hourly, covers only the last few hours, and trails real time by about 2 hours. `item=layerDetails` gives `nearestTimeIso`, which is its newest frame. The arrows overlay takes `DATASET=CA_0.01_nowcast`. The page shows that one frame as a "Now" row above the forecast. If it fails to load, the row is left out, and a nowcast older than 12h is reported as stale.
- Each map stacks three images: WMS `GetMap` (raster, `STYLES=default-scalar/cdip`, `COLORSCALERANGE` in **meters**), `cdip.ucsd.edu/mops/Dp_vector_map.gd` (direction arrows) and `cdip.ucsd.edu/mops/coastline_map.gd` (land and labels). Region bounding boxes and pixel sizes in `REGIONS` were copied from cdip.ucsd.edu/m/forecast/.
- WMS errors can return HTTP 200 with an XML body. Check the content type (`image/png`), not only the status.
- The legend comes from WMS `GetLegendGraphic` with the same palette, so it always matches the maps.
- The old summary page lives on as the Wayback snapshot `20250711181455` of `cdip.ucsd.edu/themes/cdip?d2=p54&pb=1&u2=t:rs:p:Hs:r:Monterey_Bay_Swell_Forecast:c:forecast:h:summary`. As of 2026-12, CDIP still generates its PNG (`/model_images/local_tz_filter.gd?map=Monterey_Bay_Swell_Forecast-Hs-u1-PST-summary.png`), but it's deprecated, so don't depend on it.

## Tide, wind and weather

- `SPOTS` in `index.html` lists coastal points north to south. Each region offers the spots that fall inside its `bbox` (computed, not hand-listed); `REGIONS[r].spot` is the default. `localStorage` key `swell.prefs` holds every control in `SAVED` (region, parameter, Hs scale, color bands, time zone, wind units, arrows, theme) plus `picks`, which maps each region to the spot last picked there, so switching regions and back restores it. Saved values that no longer match an option fall back to the defaults. URL params override saved values, and opening a shared link saves its settings but doesn't change `picks`. The theme (Auto/Light/Dark, default Auto = system) is the exception: it's per device, never written to or read from the URL. A small `<head>` script reads it from `swell.prefs` and sets `data-theme` on `<html>` before first paint (no flash). The CSS dark palette is repeated under `@media (prefers-color-scheme: dark) :root:not([data-theme="light"])` and `:root[data-theme="dark"]`, so edit both. Storage is per origin, so localhost:8787, localhost:8788 and swell.ahtang.com each keep their own.
- Tides: NOAA CO-OPS `api/prod/datagetter`, `product=predictions&interval=hilo&datum=MLLW&time_zone=gmt` (CORS `*`). Each spot's `tide` is the nearest open-coast prediction station (bay and slough interiors skipped). Many are subordinate stations that only give highs and lows, so the curve between them is a half-cosine interpolation. NOAA errors come back as HTTP 200 with an `error` object.
- Wind and weather: Open-Meteo `v1/forecast` (CORS `*`, no key), hourly wind speed (km/h, converted locally for the mph/kt/km/h control), direction, gusts, temperature, WMO weather code, `is_day`, plus daily sunrise/sunset for the night shading. `past_days=2` covers frames already in the past. Free tier is non-commercial.
- Water temperature (the tile beside the legend): the latest NOAA CO-OPS `product=water_temperature` reading from the nearest sensor in `WATER_STATIONS`, if one is within 15 miles of the spot and the reading is under 6 hours old. Otherwise it uses the Open-Meteo Marine model (`marine-api.open-meteo.com/v1/marine`, `current=sea_surface_temperature`) and labels it as a model estimate. Sensors drop out at times (San Francisco had no data on 2026-12-09), so only a failure of both sources is reported to Sentry (`water`).
