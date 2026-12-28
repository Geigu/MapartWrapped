const assert = require('node:assert/strict');
const {parseCSV, artistKey, artistNames, attachmentKey, summarize, joinArchive} = require('./mapartist-data.js');
const header = 'name,artist,width,height,type,palette,image_url';
const rows = parseCSV(`${header}\r\n"A, map","Ada, Bea",2,3,FLAT,FULLCOLOUR,https://example.com/a,123\r\nB,"Ada, Cal",1,1,STAIRCASED,UNKNOWN,,456\r\n"C ""quoted""",Ada,0,3,UNKNOWN,UNKNOWN,,789\r\n`);
assert.equal(rows[0].name, 'A, map');
assert.deepEqual(rows[0].artists, ['Ada', 'Bea']);
assert.equal(rows[2].name, 'C "quoted"');
const stats = summarize(rows, 'Ada');
assert.equal(stats.works.length, 3);
assert.equal(stats.totalTiles, 7);
assert.equal(stats.average, 3.5);
assert.equal(stats.median, 3.5);
assert.equal(stats.solo, 1);
assert.deepEqual(stats.partners, [['Bea', 1], ['Cal', 1]]);
assert.equal(stats.biggest[0].name, 'A, map');
assert.equal(stats.sized.length, 2);
assert.equal(summarize(rows, 'nobody').average, null);
assert.throws(() => parseCSV(`${header}\n"unfinished`), /Unclosed/);
const wrappedRecord = 'Remain,"ISSHI, Vorks",5,8,FLAT,FULLCOLOUR,https://cdn.discordapp.com/attachments/10/1/image.png';
const wrappedCSV = `${header}\n"${wrappedRecord.replaceAll('"', '""')}"\n`;
assert.deepEqual(parseCSV(wrappedCSV)[0].artists, ['ISSHI', 'Vorks']);
assert.equal(parseCSV(wrappedCSV)[0].name, 'Remain');
const wrappedLiteral = 'Vapepens "eats ass","solaver, pi_po",1,1,FLAT,FULLCOLOUR,https://cdn.discordapp.com/attachments/10/2/image.png';
const wrappedLiteralCSV = `${header}\n"${wrappedLiteral.replaceAll('"', '""')}"\n`;
assert.equal(parseCSV(wrappedLiteralCSV)[0].name, 'Vapepens "eats ass"');
assert.deepEqual(parseCSV(wrappedLiteralCSV)[0].artists, ['solaver', 'pi_po']);
assert.throws(() => parseCSV('wrong,header\na,b'), /CSV must contain/);
const variants = parseCSV(`${header}\nOne,"geigi, Buddy, BUDDY",1,1,FLAT,FULLCOLOUR,https://cdn.discordapp.com/attachments/10/1/a.png\nTwo,"Geigi, buddy",1,1,FLAT,FULLCOLOUR,https://cdn.discordapp.com/attachments/10/2/a.png\nThree,"GEIGI, geigi",1,1,FLAT,FULLCOLOUR,https://cdn.discordapp.com/attachments/10/3/a.png\nFour,"geigi_, buddyy",1,1,FLAT,FULLCOLOUR,\n`);
assert.equal(artistKey('Geigi'), 'geigi');
assert.deepEqual(artistNames(variants), ['geigi', 'Buddy', 'geigi_', 'buddyy']);
assert.deepEqual(variants[0].artists, ['geigi', 'Buddy']);
assert.deepEqual(variants[2].artists, ['GEIGI']);
assert.deepEqual(parseCSV(`${header}\nOrder,"Ada, Bea, ADA",1,1,FLAT,FULLCOLOUR,\n`)[0].artists, ['Ada', 'Bea']);
const variantStats = summarize(variants, 'GEIGI');
assert.equal(variantStats.works.length, 3);
assert.equal(variantStats.solo, 1);
assert.equal(variantStats.largestTeam, 2);
assert.deepEqual(variantStats.partners, [['Buddy', 2]]);
assert.equal(summarize(variants, 'geigi_').works.length, 1);
const duplicateExternal = [{...variants[0], artists: ['geigi', 'GEIGI', 'Buddy', 'buddy']}];
assert.deepEqual(summarize(duplicateExternal, 'GEIGI').partners, [['Buddy', 1]]);
assert.equal(summarize(duplicateExternal, 'geigi').largestTeam, 2);
const communityRows = [
  {...rows[0], artists: ['Ada', 'Bea', 'Cal', 'ADA'], width: 2, height: 3},
  {...rows[1], artists: ['bea', 'ada', 'BEA'], width: 1, height: 1},
  {...rows[2], artists: ['CAL', 'ada'], width: 0, height: 3},
  {...rows[2], artists: ['bea', 'Bea'], width: 3, height: 3},
  {...rows[2], artists: ['Dee', 'Eve'], width: 1, height: 2}
];
const communityStats = summarize(communityRows, null);
assert.deepEqual(communityStats.works, communityRows);
assert.equal(communityStats.sized.length, 4);
assert.equal(communityStats.totalTiles, 18);
assert.equal(communityStats.median, 4);
assert.equal(communityStats.solo, 1);
assert.equal(communityStats.largestTeam, 3);
assert.deepEqual(communityStats.partners, [['Ada & Bea', 2], ['Ada & Cal', 2], ['Bea & Cal', 1], ['Dee & Eve', 1]]);
assert.deepEqual(summarize(communityRows, 'ADA').partners, [['Bea', 2], ['Cal', 2]]);
assert.deepEqual(summarize([], null).partners, []);
assert.equal(attachmentKey('https://cdn.discordapp.com/attachments/10/20/a.png?ex=old'), '10/20');
assert.equal(attachmentKey('https://media.discordapp.net/attachments/10/20/a.png'), '10/20');
for (const url of ['', 'http://cdn.discordapp.com/attachments/10/20/a', 'https://cdn.discordapp.com.evil.test/attachments/10/20/a', 'https://cdn.discordapp.com/attachments/x/20/a', 'https://cdn.discordapp.com/other/10/20']) {
  assert.equal(attachmentKey(url), null);
}
console.log('CSV parsing, collaboration ties, sizes and invalid data: OK');

const makeWork = (id, artist = 'Ada') => ({name: `Map ${id}`, artists: [artist], url: `https://cdn.discordapp.com/attachments/10/${id}/image.png?ex=old`});
const makePost = (id, date, attachments, reactions) => ({id, guild_id: '99', channel_id: '10', sent_at: date, observed_at: '2026-12-11T12:00:00Z', attachments, reactions});
const emoji = (name, count) => ({emoji_key: `unicode:${name}`, name, discord_id: null, count});
const snapshot = {year: 2026, exported_at: '2026-12-11T12:00:00Z', posts: [
  makePost('1', '2026-01-01T00:00:00Z', ['10/1', '10/2'], [emoji('🔥', 3), emoji('💛', 1)]),
  makePost('2', '2026-12-31T23:59:59Z', ['10/3'], [emoji('🔥', 2)]),
  makePost('3', '2026-06-01T00:00:00Z', ['10/4'], []),
  makePost('4', '2026-07-01T00:00:00Z', ['10/4'], [])
]};
const joined = joinArchive([makeWork('1'), makeWork('2'), makeWork('3'), makeWork('4'), makeWork('1', 'Bea')], snapshot, 'Ada');
assert.equal(joinArchive(variants, snapshot, 'geigi').matchedWorks, 3);
assert.equal(joinArchive(variants, snapshot, 'GEIGI_').totalWorks, 1);
assert.equal(joined.matchedWorks, 3);
assert.equal(joined.totalWorks, 4);
assert.equal(joined.ambiguousWorks, 1);
assert.equal(joined.posts.length, 2);
assert.equal(joined.monthly[0][1], 1);
assert.equal(joined.monthlyWorks[0][1], 2);
assert.equal(joined.monthly[11][1], 1);
assert.deepEqual(joined.days, [['2026-01-01', 1], ['2026-12-31', 1]]);
assert.equal(joined.totalReactions, 6);
assert.equal(joined.topPosts[0].id, '1');
assert.equal(joined.emojis[0].count, 5);
assert.equal(joined.rarest[0].name, '💛');
assert.throws(() => joinArchive([], {...snapshot, posts: [...snapshot.posts, snapshot.posts[0]]}, ''), /Invalid/);
assert.throws(() => joinArchive([], {...snapshot, posts: [makePost('6', '2027-01-01T00:00:00Z', [], [])]}, ''), /outside/);
assert.equal(joinArchive([makeWork('4')], snapshot, 'Ada').posts.length, 0);
const communityWorks = [
  {...makeWork('1'), artists: ['Ada', 'Bea', 'ADA']},
  {...makeWork('2'), artists: ['Bea', 'Cal']},
  makeWork('3', 'Cal'),
  makeWork('4', 'Dee'),
  makeWork('1', 'Bea'),
  makeWork('8', 'Eve')
];
const communityJoined = joinArchive(communityWorks, snapshot, null);
assert.equal(communityJoined.totalWorks, 6);
assert.equal(communityJoined.matchedWorks, 4);
assert.equal(communityJoined.ambiguousWorks, 1);
assert.equal(communityJoined.posts.length, 4);
assert.equal(communityJoined.posts[0].works.length, 3);
assert.deepEqual(communityJoined.posts[2].works, []);
assert.deepEqual(communityJoined.posts[3].works, []);
assert.equal(communityJoined.monthly[0][1], 1);
assert.equal(communityJoined.monthlyWorks[0][1], 3);
assert.equal(communityJoined.totalReactions, 6);
assert.equal(communityJoined.emojis[0].count, 5);
assert.equal(joinArchive(communityWorks, snapshot, 'Ada').matchedWorks, 1);
assert.throws(() => joinArchive([], {...snapshot, posts: [...snapshot.posts, snapshot.posts[0]]}, null), /Invalid/);
const unlinkedSnapshot = {...snapshot, posts: [...snapshot.posts,
  makePost('5', '2026-04-01T00:00:00Z', ['10/99'], [emoji('🔥', 7)])
]};
const withUnlinked = joinArchive(communityWorks, unlinkedSnapshot, null);
assert.equal(withUnlinked.posts.length, 5);
assert.deepEqual(withUnlinked.posts[4].works, []);
assert.equal(withUnlinked.matchedWorks, 4);
assert.equal(withUnlinked.ambiguousWorks, 1);
assert.equal(withUnlinked.monthly[3][1], 1);
assert.equal(withUnlinked.monthlyWorks[3][1], 0);
assert.equal(withUnlinked.totalReactions, 13);
assert.equal(withUnlinked.emojis[0].count, 12);
assert.equal(joinArchive(communityWorks, unlinkedSnapshot, 'Ada').totalReactions, 4);
const noReactions = { ...snapshot, posts: [makePost('5', '2026-04-01T00:00:00Z', ['10/5'], [])] };
assert.deepEqual(joinArchive([makeWork('5')], noReactions, 'Ada').topPosts, []);
const fs = require('node:fs');
const vm = require('node:vm');
const bundled = {window: {}};
vm.runInNewContext(fs.readFileSync(require.resolve('./default-data.js'), 'utf8'), bundled);
assert.ok(parseCSV(bundled.window.MAPART_DEFAULT_CSV).length > 0);
assert.equal(joinArchive([], bundled.window.MAPART_DEFAULT_SNAPSHOT, '').totalWorks, 0);
console.log('Discord matching, ties, UTC boundaries, unique posts and reactions: OK');
