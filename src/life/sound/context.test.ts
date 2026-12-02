import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { collect } from '../../../tests/helpers/gc';
import { currentAudio, holdAudio, releaseAudio } from './context';

let made = 0;
let closed = 0;
class Fake {
  state = 'running';
  constructor() {
    made++;
  }
  close() {
    closed++;
    this.state = 'closed';
    return Promise.resolve();
  }
}

afterEach(() => {
  // Let go of anything a test left held, so the module state starts clean.
  releaseAudio();
  releaseAudio();
  releaseAudio();
  vi.unstubAllGlobals();
  made = 0;
  closed = 0;
});

describe('shared audio context', () => {
  it('three holders share one context', () => {
    vi.stubGlobal('AudioContext', Fake);
    const a = holdAudio();
    expect(holdAudio()).toBe(a);
    expect(holdAudio()).toBe(a);
    expect(made).toBe(1);
  });

  it('closes only when the last holder lets go', () => {
    vi.stubGlobal('AudioContext', Fake);
    holdAudio();
    holdAudio();
    releaseAudio();
    expect(closed).toBe(0);
    releaseAudio();
    expect(closed).toBe(1);
  });

  it('a fresh context after every holder released it', () => {
    vi.stubGlobal('AudioContext', Fake);
    const first = holdAudio();
    releaseAudio();
    const second = holdAudio();
    expect(made).toBe(2);
    expect(second).not.toBe(first);
    expect(second.state).not.toBe('closed');
  });

  it('the native host and foreground queries let go of the sound of previous towns', async () => {
    const runtime = readFileSync(new URL('../../../wechat/runtime.js', import.meta.url), 'utf8');
    const create = runInNewContext(runtime + '\nexports.create', { exports: {}, setTimeout, clearTimeout });
    const host = create({ createWebAudioContext: () => new Fake() }, { width: 390, height: 844 }, {}, 'TapTap');
    vi.stubGlobal('AudioContext', host.AudioContext);
    function visitTown(): WeakRef<AudioContext> {
      expect(currentAudio()).toBeNull();
      const first = holdAudio();
      holdAudio();
      expect(currentAudio()).toBe(first);
      releaseAudio();
      expect(currentAudio()).toBe(first);
      releaseAudio();
      expect(currentAudio()).toBeNull();
      return new WeakRef(first);
    }
    const references = Array.from({ length: 20 }, visitTown);
    expect(closed).toBe(20);
    await collect();
    expect(references.filter(r => r.deref())).toHaveLength(0);
    expect(host.AudioContext).toBe(AudioContext);
  });

  it.each(['throw', 'reject'] as const)('releases ownership if native close fails with %s', async (mode) => {
    const error = new Error('audio device unavailable');
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const close = vi.fn(() => {
        if (mode === 'throw') throw error;
        return Promise.reject(error);
      });
      vi.stubGlobal('AudioContext', class extends Fake { override close = close; });
      const previous = holdAudio();
      releaseAudio();
      await Promise.resolve();
      expect(currentAudio()).toBeNull();
      expect(close).toHaveBeenCalledOnce();
      expect(warning).toHaveBeenCalledWith('关闭小镇音效', error);
      vi.stubGlobal('AudioContext', Fake);
      expect(holdAudio()).not.toBe(previous);
    } finally {
      warning.mockRestore();
    }
  });
});
