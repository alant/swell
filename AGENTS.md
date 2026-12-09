# Agent Notes: swell.ahtang.com

A single static page (`index.html`) that shows every CDIP wave-model forecast frame for a region at once,
laid out like CDIP's deprecated "Swell Forecast summary" page. There's no build step or backend, and no dependencies.

## Rules

- **Never commit or push without the user's explicit permission.** Make changes, show the diff or test results, and ask. A push is a deploy: GitHub Pages publishes `main` to swell.ahtang.com within about a minute.
- Keep CDIP attribution intact (footer: CDIP / Scripps Institution of Oceanography / UC San Diego, USACE, CA State Parks DBW, link to cdip.ucsd.edu/m/forecast, "unofficial viewer"). All data and imagery are CDIP's.
- Keep it one dependency-free HTML file unless the user asks otherwise.

## Deploy and infrastructure

- Repo `alant/swell`. Pages serves the `main` branch root. `CNAME` holds `swell.ahtang.com`, and `.nojekyll` turns off Jekyll.
- DNS is on Cloudflare (zone ahtang.com): CNAME `swell` → `alant.github.io`, **DNS only** (grey cloud), so GitHub can issue and renew the HTTPS cert. Wrangler can't edit DNS records (its OAuth scopes only include `zone:read`). DNS changes need the dashboard or a Cloudflare API token with Zone → DNS → Edit.
- The main site ahtang.com is a separate repo (`/Users/alant/Developer/11ty`, `alant/11ty`).

## Analytics and monitoring

- **Google Analytics:** separate GA4 property `G-M1849692ZJ`, loaded through the Google tag container `GTM-TQPWR6LB` (the `gtm.js` snippet at the top of `<head>`). Don't reuse ahtang.com's `G-2C6GZ60BVJ`: the user wants swell as its own property. GA4 enhanced measurement counts the URL updates from control changes (`history.replaceState`) as extra page views.
- **Sentry:** project `hao-iv/swell` (same org as stelladict), browser CDN bundle pinned with SRI. The DSN in `index.html` is public by design. Besides uncaught errors, the page reports CDIP problems via `report()`: metadata fetch failures, no forecast times, a stale forecast (last frame < 24h ahead), and map/arrow/coastline image load failures. Each kind is reported once per page load. `environment` is `development` on localhost.
- **Health check:** `.github/workflows/healthcheck.yml` runs `healthcheck.mjs` every 6 hours (cron `17 */6 * * *`, kept in sync with `SCHEDULE` in the script). It checks the live site and every CDIP endpoint, then checks in to the Sentry cron monitor `swell-healthcheck`. Sentry opens an issue after 2 consecutive failures, or when check-ins stop arriving (GitHub disables scheduled workflows after 60 days without repo activity; re-enable it in the Actions tab).
- Run locally: `node healthcheck.mjs http://localhost:8787/`. Check-ins only happen with `SENTRY_CHECKIN=1`.

## Local development

`python3 -m http.server 8787` in this directory, then open http://localhost:8787/. Opening `file://` works too, but Sentry will tag events as production.

## CDIP data source (how the page works)

- Forecast dataset: `https://thredds.cdip.ucsd.edu/thredds/wms/cdip/model/MOP_grids/CA_0.01_forecast.nc` (ncWMS inside THREDDS). It sends `Access-Control-Allow-Origin: *`, which is why a static page can read metadata.
- Times: `REQUEST=GetMetadata&item=layerDetails&layerName=waveHs` gives `datesWithData`. **Months are 0-based** (`"11"` = December). Then `item=timesteps&day=YYYY-MM-DD` gives that day's times (currently 01/07/13/19 UTC, about 4 days ahead). `GetCapabilities` leaves the time `<Dimension>` empty, so don't use it for times.
- Each map stacks three images: WMS `GetMap` (raster, `STYLES=default-scalar/cdip`, `COLORSCALERANGE` in **meters**), `cdip.ucsd.edu/mops/Dp_vector_map.gd` (direction arrows) and `cdip.ucsd.edu/mops/coastline_map.gd` (land and labels). Region bounding boxes and pixel sizes in `REGIONS` were copied from cdip.ucsd.edu/m/forecast/.
- WMS errors can return HTTP 200 with an XML body. Check the content type (`image/png`), not only the status.
- The legend comes from WMS `GetLegendGraphic` with the same palette, so it always matches the maps.
- The old summary page lives on as the Wayback snapshot `20250711181455` of `cdip.ucsd.edu/themes/cdip?d2=p54&pb=1&u2=t:rs:p:Hs:r:Monterey_Bay_Swell_Forecast:c:forecast:h:summary`. As of 2026-12, CDIP still generates its PNG (`/model_images/local_tz_filter.gd?map=Monterey_Bay_Swell_Forecast-Hs-u1-PST-summary.png`), but it's deprecated, so don't depend on it.
