// The offline mini-tool bundle uses these hooks without loading the web analytics module.
import type * as webAnalytics from './analytics';

const ignore = (): void => undefined;

export const startAnalytics: typeof webAnalytics.startAnalytics = ignore;
export const track: typeof webAnalytics.track = ignore;
export const tally: typeof webAnalytics.tally = ignore;
export const watchGrowth: typeof webAnalytics.watchGrowth = ignore;
export const slowDevice: typeof webAnalytics.slowDevice = ignore;
export const frameDrawn: typeof webAnalytics.frameDrawn = ignore;
export const builtByHand: typeof webAnalytics.builtByHand = ignore;
export const refused: typeof webAnalytics.refused = ignore;
export const townShown: typeof webAnalytics.townShown = ignore;
