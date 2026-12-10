// Scheduled health check (run by .github/workflows/healthcheck.yml).
// Checks that the live site is up and that every CDIP, NOAA tide and Open-Meteo endpoint the page
// depends on still answers the way the page expects, then reports the result to a Sentry cron monitor.
// Sentry alerts when a check fails, and also when check-ins stop arriving
// (e.g. GitHub disabled the scheduled workflow).
//
// Usage: node healthcheck.mjs [site-url]

const SITE = process.argv[2] || 'https://swell.ahtang.com/';
const WMS = 'https://thredds.cdip.ucsd.edu/thredds/wms/cdip/model/MOP_grids/CA_0.01_forecast.nc';
const BBOX = '-122.995,35.995,-121.095,37.295';  // Monterey Bay, as in index.html
// Public DSN parts of the hao-iv/swell Sentry project (same DSN the page uses).
const CRONS = 'https://o4512544618708992.ingest.us.sentry.io/api/4512572931047424/cron/swell-healthcheck/1402a127ae908d26c855052239563788/';
const SCHEDULE = '17 */3 * * *';  // keep in sync with the workflow's cron

async function get(url, what) {
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) }).catch(err => {
    // Node's bare "fetch failed" hides the real cause (DNS, TLS, timeout).
    throw new Error(`${what}: ${err.cause?.message || err.message} for ${url}`);
  });
  if (!r.ok) throw new Error(`${what}: HTTP ${r.status} from ${url}`);
  return r;
}

async function expectPng(url, what) {
  const r = await get(url, what);
  const type = r.headers.get('content-type') || '';
  // WMS errors come back as 200 with an XML body, so check the type, not just the status.
  if (!type.startsWith('image/png')) throw new Error(`${what}: expected image/png, got "${type}" from ${url}`);
}

async function checks() {
  const html = await (await get(SITE, 'site')).text();
  if (!html.includes('California Ocean Conditions')) throw new Error(`site: ${SITE} doesn't look like the ocean conditions page`);

  const meta = await (await get(`${WMS}?REQUEST=GetMetadata&item=layerDetails&layerName=waveHs`, 'metadata')).json();
  const [y, months] = Object.entries(meta.datesWithData || {}).at(-1) || [];
  if (!y) throw new Error('metadata: datesWithData is empty');
  const [m, days] = Object.entries(months).at(-1);
  const day = `${y}-${String(+m + 1).padStart(2, '0')}-${String(days.at(-1)).padStart(2, '0')}`;
  const steps = (await (await get(`${WMS}?REQUEST=GetMetadata&item=timesteps&layerName=waveHs&day=${day}`, 'timesteps')).json()).timesteps;
  if (!steps?.length) throw new Error(`timesteps: none for ${day}`);
  const last = `${day}T${steps.at(-1).replace('.000', '')}`;
  if (new Date(last) < Date.now() + 24 * 3.6e6) throw new Error(`stale: last forecast time is ${last}`);

  await expectPng(`${WMS}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=waveHs&STYLES=default-scalar/cdip` +
    `&COLORSCALERANGE=0,6.096&NUMCOLORBANDS=10&TRANSPARENT=true&FORMAT=image/png&SRS=EPSG:4326` +
    `&BBOX=${BBOX}&WIDTH=382&HEIGHT=327&TIME=${last}`, 'wave map');
  await expectPng(`https://cdip.ucsd.edu/mops/Dp_vector_map.gd?BBOX=${BBOX}&DATASET=CA_0.01_forecast` +
    `&WIDTH=382&HEIGHT=327&VCOLOR=black&VSPACING=30&VWIDTH=1&VLENGTH=20&TIME=${last}`, 'arrows');
  await expectPng(`https://cdip.ucsd.edu/mops/coastline_map.gd?WMS=WorldMap&LAYERS=Countries,Topography` +
    `&FORMAT=image/png&SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&STYLES=&TRANSPARENT=true&SRS=EPSG:4326` +
    `&BBOX=${BBOX}&WIDTH=382&HEIGHT=327`, 'coastline');

  const nowcast = `${WMS.replace('_forecast.nc', '_nowcast.nc')}`;
  const ncTime = (await (await get(`${nowcast}?REQUEST=GetMetadata&item=layerDetails&layerName=waveHs`, 'nowcast metadata')).json()).nearestTimeIso;
  if (!ncTime) throw new Error('nowcast: no time');
  if (Date.now() - Date.parse(ncTime) > 12 * 3.6e6) throw new Error(`nowcast stale: latest frame is ${ncTime}`);
  await expectPng(`${nowcast}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=waveHs&STYLES=default-scalar/cdip` +
    `&COLORSCALERANGE=0,6.096&NUMCOLORBANDS=10&TRANSPARENT=true&FORMAT=image/png&SRS=EPSG:4326` +
    `&BBOX=${BBOX}&WIDTH=382&HEIGHT=327&TIME=${ncTime}`, 'nowcast map');

  // Tide and weather sources for the default spot (Santa Cruz), with the same parameters the page sends.
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const tides = await (await get('https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions' +
    `&application=swell.ahtang.com&station=9413745&datum=MLLW&units=english&time_zone=gmt&format=json&interval=hilo&begin_date=${today}&range=48`,
    'tides')).json();
  if (!tides.predictions?.length) throw new Error(`tides: no predictions (${tides.error?.message || 'empty response'})`);
  const wx = await (await get('https://api.open-meteo.com/v1/forecast?latitude=36.951&longitude=-122.026&timezone=auto' +
    '&timeformat=unixtime&hourly=temperature_2m,weather_code,is_day,wind_speed_10m,wind_direction_10m,wind_gusts_10m' +
    '&daily=sunrise,sunset&temperature_unit=fahrenheit&past_days=2&forecast_days=7', 'weather')).json();
  if (!wx.hourly?.time?.length) throw new Error('weather: no hourly data');
  const sst = await (await get('https://marine-api.open-meteo.com/v1/marine?latitude=36.951&longitude=-122.026' +
    '&current=sea_surface_temperature&temperature_unit=fahrenheit', 'water temperature (model)')).json();
  if (sst.current?.sea_surface_temperature == null) throw new Error('water temperature (model): no value');
  // A single NOAA sensor dropping out is expected (the page falls back to the model), so only check the API answers.
  await get('https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=water_temperature&application=swell.ahtang.com' +
    '&station=9413450&date=latest&units=english&time_zone=gmt&format=json', 'water temperature (NOAA)');
  return `ok, forecast through ${last}`;
}

async function checkIn(status) {
  if (process.env.SENTRY_CHECKIN !== '1') return;
  await fetch(CRONS, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      status,
      monitor_config: {
        schedule: { type: 'crontab', value: SCHEDULE },
        timezone: 'UTC',
        // GitHub runs scheduled workflows late, and now and then skips one, so a single late, skipped
        // or failed run (or a brief CDIP blip) shouldn't alert. 4 in a row (~12h) is a real outage; this is
        // a convenience page, so half a day to notice is fine.
        checkin_margin: 90,
        max_runtime: 10,
        failure_issue_threshold: 4,
        recovery_threshold: 1,
      },
    }),
  });
}

try {
  console.log(await checks());
  await checkIn('ok');
} catch (err) {
  console.error(err.message);
  await checkIn('error');
  process.exit(1);
}
