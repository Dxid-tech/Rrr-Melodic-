import assert from 'node:assert/strict';
import test from 'node:test';

class FakeAudio extends EventTarget {
  src = '';
  volume = 1;
  pause() {}
  load() {}
  play() { return Promise.resolve(); }
  getAttribute() { return this.src || null; }
  removeAttribute() { this.src = ''; }
}

function makeFakeElement() {
  const attrs = new Map();
  const children = [];
  const el = {
    _id: '',
    get id() { return this._id; },
    set id(v) {
      if (this._id) elements.delete(this._id);
      this._id = v;
      if (v) elements.set(v, el);
    },
    style: {},
    parentElement: null,
    get firstElementChild() { return children[0] || null; },
    setAttribute(name, value) { attrs.set(name, String(value)); },
    getAttribute(name) { return attrs.get(name) ?? null; },
    removeAttribute(name) { attrs.delete(name); },
    appendChild(child) {
      child.parentElement = el;
      children.push(child);
      if (child.id) elements.set(child.id, child);
      return child;
    },
    remove() {},
  };
  return el;
}

const elements = new Map();
const calls = [];
const classes = new Set();
globalThis.Audio = FakeAudio;
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.document = {
  hidden: false,
  documentElement: {
    classList: {
      toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); },
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
    },
  },
  addEventListener() {},
  removeEventListener() {},
  getElementById: (id) => elements.get(id) || null,
  querySelector: () => null,
  createElement: () => makeFakeElement(),
  body: {
    appendChild: (element) => {
      if (element.id) elements.set(element.id, element);
      return element;
    },
  },
  head: { appendChild() {} },
};
globalThis.window = {
  location: { protocol: 'https:', hostname: 'example.test', port: '', origin: 'https://example.test' },
  innerHeight: 844,
  addEventListener() {},
  removeEventListener() {},
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  YT: {
    Player: class {
      constructor(_host, options) {
        calls.push({ initial: options.videoId, controls: options.playerVars.controls });
        setTimeout(() => options.events.onReady({ target: this }), 0);
      }
      unMute() {}
      setVolume() {}
      setSize() {}
      setPlaybackQuality() {}
      setPlaybackQualityRange() {}
      getPlaybackQuality() { return 'large'; }
      getAvailableQualityLevels() { return ['large', 'medium']; }
      pauseVideo() { calls.push('pause'); }
      playVideo() { calls.push('play'); }
      loadVideoById(arg) { calls.push(typeof arg === 'string' ? arg : arg.videoId); }
      getPlayerState() { return 1; }
    },
  },
};
globalThis.fetch = () => { throw new Error('Unexpected alternate audio lookup'); };

const { audioEngine } = await import('../src/lib/audioEngine.ts');
await new Promise((resolve) => setTimeout(resolve, 5));

test('plays the selected video through the YouTube iframe player and toggles presentation', async () => {
  await audioEngine.loadAndPlay('4NRXx6U8ABQ');
  assert.ok(calls.includes('4NRXx6U8ABQ'));
  assert.equal(calls[0].controls, 0);
  assert.equal(audioEngine.isUsingYtIframe(), true);
  const host = elements.get('melodic-yt-iframe-host');
  assert.ok(host);
  assert.equal(host.getAttribute('aria-hidden'), 'true');
  assert.equal(host.style.opacity, '0.002');

  audioEngine.setYtVideoPresentation({
    visible: true,
    rect: { top: 120, left: 16, width: 320, height: 180 },
    cropMode: 'cover',
    zIndex: 58,
  });
  assert.equal(host.getAttribute('aria-hidden'), null);
  assert.equal(host.style.opacity, '1');
  assert.equal(host.style.top, '120px');
  assert.equal(host.style.left, '16px');
  assert.equal(host.style.width, '320px');
  assert.equal(host.style.height, '180px');

  audioEngine.setYtVideoPresentation({ visible: false });
  assert.equal(host.getAttribute('aria-hidden'), 'true');
  assert.equal(host.style.opacity, '0.002');

  audioEngine.pause();
  assert.equal(calls.at(-1), 'pause');
  audioEngine.play();
  assert.equal(calls.at(-1), 'play');
  audioEngine.pause();
});

test('does not silently replace a preview or an unresolved track', async () => {
  const errors = [];
  audioEngine.onError = (message) => errors.push(message);
  await audioEngine.loadAndPlay('https://example.test/preview.m4a', { codec: 'AAC · Preview' });
  assert.equal(audioEngine.isUsingYtIframe(), false);
  assert.equal(audioEngine.audio.src, 'https://example.test/preview.m4a');
  await audioEngine.loadAndPlay('resolve://artist%20title');
  assert.equal(errors.length, 1);
  assert.match(errors[0], /YouTube/i);
});

test('continues to play a local audio file without the YouTube player', async () => {
  await audioEngine.loadAndPlay('blob:local-track', { codec: 'FLAC' });
  assert.equal(audioEngine.audio.src, 'blob:local-track');
  assert.equal(audioEngine.isUsingYtIframe(), false);
});
