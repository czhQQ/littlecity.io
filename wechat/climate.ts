import type { TownSignals } from '@/life/signals';
import { along, dayMarks, valueAt, weatherStops, yearMarks } from '@/ui/climate-scale';
import type { Settings } from './model';

export type ClimateControl = 'time' | 'season' | 'weather';

/** The settings are committed stops. A finger only changes the live town until release. */
export function createClimateControls(read: () => TownSignals, settings: Settings) {
  const weather = weatherStops();
  let previewing: { control: ClimateControl; original: number } | null = null;

  function cancel(control?: ClimateControl) {
    if (!previewing || (control && previewing.control !== control)) return;
    const { control: active, original } = previewing;
    previewing = null;
    const signals = read();
    if (active === 'time') {
      signals.setPhase(original);
      signals.glideTime(settings.time);
    } else if (active === 'season') {
      signals.setYear(original);
      signals.glideSeason(settings.season);
    } else signals.previewWeather(null);
  }

  function preview(control: ClimateControl, position: number) {
    if (!Number.isFinite(position)) return;
    if (previewing && previewing.control !== control) cancel();
    // The running/automatic stop is chosen on release, just like the desktop rail.
    if (position < 0.5) return;
    const signals = read();
    if (!previewing) {
      const original = control === 'time' ? signals.time.phase : control === 'season' ? signals.season.year : 0;
      previewing = { control, original };
    }
    if (control === 'time') signals.scrubTime(valueAt(position - 1, dayMarks()));
    else if (control === 'season') signals.scrubYear(valueAt(position - 1, yearMarks()));
    else {
      const stop = weather[Math.min(weather.length - 1, Math.round(position))]!;
      if (stop.id !== 'auto' && signals.weatherHolding !== stop.id) signals.previewWeather(stop.id);
    }
  }

  function commit(control: ClimateControl) {
    if (previewing && previewing.control !== control) cancel();
    const weatherPreview = previewing?.control === 'weather';
    previewing = null;
    const signals = read();
    if (control === 'time') signals.glideTime(settings.time);
    else if (control === 'season') signals.glideSeason(settings.season);
    else if (weatherPreview || signals.weatherHolding !== settings.weather) signals.holdWeather(settings.weather);
  }

  function position(control: ClimateControl) {
    const signals = read();
    if (control === 'time') return signals.holding === 'run' ? 0 : 1 + along(signals.time.phase, dayMarks());
    if (control === 'season') return signals.seasonHolding === 'run' ? 0 : 1 + along(signals.season.year, yearMarks());
    return Math.max(0, weather.findIndex(stop => stop.id === signals.weatherHolding));
  }

  return { preview, cancel, commit, position };
}
