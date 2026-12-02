// The town, the fires and the raids all make sound, and building an AudioContext
// costs tens of milliseconds inside the player's first tap. They share one, so
// that cost is paid once; it closes when the last of them lets go.
let ac: AudioContext | null = null;
let holders = 0;

/** Used by the mini-game's foreground/background handlers without acquiring a holder. */
export function currentAudio(): AudioContext | null {
  if (ac?.state === 'closed') ac = null;
  return ac;
}

export function holdAudio(): AudioContext {
  ac = currentAudio() ?? new AudioContext();
  holders++;
  return ac;
}

export function releaseAudio(): void {
  if (holders === 0) return;
  holders--;
  if (holders === 0 && ac) {
    const closing = ac;
    ac = null;
    if (closing.state !== 'closed') {
      const failed = (error: unknown) => console.warn('关闭小镇音效', error);
      try { void Promise.resolve(closing.close()).catch(failed); }
      catch (error) { failed(error); }
    }
  }
}
