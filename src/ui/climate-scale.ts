import { holdYear } from '@/life/season';
import { partPhases } from '@/life/signals';
import { t } from '@/i18n';

// The time, season and weather sliders (design section 7; src/ui/slider.ts). Each button shows what
// is held and opens its slider; a "running" or "auto" stop lets the clock, the year or the sky go on.
export const timeStops = () => [
  { id: 'run', label: t('Running'), icon: 'time-run' },
  { id: 'dawn', label: t('Dawn'), icon: 'time-dawn' },
  { id: 'day', label: t('Day'), icon: 'time-day' },
  { id: 'dusk', label: t('Dusk'), icon: 'time-dusk' },
  { id: 'night', label: t('Night'), icon: 'time-night' },
] as const;
export const seasonStops = () => [
  { id: 'run', label: t('Running'), icon: 'season-run' },
  { id: 'spring', label: t('Spring'), icon: 'season-spring' },
  { id: 'summer', label: t('Summer'), icon: 'season-summer' },
  { id: 'autumn', label: t('Autumn'), icon: 'season-autumn' },
  { id: 'winter', label: t('Winter'), icon: 'season-winter' },
  { id: 'festival', label: t('Festival'), icon: 'season-festival' },
] as const;
export const weatherStops = () => [
  { id: 'auto', label: t('Auto'), icon: 'weather-auto' },
  { id: 'clear', label: t('Clear'), icon: 'weather-clear' },
  { id: 'cloudy', label: t('Cloudy'), icon: 'weather-cloudy' },
  { id: 'wind', label: t('Wind'), icon: 'weather-wind' },
  { id: 'fog', label: t('Mist'), icon: 'weather-fog' },
  { id: 'rain', label: t('Rain'), icon: 'weather-rain' },
  { id: 'storm', label: t('Storm'), icon: 'weather-storm' },
  { id: 'snow', label: t('Snow'), icon: 'weather-snow' },
] as const;

export const dayMarks = (): number[] => {
  const ph = partPhases();
  return [ph.dawn.mid, ph.day.mid, ph.dusk.mid, ph.night.mid];
};
export const yearMarks = (): number[] => (['spring', 'summer', 'autumn', 'winter', 'festival'] as const).map((s) => holdYear(s));

/** Where along a slider's held stops a value falls: `marks` rise round a loop (the day, the year). */
export function along(value: number, marks: readonly number[]): number {
  const n = marks.length;
  let best = 0, bestD = Infinity;
  for (let i = 0; i < n - 1; i++) {
    const span = (((marks[i + 1]! - marks[i]!) % 1) + 1) % 1;
    const into = (((value - marks[i]!) % 1) + 1) % 1;
    if (into <= span) return i + into / Math.max(1e-6, span);
  }
  // Outside the stretch the stops cover (between the last stop and the first): the nearer end.
  for (const [i, m] of [[0, marks[0]!], [n - 1, marks[n - 1]!]] as const) {
    const d = Math.min((((value - m) % 1) + 1) % 1, (((m - value) % 1) + 1) % 1);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}
/** The value at a position along the stops, going forward round the loop between two marks. */
export function valueAt(pos: number, marks: readonly number[]): number {
  const i = Math.min(marks.length - 2, Math.max(0, Math.floor(pos)));
  const span = (((marks[i + 1]! - marks[i]!) % 1) + 1) % 1;
  return (marks[i]! + span * Math.min(1, Math.max(0, pos - i))) % 1;
}
