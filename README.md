# swell.ahtang.com

**California Ocean Conditions**: a one-page check of ocean conditions before a dive. It shows every [CDIP](https://cdip.ucsd.edu/m/forecast/) wave-model nowcast and forecast frame for a California region, laid out like CDIP's old "Swell Forecast summary" page.

Each day also shows tide predictions (NOAA CO-OPS) and wind and weather (Open-Meteo) for a chosen spot in the region.

All wave forecast data and map imagery load live from CDIP (Coastal Data Information Program, Scripps Institution of Oceanography, UC San Diego). This is an unofficial viewer that is not affiliated with CDIP.

Static page with no build step, served by GitHub Pages.

## Run locally

```sh
node dev.mjs          # or: node dev.mjs 8788 for another port
```

Then open http://localhost:8787/. No install is needed. The page reloads itself whenever you save a file.

To preview the themes, use the **Theme** control at the end of the controls row: Light and Dark override the system, and Auto follows it. To see what Auto looks like in the other mode without changing your OS setting, open Chrome DevTools, press Cmd+Shift+P (Ctrl+Shift+P on Windows/Linux), and run "Emulate CSS prefers-color-scheme: dark" (or "light"). The emulation only affects Auto. localhost keeps its own saved settings, separate from swell.ahtang.com.
