const assert = require('node:assert/strict');
const {reactionCombos, biggestDrops, rankArtists} = require('./mapartist-insights.js');

const emoji = (name, count = 1) => ({emoji_key: `unicode:${name}`, name, discord_id: null, count});
const a = emoji('a'), b = emoji('b'), c = emoji('c');
const comboPosts = [
  {id: '1', reactions: [b, a, a, emoji('c', 0)]},
  {id: '2', reactions: [c, a]},
  {id: '3', reactions: [a, b, c]},
  {id: '3', reactions: [a, b, c]}
];
assert.deepEqual(reactionCombos(comboPosts), [
  {emojis: [a, b], posts: 2}, {emojis: [a, c], posts: 2}
]);
assert.deepEqual(reactionCombos([{reactions: [a, emoji('b', 0)]}]), []);

const work = (artists, width, height, id) => ({artists, width, height, url: `https://cdn.discordapp.com/attachments/10/${id}/image.png`});
const drop1 = {works: [work(['Ada'], 2, 3, 1), work(['Ada'], 1, 2, 2)]};
const drop2 = {works: [work(['Ada'], 4, 2, 3)]};
const bad = {works: [work(['Ada'], 4, 2, 4), work(['Ada'], 0, 2, 5)]};
const missing = {works: [work(['Ada'], null, 2, 6)]};
const overflow = {works: [work(['Ada'], Number.MAX_SAFE_INTEGER, 1, 7), work(['Ada'], 1, 1, 8)]};
const productOverflow = {works: [work(['Ada'], Number.MAX_SAFE_INTEGER, 2, 9)]};
assert.deepEqual(biggestDrops([drop1, drop2, bad, missing]), {
  drops: [{post: drop1, area: 8}, {post: drop2, area: 8}], excluded: 2
});
assert.deepEqual(biggestDrops([overflow, productOverflow]), {
  drops: [{post: overflow, area: 9007199254740992n}], excluded: 1
});
assert.deepEqual(biggestDrops([]), {drops: [], excluded: 0});
assert.deepEqual(biggestDrops([missing]), {drops: [], excluded: 1});

const rows = [
  work(['Ada', 'ADA', 'Bea'], 2, 3, 1),
  work(['ada'], 1, 2, 2),
  work(['Bea'], 2, 1, 3),
  work(['Cal'], 0, 2, 4),
  work(['Dan'], null, 2, 5),
  work(['Ada'], 0, 1, 4),
  work(['Eve'], 4, 2, 6)
];
const snapshot = {posts: [
  {id: '1', attachments: ['10/1', '10/1', '10/2', '10/3'], reactions: [emoji('a', 4)]},
  {id: '2', attachments: ['10/4', '10/5'], reactions: [emoji('a', 2)]},
  {id: '3', attachments: ['10/4', '10/6'], reactions: [emoji('a', 4)]}
]};
assert.deepEqual(rankArtists(rows, snapshot, ' ADA '), {
  entries: {rank: 1, value: 3, total: 5}, area: {rank: 1, value: 8, total: 3},
  posts: {rank: 1, value: 1, total: 4}, reactions: {rank: 1, value: 4, total: 4}
});
assert.deepEqual(rankArtists(rows, snapshot, 'Bea'), {
  entries: {rank: 2, value: 2, total: 5}, area: {rank: 1, value: 8, total: 3},
  posts: {rank: 1, value: 1, total: 4}, reactions: {rank: 1, value: 4, total: 4}
});
assert.deepEqual(rankArtists(rows, snapshot, 'Cal'), {
  entries: {rank: 3, value: 1, total: 5}, area: null, posts: null, reactions: null
});
assert.deepEqual(rankArtists(rows, snapshot, 'Dan'), {
  entries: {rank: 3, value: 1, total: 5}, area: null,
  posts: {rank: 1, value: 1, total: 4}, reactions: {rank: 4, value: 2, total: 4}
});
assert.deepEqual(rankArtists(rows, null, 'Ada'), {
  entries: {rank: 1, value: 3, total: 5}, area: {rank: 1, value: 8, total: 3}, posts: null, reactions: null
});
assert.deepEqual(rankArtists(rows, snapshot, 'Unknown'), {entries: null, area: null, posts: null, reactions: null});
const duplicate = work(['Ada', 'ADA'], 1, 1, 1);
assert.deepEqual(rankArtists([duplicate, duplicate], snapshot, 'ada'), {
  entries: {rank: 1, value: 2, total: 1}, area: {rank: 1, value: 2, total: 1},
  posts: {rank: 1, value: 1, total: 1}, reactions: {rank: 1, value: 4, total: 1}
});
const huge = [work(['A'], Number.MAX_SAFE_INTEGER, 1, 1), work(['A'], 1, 1, 2), work(['B'], Number.MAX_SAFE_INTEGER, 1, 3)];
assert.equal(rankArtists(huge, null, 'B').area.rank, 2);
assert.equal(rankArtists(huge, null, 'A').area.value, 9007199254740992n);
console.log('Insights: OK');
