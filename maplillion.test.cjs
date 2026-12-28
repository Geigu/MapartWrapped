const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {parseCSV, joinArchive} = require('./mapartist-data.js');
const {normalize, buildGame, categories, advanceDepth, depthBlocks, createGame, playTurn, suggestAnswer, resultStats, shareResult} = require('./maplillion.js');

assert.equal(normalize('  ＭＡＰ\t Name  '), 'map name');
assert.equal(normalize('Artist’s “Map”'), `artist's "map"`);
assert.equal(normalize('Cafe\u0301'), normalize('Café'));
assert.equal(normalize(null), '');
assert.equal(advanceDepth(0, 0), 10 / 3);
assert.equal(advanceDepth(20, null), 20);
assert.equal(advanceDepth(0, 1), 25 / 3);
assert.equal(advanceDepth(95, 1), 100);
assert.equal(depthBlocks(0), 0);
assert.equal(depthBlocks(5.03), 19);
assert.equal(depthBlocks(100), 384);
let depth = 0;
for (let i = 0; i < 12; i++) depth = advanceDepth(depth, 1);
assert.equal(depthBlocks(depth), 384);

// Exercise every question against the bundled CSV and Discord snapshot, not answer fixtures.
const context = {window: {}};
vm.runInNewContext(fs.readFileSync(require.resolve('./default-data.js'), 'utf8'), context);
const realRows = parseCSV(context.window.MAPART_DEFAULT_CSV);
const realSnapshot = context.window.MAPART_DEFAULT_SNAPSHOT;
const realArtist = realRows.find(row => row.artists.length && row.url)?.artists[0];
const realSelected = joinArchive(realRows, realSnapshot, realArtist).posts;
const realQuestions = buildGame(realSelected, realArtist, realRows, realSnapshot);
assert.equal(realQuestions.length, 12);
assert.equal(new Set(realQuestions.map(q => q.id)).size, 12);
const realGame = createGame(realQuestions);
for (const question of realQuestions) {
  const unused = question.items.find(item => !realGame.history.some(turn => turn.item?.key === item.key));
  assert.ok(unused, question.prompt);
  assert.equal(playTurn(realGame, unused.name).status, 'correct', question.prompt);
}
assert.equal(realGame.round, 12);
assert.equal(playTurn(realGame, null).status, 'finished');

const url = id => `https://cdn.discordapp.com/attachments/1/${id}/image.png`;
const row = (id, name, artists = ['Ada'], width = 1, height = 1, type = 'FLAT', palette = 'CARPETONLY') =>
  ({url: url(id), name, artists, width, height, type, palette});
const post = (id, attachments, count, sent_at = '2026-01-01T00:00:00Z') => ({
  id: String(id), attachments: attachments.map(n => `1/${n}`), sent_at,
  reactions: count === null ? null : [{count}]
});
const rows = [
  row(1, 'Shared'), row(2, 'ＳＨＡＲＥＤ', ['Ada'], 2, 2),
  row(3, 'Stairs', ['Bea'], 2, 1, 'STAIRCASED', 'FULLCOLOUR'),
  row(4, 'Team', ['Ada', 'Bea'], 1, 2), row(5, 'Zero'),
  row(6, 'Tie A'), row(7, 'Tie B'), row(8, 'Unknown'),
  row(9, 'Ambiguous'), row(10, 'Orphan'), row(11, 'Conflict'),
  row(12, 'At boundary', ['Bea'], 2, 2, 'STAIRCASED', 'FULLCOLOUR'),
  row(13, 'Below boundary', ['Bea'], 3, 1, 'STAIRCASED', 'FULLCOLOUR'),
  row(14, 'Same post', ['Bea']), row(15, 'Same post', ['Bea'])
];
const snapshot = {posts: [
  post(101, [1], 0), post(102, [2], 10), post(103, [3], 5),
  post(104, [4], 5), post(105, [5], 0), post(106, [6], 5), post(107, [7], 5),
  post(108, [8], null), post(109, [9], 3), post(110, [9], 4),
  post(111, [11], 3), post(111, [11], 4),
  post(112, [12], 8, '2026-02-01T00:30:00+01:00'), post(113, [13], 9),
  post(114, [14, 15], 7), post(114, [14, 15], 7)
]};
const selected = [post(101, [1], 0), post(102, [2], 10), post(104, [4], 5), post(105, [5], 0), post(106, [6], 5), post(107, [7], 5), post(108, [8], null)];
const questions = buildGame(selected, 'Ada', [...rows, rows[0]], snapshot);
assert.deepEqual(questions.map(q => q.id).slice(0, 8), ['artist', 'carpet', 'staircased', 'collab', 'large', 'single', 'fullcolour', 'month']);
assert.equal(questions.length, 12);
assert.ok(!questions.some(q => ['portrait', 'landscape', 'square'].includes(q.id)));
const get = id => questions.find(q => q.id === id);
const item = (id, name) => get(id).items.find(x => x.key === normalize(name));
assert.ok(!item('artist', 'Stairs'));
assert.ok(item('staircased', 'Stairs'));
assert.ok(item('collab', 'Team'));
assert.ok(item('large', 'At boundary'));
assert.ok(!item('large', 'Below boundary'));
assert.ok(item('single', 'Zero'));
assert.ok(item('fullcolour', 'Stairs'));
assert.equal(get('month').prompt, 'Name a map posted in January');
assert.ok(item('month', 'At boundary')); // UTC, not local timestamp month.
assert.deepEqual(new Set(get('staircased').items.map(x => x.key)), new Set(['stairs', 'at boundary', 'below boundary']));
assert.deepEqual(new Set(get('collab').items.map(x => x.key)), new Set(['team']));
assert.deepEqual(new Set(get('large').items.map(x => x.key)), new Set(['shared', 'at boundary']));
assert.deepEqual(item('artist', 'Shared').counts, [0, 10]);
assert.equal(get('artist').items.filter(x => x.key === 'shared').length, 1);
assert.deepEqual(item('carpet', 'Same post').counts, [7]);
assert.equal(item('artist', 'Tie A').rarity, item('artist', 'Tie B').rarity);
assert.equal(item('artist', 'Tie A').category, item('artist', 'Tie B').category);
assert.ok(item('artist', 'Zero').rarity > item('artist', 'Tie A').rarity);
assert.equal(item('artist', 'Zero').counts[0], 0);
assert.equal(item('artist', 'Unknown').rarity, null);
assert.equal(item('artist', 'Unknown').category, null);
for (const q of questions) for (const forbidden of ['Ambiguous', 'Orphan', 'Conflict']) assert.ok(!item(q.id, forbidden));
const community = buildGame(selected, null, rows, snapshot);
assert.equal(community.length, 12);
assert.equal(community[0].prompt, 'Name a map in the archive');
assert.ok(community[0].items.some(x => x.key === 'stairs'));
assert.deepEqual(community.slice(1), questions.slice(1));
const namedCommunityRows = rows.map((entry, index) => index === 0 ? {...entry, artists: ['Community']} : entry);
const namedCommunity = buildGame(selected, 'Community', namedCommunityRows, snapshot);
assert.equal(namedCommunity[0].prompt, 'Name a map by Community');
assert.ok(!namedCommunity[0].items.some(x => x.key === 'stairs'));
const noArtist = buildGame([], 'Nobody', rows, snapshot);
assert.equal(noArtist.length, 12);
assert.equal(noArtist[0].prompt, 'Name a map in the archive');
assert.ok(noArtist[0].items.some(x => x.key === 'stairs'));
const bea = buildGame([post(103, [3], 5)], 'Bea', rows, snapshot);
assert.ok(item('artist', 'Shared'));
assert.ok(bea[0].items.some(x => x.key === 'stairs'));
assert.ok(!bea[0].items.some(x => x.key === 'shared'));
assert.deepEqual(buildGame([], '', [], {posts: []}), []);

const same = createGame(questions);
assert.equal(playTurn(same, '').status, 'empty');
assert.equal(playTurn(same, 'not a title').status, 'unknown');
assert.equal(same.round, 0);
const firstTurn = playTurn(same, ' shared ');
assert.equal(firstTurn.status, 'correct');
assert.equal(firstTurn.descent, depthBlocks(same.depth));
const beforeSecond = depthBlocks(same.depth);
assert.equal(playTurn(same, 'ＳＨＡＲＥＤ').status, 'used');
assert.equal(same.round, 1);
assert.equal(same.history.length, 1);
assert.equal(depthBlocks(same.depth), beforeSecond);
const secondTurn = playTurn(same, 'Same post');
assert.equal(secondTurn.status, 'correct');
assert.equal(secondTurn.descent, depthBlocks(same.depth) - beforeSecond);
const skippedDepth = same.depth;
assert.equal(playTurn(same, null).status, 'skipped');
assert.equal(same.depth, skippedDepth);
while (same.round < 12) assert.equal(playTurn(same, null).status, 'skipped');
assert.equal(same.history.length, 12);
assert.equal(playTurn(same, 'Shared').status, 'finished');
assert.ok(categories.length === 4);

const uniformSnapshot = {posts: snapshot.posts.map(p => ({...p, reactions: [{count: 0}]}))};
const uniform = buildGame(selected, 'Ada', rows, uniformSnapshot);
assert.equal(uniform[0].items.find(x => x.key === 'zero').category, null);
assert.equal(uniform[0].items.find(x => x.key === 'zero').rarity, null);
const tied = [
  {status: 'correct', timeMs: 1040, item: {name: 'A', rarity: .9, category: categories[3]}},
  {status: 'correct', timeMs: 1049, item: {name: 'B', rarity: .9, category: categories[3]}},
  {status: 'correct', timeMs: 1500, item: {name: 'C', rarity: null, category: null}},
  {status: 'skipped'}
];
assert.deepEqual(resultStats(tied).fastest.map(turn => turn.item.name), ['A', 'B']);
assert.deepEqual(resultStats(tied).best.map(turn => turn.item.name), ['A', 'B']);
assert.deepEqual(resultStats([{status: 'timeout'}]).best, []);
assert.equal(shareResult({depth: 25, history: tied}, 'https://example.test/'), 'Maplillion\n96 blocks\n🟧🟧⬛⬛\nhttps://example.test/');
assert.equal(shareResult({depth: 0, history: [{status: 'correct', item: {category: categories[1]}}]}, 'https://example.test/'), 'Maplillion\n0 blocks\n🟦\nhttps://example.test/');
const suggestions = {items: [
  {key: normalize('The Veiled Empress'), name: 'The Veiled Empress'},
  {key: normalize('A Different Map'), name: 'A Different Map'},
  {key: normalize('Red Flower'), name: 'Red Flower'},
  {key: normalize('Blue Flower'), name: 'Blue Flower'}
]};
assert.equal(suggestAnswer(suggestions, 'veiled empress').name, 'The Veiled Empress');
assert.equal(suggestAnswer(suggestions, 'veiled emprss').name, 'The Veiled Empress');
assert.equal(suggestAnswer(suggestions, 'empress').name, 'The Veiled Empress');
assert.equal(suggestAnswer({items: [{key: 'plate', name: 'Plate'}]}, 'ChinesePlate').name, 'Plate');
assert.equal(suggestAnswer(suggestions, 'flower'), null);
assert.equal(suggestAnswer({items: [{key: 'the apple', name: 'The Apple'}, {key: 'an apple', name: 'An Apple'}]}, 'apple'), null);
assert.equal(suggestAnswer(suggestions, 'abc'), null);
assert.equal(suggestAnswer(suggestions, 'unrelated completely'), null);
console.log('Maplillion game rules: OK');
