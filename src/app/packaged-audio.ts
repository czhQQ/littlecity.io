// Play the shipped music bytes directly from the package. The container's media
// policy can block data URLs on audio elements, even when their bytes are local.
type TrackScript = HTMLScriptElement & {
  littleCityTrack?: [byteLength: number, chunks: string[]];
};

function loadTrack(url: string): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const script: TrackScript = document.createElement('script');
    script.onload = () => {
      script.remove();
      const track = script.littleCityTrack;
      delete script.littleCityTrack;
      try {
        if (!track) throw new Error('Missing packaged music track');
        const [length, chunks] = track;
        const data = new Uint8Array(length);
        let offset = 0;
        for (const chunk of chunks) {
          const bytes = atob(chunk);
          for (let i = 0; i < bytes.length; i++) data[offset++] = bytes.charCodeAt(i);
        }
        if (offset !== length) throw new Error('Incomplete packaged music track');
        resolve(data.buffer);
      } catch (error) {
        reject(error);
      }
    };
    script.onerror = () => {
      script.remove();
      reject(new Error('Unable to load packaged music track'));
    };
    script.src = url;
    document.head.append(script);
  });
}

export function packagedAudio(context: AudioContext, destination: AudioNode) {
  const events = document.createDocumentFragment();
  let url = '';
  let active: AudioBufferSourceNode | null = null;
  let buffer: Promise<AudioBuffer> | null = null;
  let offset = 0;
  let startedAt = 0;
  let playing = false;
  let request = 0;

  function pause(): void {
    if (!playing) return;
    playing = false;
    request++;
    if (!active) return;
    offset += context.currentTime - startedAt;
    active.onended = null;
    active.stop();
    active.disconnect();
    active = null;
  }

  async function decode(): Promise<AudioBuffer> {
    const data = await loadTrack(url);
    return new Promise((resolve, reject) => context.decodeAudioData(data, resolve, reject));
  }

  return {
    volume: 1,
    get paused() {
      return !playing;
    },
    set src(value: string) {
      pause();
      url = value;
      buffer = null;
      offset = 0;
    },
    addEventListener(type: string, listener: EventListener) {
      events.addEventListener(type, listener);
    },
    pause,
    async play(): Promise<void> {
      if (playing) return;
      playing = true;
      const id = ++request;
      try {
        const track = await (buffer ??= decode());
        if (id !== request) return;
        const source = context.createBufferSource();
        source.buffer = track;
        source.connect(destination);
        source.onended = () => {
          source.disconnect();
          active = null;
          offset = 0;
          playing = false;
          events.dispatchEvent(new Event('ended'));
        };
        source.start(0, Math.min(offset, track.duration));
        startedAt = context.currentTime;
        active = source;
      } catch {
        if (id !== request) return;
        playing = false;
        events.dispatchEvent(new Event('error'));
      }
    },
  };
}
