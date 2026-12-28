const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Element {
  constructor() { this.children = []; this.style = {setProperty(name, value) { this[name] = value; }}; this.attributes = {}; this.listeners = {}; this.classList = {contains: () => false, remove() {}}; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(name, listener) { this.listeners[name] = listener; }
}
const document = new Element();
document.createElement = () => new Element();
document.createElementNS = () => new Element();
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'mapartist-network.js'), 'utf8'), {
  window, document, AbortController, ResizeObserver: class { observe() {} disconnect() {} }
});

const works = [
  {name: 'A', type: 'FLAT', palette: 'CARPETONLY', artists: ['Artist', 'Partner']},
  {name: 'B', type: ' flat ', palette: ' carpetonly '},
  {name: 'C', type: 'FLAT', palette: 'FULLCOLOUR'},
  {name: 'D', type: 'SLOPED', palette: 'GREYSCALE'},
  {name: 'E', type: 'SLOPED', palette: 'TWOCOLOUR'},
  {name: 'F', type: '', palette: null},
  {name: 'G', type: 'OTHER', palette: 'custom'}
];
const root = new Element();
window.MapartistNetwork.mount({root, artist: 'Artist', works, getImage: () => null});
const world = root.children[0].children[0];
const nodes = className => world.children.filter(node => node.className === className);
const types = nodes('art-network-type');
const palettes = nodes('art-network-palette');
const artworks = nodes('art-network-node');
assert.deepEqual(types.map(node => node.textContent), ['Flat', 'Sloped', 'Unknown', 'Other']);
assert.deepEqual(palettes.map(node => node.textContent), ['Flat Carpet', 'Flat Full colour', 'Sloped Greyscale', 'Sloped Two colour', 'Unknown', 'Other Custom']);
assert.deepEqual(artworks.map(node => node.children[1].textContent), works.map(work => work.name));
assert.equal(palettes.length, 6);
const position = node => ({x: parseFloat(node.style.left), y: parseFloat(node.style.top)});
const centre = position(nodes('art-network-centre')[0]);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const radii = [types, palettes, artworks].map(group => distance(centre, position(group[0])));
assert.ok(radii[0] < radii[1] && radii[1] < radii[2]);
assert.ok(types.some(node => position(node).x < centre.x));
assert.ok(types.some(node => position(node).x > centre.x));
const allNodes = [nodes('art-network-centre')[0], ...types, ...palettes, ...artworks];
for (let i = 0; i < allNodes.length; i++) {
  for (let j = 0; j < i; j++) {
    const a = position(allNodes[i]), b = position(allNodes[j]);
    assert.ok(Math.abs(a.x - b.x) >= 150 || Math.abs(a.y - b.y) >= 120, 'nodes overlap');
  }
}
const largeRoot = new Element();
window.MapartistNetwork.mount({
  root: largeRoot, artist: 'Artist',
  works: Array.from({length: 200}, (_, i) => ({name: `Work ${i}`, type: `type ${i % 5}`, palette: `palette ${i % 13}`})),
  getImage: () => null
});
const largeNodes = largeRoot.children[0].children[0].children.filter(node =>
  ['art-network-centre', 'art-network-type', 'art-network-palette', 'art-network-node'].includes(node.className));
for (let i = 0; i < largeNodes.length; i++) {
  for (let j = 0; j < i; j++) {
    const a = position(largeNodes[i]), b = position(largeNodes[j]);
    assert.ok(Math.abs(a.x - b.x) >= 150 || Math.abs(a.y - b.y) >= 120, 'large network nodes overlap');
  }
}
artworks[0].listeners.click({detail: 0});
assert.equal(root.children[2].children[0].textContent, 'A');
assert.equal(root.children[2].children[1].textContent, 'With Partner');
artworks[1].listeners.click({detail: 0});
assert.equal(root.children[2].children[1].textContent, 'Solo artwork');

const communityRoot = new Element();
const communityWorks = [
  ...works,
  {name: 'H', type: 'FLAT', palette: 'CARPETONLY', artists: ['Solo']},
  {name: 'I', type: 'FLAT', palette: 'CARPETONLY', artists: ['', '  ']}
];
window.MapartistNetwork.mount({root: communityRoot, artist: null, works: communityWorks, getImage: () => null});
const communityWorld = communityRoot.children[0].children[0];
const communityNodes = className => communityWorld.children.filter(node => node.className === className);
const communityArtworks = communityNodes('art-network-node');
assert.equal(communityNodes('art-network-centre')[0].textContent, 'Community');
assert.deepEqual(communityNodes('art-network-type').map(node => node.textContent), types.map(node => node.textContent));
assert.deepEqual(communityNodes('art-network-palette').map(node => node.textContent), palettes.map(node => node.textContent));
assert.deepEqual(communityArtworks.map(node => node.children[1].textContent), ['A', 'B', 'H', 'I', 'C', 'D', 'E', 'F', 'G']);
const communityCredit = node => {
  node.listeners.click({detail: 0});
  return communityRoot.children[2].children[1].textContent;
};
assert.equal(communityCredit(communityArtworks[0]), 'By Artist, Partner');
assert.equal(communityArtworks[0].attributes['aria-pressed'], 'true');
assert.equal(communityCredit(communityArtworks.find(node => node.children[1].textContent === 'H')), 'By Solo');
assert.equal(communityArtworks[0].attributes['aria-pressed'], 'false');
assert.equal(communityCredit(communityArtworks[1]), 'Artist unknown');
assert.equal(communityCredit(communityArtworks.find(node => node.children[1].textContent === 'I')), 'Artist unknown');
