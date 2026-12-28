const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Element {
  constructor() { this.items = []; this.listeners = {}; this.style = {}; this.hidden = false; }
  appendChild(item) { this.items.push(item); return item; }
  append(...items) { this.items.push(...items); }
  replaceChildren(...items) { this.items = items; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  setAttribute(name, value) { this[name] = value; }
  add(item) { this.items.push(item); }
  focus() { this.focused = true; }
  select() { this.selected = true; }
  remove() {}
}

function setup({artist = 'Artist & Co', clipboardFails = false, fallbackWorks = true, href = 'https://example.github.io/project/?old=1#old'} = {}) {
  const panel = new Element();
  const shareRoot = new Element();
  const body = new Element();
  const copied = [], timers = [], cleared = [];
  const document = {
    body,
    getElementById: id => id === 'share-panel' ? panel : shareRoot,
    createElement: () => new Element(),
    execCommand: () => fallbackWorks
  };
  const location = new URL(href);
  const window = {isSecureContext: true};
  const navigator = {clipboard: {writeText: async value => {
    if (clipboardFails) throw new Error('Denied');
    copied.push(value);
  }}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'mapartist-share.js'), 'utf8'), {
    window, document, location, navigator, URL, Intl,
    Option: function(text, value) { this.text = text; this.value = value; },
    setTimeout: (callback, delay) => { const timer = {callback, delay}; timers.push(timer); return timer; },
    clearTimeout: timer => { cleared.push(timer); }
  });
  const city = {dataset: {cityId: 'paris-fr'}};
  const slide = (title, content = {}, ending = false) => ({
    hidden: true,
    querySelector: selector => selector === 'h2' ? {textContent: title} : content[selector] || null,
    classList: {contains: name => name === 'story-finale' && ending}
  });
  const slides = [slide('First story'), slide('Your maps, city-sized', {'#city-comparison': city}),
    slide('Share', {'#share-panel': panel}), slide('Finale', {}, true), slide('Gallery', {'#gallery': {}})];
  slides[1].hidden = false;
  window.MapartistShare.mount({artist, slides, gallery: [], canExportGallery: () => false});
  const controls = shareRoot.items[0];
  return {panel, controls, slides, copied, body, timers, cleared};
}

(async () => {
  const state = setup();
  await state.controls.items[0].listeners.click();
  assert.equal(state.copied[0], 'https://example.github.io/project/?artist=Artist+%26+Co&story=your-maps-city-sized&city=paris-fr');
  const select = state.panel.items.find(item => item.id === 'export-category');
  assert.deepEqual(select.items.map(item => item.value), ['0', '1', '4']);
  state.slides[1].hidden = true;
  state.slides[4].hidden = false;
  await state.controls.items[0].listeners.click();
  assert.equal(state.copied[1], 'https://example.github.io/project/?artist=Artist+%26+Co&story=gallery');
  assert.equal(state.timers[1].delay, 2000);
  assert.ok(state.cleared.includes(state.timers[0]));
  assert.equal(state.controls.items[1].textContent, 'Story link copied.');
  state.timers[1].callback();
  assert.equal(state.controls.items[1].textContent, '');

  const local = setup({href: 'http://127.0.0.1:18767/mapartist-preview.html'});
  await local.controls.items[0].listeners.click();
  assert.equal(local.controls.items[1].textContent, 'Story link copied.');
  assert.equal(local.copied[0], 'http://127.0.0.1:18767/mapartist-preview.html?artist=Artist+%26+Co&story=your-maps-city-sized&city=paris-fr');
  const status = local.panel.items.find(item => item.role === 'status');
  await local.panel.items.find(item => item.textContent === 'Copy profile link').listeners.click();
  assert.equal(status.textContent, 'Profile link copied.');
  await local.panel.items.find(item => item.textContent === 'Copy iframe embed').listeners.click();
  assert.equal(status.textContent, 'Iframe HTML copied.');

  const community = setup({artist: null});
  await community.controls.items[0].listeners.click();
  assert.equal(community.copied[0], 'https://example.github.io/project/?community=1&story=your-maps-city-sized&city=paris-fr');
  await community.panel.items.find(item => item.textContent === 'Copy community link').listeners.click();
  assert.equal(community.copied[1], 'https://example.github.io/project/?community=1');
  assert.equal(community.panel.items.find(item => item.role === 'status').textContent, 'Community link copied.');
  await community.panel.items.find(item => item.textContent === 'Copy iframe embed').listeners.click();
  assert.equal(community.copied[2], '<iframe src="https://example.github.io/project/?community=1" title="Community — Mapartist Wrapped" width="100%" height="800" loading="lazy"></iframe>');

  const namedCommunity = setup({artist: 'Community'});
  await namedCommunity.controls.items[0].listeners.click();
  assert.equal(namedCommunity.copied[0], 'https://example.github.io/project/?artist=Community&story=your-maps-city-sized&city=paris-fr');

  const communityFallback = setup({artist: null, clipboardFails: true, fallbackWorks: false});
  await communityFallback.controls.items[0].listeners.click();
  assert.equal(communityFallback.controls.items[2].value, 'https://example.github.io/project/?community=1&story=your-maps-city-sized&city=paris-fr');
  assert.equal(communityFallback.controls.items[2].selected, true);
  await communityFallback.panel.items.find(item => item.textContent === 'Copy iframe embed').listeners.click();
  const manual = communityFallback.panel.items.find(item => item.rows === 4);
  assert.equal(manual.value, '<iframe src="https://example.github.io/project/?community=1" title="Community — Mapartist Wrapped" width="100%" height="800" loading="lazy"></iframe>');
  assert.equal(manual.selected, true);

  const file = setup({href: 'file:///mapartist-preview.html'});
  await file.controls.items[0].listeners.click();
  assert.match(file.controls.items[1].textContent, /HTTP or HTTPS/);
  assert.equal(file.panel.items.find(item => item.textContent === 'Copy iframe embed').disabled, true);

  const legacy = setup({clipboardFails: true});
  await legacy.controls.items[0].listeners.click();
  assert.equal(legacy.body.items[0].value, 'https://example.github.io/project/?artist=Artist+%26+Co&story=your-maps-city-sized&city=paris-fr');
  assert.equal(legacy.body.items[0].selected, true);
  assert.equal(legacy.controls.items[1].textContent, 'Story link copied.');

  const fallback = setup({clipboardFails: true, fallbackWorks: false});
  await fallback.controls.items[0].listeners.click();
  assert.equal(fallback.controls.items[2].hidden, false);
  assert.equal(fallback.controls.items[2].value, 'https://example.github.io/project/?artist=Artist+%26+Co&story=your-maps-city-sized&city=paris-fr');
  assert.equal(fallback.controls.items[2].selected, true);
  assert.match(fallback.controls.items[1].textContent, /Clipboard access was denied/);
  assert.equal(fallback.timers[0].delay, 6000);
})().catch(error => { console.error(error); process.exitCode = 1; });
