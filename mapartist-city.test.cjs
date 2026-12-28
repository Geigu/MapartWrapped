const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

class Element {
  constructor() {
    this.dataset = {}; this.listeners = {}; this.children = {}; this.items = [];
    this.classes = new Set();
    this.classList = {add: value => this.classes.add(value), remove: value => this.classes.delete(value), contains: value => this.classes.has(value)};
  }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  querySelector(selector) { return this.children[selector] || (selector === 'button' ? (this.children[selector] = new Element()) : undefined); }
  replaceChildren() { this.items = []; this.cleared = true; }
  appendChild(item) { this.items.push(item); }
  setAttribute(name, value) { this[name] = value; }
}
class FakeMap {
  constructor(options) { this.options = options; this.events = {}; this.sources = {}; this.layers = {}; FakeMap.last = this; }
  on(name, callback) { this.events[name] = callback; }
  once(name, callback) { queueMicrotask(callback); }
  off() {}
  isStyleLoaded() { return true; }
  setProjection(value) { this.projection = value; }
  addSource(name, source) { this.sources[name] = {...source, play() {}, pause() {}, setData(data) { this.data = data; }}; }
  addLayer(layer) { this.layers[layer.id] = layer; }
  getLayer(name) { return this.layers[name]; }
  setPaintProperty(name, key, value) { this.layers[name].paint[key] = value; }
  removeLayer(name) { delete this.layers[name]; }
  removeSource(name) { delete this.sources[name]; }
  getSource(name) { return this.sources[name]; }
  getCanvas() { return {toDataURL: () => 'data:image/png;base64,snapshot'}; }
  getZoom() { return this.zoom || 9; }
  getBounds() { return {getWest: () => 13.403, getEast: () => 13.407, getNorth: () => 52.522, getSouth: () => 52.518}; }
  resize() {}
  jumpTo(value) { this.camera = value; }
  flyTo(value) { this.camera = value; }
  stop() { this.stopped = true; }
  triggerRepaint() {}
  remove() { this.removed = true; }
}
function makeRoot() {
  const root = new Element();
  root.children = Object.fromEntries(['.city-map-view', '.city-map', '.city-status', '.city-retry', '.city-result', '.city-result strong', '.city-result span', '.city-controls', '.city-select', '.city-head h3', 'details.city-note'].map(key => [key, new Element()]));
  return root;
}
const geometry = {type: 'Polygon', coordinates: [[[13.404, 52.519], [13.406, 52.519], [13.406, 52.521], [13.404, 52.521], [13.404, 52.519]]]};
const paris = {type: 'Polygon', coordinates: [[[2.351, 48.856], [2.353, 48.856], [2.353, 48.858], [2.351, 48.858], [2.351, 48.856]]]};
const capitals = [
  {id: 'berlin-de', name: 'Berlin', country: 'Germany', code: 'de'},
  {id: 'paris-fr', name: 'Paris', country: 'France', code: 'fr'},
  {id: 'beijing-cn', name: 'Beijing', country: 'China', code: 'cn'},
  {id: 'canberra-au', name: 'Canberra', country: 'Australia', code: 'au'},
  {id: 'remote-aa', name: 'Remote', country: 'A', code: 'aa'},
  {id: 'missing-bb', name: 'Missing', country: 'B', code: 'bb'}
];
const flush = () => new Promise(resolve => setImmediate(resolve));
function setup(fetcher) {
  const document = new Element();
  document.createElement = type => {
    if (type !== 'canvas') return new Element();
    const canvas = {width: 0, height: 0};
    const ctx = {beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, clearRect() {},
      fillRect(...args) { (this.rects ||= []).push(args); },
      getImageData() { return {data: new Uint8ClampedArray(canvas.width * canvas.height * 4).fill(255)}; }};
    canvas.getContext = () => ctx; canvas.context = ctx; return canvas;
  };
  const window = {matchMedia: () => ({matches: true}), location: {search: ''}, maplibregl: {Map: FakeMap}};
  const timers = new Map();
  let timerId = 0;
  const context = {window, document, navigator: {userActivation: {isActive: true}}, Intl, WeakMap, Map, URLSearchParams, AbortController,
    setTimeout: (fn, ms) => { const id = ++timerId; timers.set(id, {fn, ms}); return id; },
    clearTimeout: id => timers.delete(id),
    fetch: fetcher, requestAnimationFrame: () => 1, cancelAnimationFrame: () => {}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'mapartist-city.js'), 'utf8'), context);
  return {window, document, navigator: context.navigator, timers, ...window.MapartistCity};
}
const response = data => ({ok: true, json: async () => data});
const localFetch = async url => url.includes('capitals.json') ? response({capitals}) : response({'62422': geometry, '71525': paris});

(async () => {
  const {compare, geometryArea, coverageGrid, mount} = setup(localFetch);
  assert.equal(compare(16384, 1).percent, 1.6384);
  assert.equal(compare(2500000, 1).percent, 250);
  assert.equal(compare(null, 1), null);
  assert.equal(compare(-1, 1), null);
  const square = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
  const hole = [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75], [0.25, 0.25]];
  const outer = geometryArea({type: 'Polygon', coordinates: [square]});
  const inner = geometryArea({type: 'Polygon', coordinates: [hole]});
  assert.ok(Math.abs(outer - 12364) < 5);
  assert.ok(Math.abs(geometryArea({type: 'Polygon', coordinates: [square, hole]}) - (outer - inner)) < 0.001);
  assert.ok(Math.abs(geometryArea({type: 'MultiPolygon', coordinates: [[square], [square]]}) - 2 * outer) < 0.001);
  assert.throws(() => geometryArea({type: 'Polygon', coordinates: []}), /boundary/i);
  assert.throws(() => coverageGrid({type: 'Polygon', coordinates: [square]}, [0, 0], outer), /limit/i);
  for (const [longitude, latitude] of [[116.4074, 39.9042], [149.13, -35.28]]) {
    const large = {type: 'Polygon', coordinates: [[
      [longitude - 2, latitude - 2], [longitude + 2, latitude - 2],
      [longitude + 2, latitude + 2], [longitude - 2, latitude + 2], [longitude - 2, latitude - 2]
    ]]};
    const grid = coverageGrid(large, [longitude, latitude], geometryArea(large), 2000000);
    assert.ok(grid.canvas.width < 200 && grid.canvas.height < 200);
    grid.paint(2);
    assert.equal(grid.canvas.context.rects.length > 0, true);
  }
  const dateline = {type: 'Polygon', coordinates: [[[179, -1], [-179, -1], [-179, 1], [179, 1], [179, -1]]]};
  const wrapped = coverageGrid(dateline, [179.999, 0], geometryArea(dateline), 16384);
  assert.ok(wrapped.coordinates[1][0] > 180);
  wrapped.paint(0.016384);
  assert.equal(wrapped.canvas.context.rects.length, 1);
  const scattered = coverageGrid(dateline, [179.999, 0], 0.01, 54919168);
  assert.equal(scattered.limited, true);
  const partiallyScattered = coverageGrid(dateline, [179.999, 0], 6000, 4915200000);
  assert.equal(partiallyScattered.limited, true);
  const oneMap = coverageGrid(geometry, [13.405, 52.52], geometryArea(geometry), 16384);
  oneMap.paint(0.016384);
  assert.equal(oneMap.canvas.context.rects.length, 1);
  assert.deepEqual(oneMap.canvas.context.rects[0].slice(2), [2, 2]);

  const root = makeRoot(), instance = mount({root, blocks: 16384, cityId: 'invalid'});
  assert.equal(FakeMap.last, undefined);
  await flush();
  assert.equal(root.dataset.cityId, 'berlin-de');
  let fullscreenCalls = 0;
  root.requestFullscreen = () => { fullscreenCalls++; return Promise.resolve(); };
  instance.show();
  assert.equal(fullscreenCalls, 1);
  await flush();
  const map = FakeMap.last;
  assert.equal(map.sources.city.data.geometry, geometry);
  assert.equal(map.options.canvasContextAttributes.preserveDrawingBuffer, true);
  assert.ok(map.camera.zoom > 9);
  assert.equal(map.sources.coverage.canvas.context.rects.length, 1);
  assert.deepEqual(map.sources.coverage.canvas.context.rects[0].slice(2), [2, 2]);
  const select = root.children['.city-select']; select.value = 'paris-fr'; select.listeners.change(); await flush();
  assert.equal(root.dataset.cityId, 'paris-fr');
  assert.equal(map.sources.city.data.geometry, paris);
  assert.equal(map.camera.center[0], 2.3522);
  instance.finish(); assert.equal(root.dataset.citySnapshot, 'data:image/png;base64,snapshot');
  await instance.prepareShare();
  assert.equal(map.camera.center[0], 2.3522);
  assert.equal(root.dataset.citySnapshot, 'data:image/png;base64,snapshot');
  instance.destroy(); assert.equal(map.removed, true);

  const missingRoot = makeRoot();
  const missing = setup(async url => url.includes('capitals.json') ? response({capitals}) : response({})).mount({root: missingRoot, blocks: 0});
  await flush(); missing.show(); await flush();
  assert.match(missingRoot.children['.city-status'].textContent, /boundary unavailable/i);
  assert.equal(missingRoot.children['.city-retry'].hidden, false); missing.destroy();

  let resolveBoundaries;
  const requests = [];
  const raceFetch = async url => {
    requests.push(url);
    if (url.includes('capitals.json')) return response({capitals});
    if (url.includes('capital-static')) return response({});
    return new Promise(resolve => { resolveBoundaries = resolve; });
  };
  const race = setup(raceFetch), raceRoot = makeRoot();
  const raceInstance = race.mount({root: raceRoot, blocks: 1, cityId: 'berlin-de'});
  await flush(); raceInstance.show(); await flush();
  const raceSelect = raceRoot.children['.city-select']; raceSelect.value = 'paris-fr'; raceSelect.listeners.change();
  resolveBoundaries(response({'62422': geometry, '71525': paris})); await flush();
  assert.equal(raceRoot.dataset.cityId, 'paris-fr');
  assert.equal(FakeMap.last.sources.city.data.geometry, paris);
  raceSelect.value = 'missing-bb'; raceSelect.listeners.change(); await flush();
  assert.match(raceRoot.children['.city-status'].textContent, /no verified static boundary/i);
  assert.ok(requests.every(url => !url.includes('/api/')));
  raceInstance.destroy();

  const staticRoot = makeRoot();
  const staticInstance = setup(async url => url.includes('capitals.json') ? response({capitals}) : response({
    'remote-aa': {geometry, center: [13.405, 52.52], label: 'Example district', source: 'Example source'}
  })).mount({root: staticRoot, blocks: 1, cityId: 'remote-aa'});
  await flush(); staticInstance.show(); await flush();
  assert.equal(FakeMap.last.sources.city.data.geometry, geometry);
  assert.match(staticRoot.children['.city-result'].items[0].textContent, /Example district/);
  assert.match(staticRoot.children['details.city-note'].items[0].textContent, /Example source/);
  staticInstance.destroy();

  const fallback = setup(localFetch), fallbackRoot = makeRoot();
  const fallbackShell = fallbackRoot.children['.city-map'];
  fallbackRoot.requestFullscreen = () => Promise.reject(new Error('denied'));
  const fallbackInstance = fallback.mount({root: fallbackRoot, blocks: 1});
  await flush(); fallbackInstance.show(); await flush();
  assert.equal(fallbackRoot.classList.contains('city-expanded'), true);
  const hint = fallbackShell.items.find(item => item.className === 'city-escape-hint');
  assert.equal(hint.hidden, true);
  [...fallback.timers.values()].find(timer => timer.ms === 5000).fn();
  assert.equal(hint.hidden, false);
  hint.querySelector('button').listeners.click();
  assert.equal(hint.hidden, true);
  fallback.document.listeners.keydown({key: 'Escape'});
  assert.equal(fallbackRoot.classList.contains('city-expanded'), false);
  fallbackInstance.destroy();

  const deep = setup(localFetch), deepRoot = makeRoot();
  deep.navigator.userActivation.isActive = false;
  let requested = false;
  deepRoot.requestFullscreen = () => { requested = true; return Promise.resolve(); };
  const deepInstance = deep.mount({root: deepRoot, blocks: 1});
  await flush(); deepInstance.show();
  assert.equal(requested, false);
  assert.equal(deepRoot.classList.contains('city-expanded'), true);
  deepInstance.destroy();
  assert.equal(deep.timers.size, 0);
})().catch(error => { console.error(error); process.exitCode = 1; });
