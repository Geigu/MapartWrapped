(function (root) {
  'use strict';
  const data = typeof module !== 'undefined' && module.exports ? require('./mapartist-data.js') : root.MapartistData;
  const areaOf = work => Number.isSafeInteger(work.width) && work.width > 0 &&
    Number.isSafeInteger(work.height) && work.height > 0 && Number.isSafeInteger(work.width * work.height)
    ? BigInt(work.width) * BigInt(work.height) : null;
  const displayNumber = value => typeof value === 'bigint' && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value;

  function reactionCombos(posts) {
    const pairs = new Map(), seenPosts = new Set();
    for (const post of posts) {
      const id = post.id == null ? post : post.id;
      if (seenPosts.has(id)) continue;
      seenPosts.add(id);
      const emojis = new Map();
      for (const reaction of post.reactions) {
        if (reaction.count > 0 && !emojis.has(reaction.emoji_key)) emojis.set(reaction.emoji_key, reaction);
      }
      const keys = [...emojis.keys()].sort();
      for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
        const key = JSON.stringify([keys[i], keys[j]]);
        if (!pairs.has(key)) pairs.set(key, {emojis: [emojis.get(keys[i]), emojis.get(keys[j])], posts: 0});
        pairs.get(key).posts++;
      }
    }
    const results = [...pairs.values()];
    const max = results.reduce((value, pair) => Math.max(value, pair.posts), 0);
    return results.filter(pair => pair.posts === max);
  }

  function biggestDrops(posts) {
    let excluded = 0, max = 0n, drops = [];
    for (const post of posts) {
      let area = 0n, valid = true;
      for (const work of post.works) {
        const size = areaOf(work);
        if (size === null) { valid = false; break; }
        area += size;
      }
      if (!valid) { excluded++; continue; }
      if (area > max) { max = area; drops = []; }
      if (area === max) drops.push({post, area: displayNumber(area)});
    }
    return {drops, excluded};
  }

  function rankArtists(rows, snapshot, artist) {
    const artists = new Map(), index = new Map();
    if (snapshot) for (const post of snapshot.posts) {
      for (const attachment of post.attachments) {
        if (!index.has(attachment)) index.set(attachment, new Map());
        index.get(attachment).set(post.id, post);
      }
    }
    for (const row of rows) {
      const size = areaOf(row);
      const candidates = snapshot && index.get(data.attachmentKey(row.url));
      const post = candidates && candidates.size === 1 ? candidates.values().next().value : null;
      for (const key of new Set(row.artists.map(data.artistKey))) {
        if (!artists.has(key)) artists.set(key, {entries: 0, area: null, posts: new Map()});
        const record = artists.get(key);
        record.entries++;
        if (size !== null) record.area = (record.area === null ? 0n : record.area) + size;
        if (post) record.posts.set(post.id, post);
      }
    }
    const target = artists.get(data.artistKey(artist));
    const rank = values => {
      const value = values.get(data.artistKey(artist));
      if (value === undefined) return null;
      let greater = 0;
      for (const other of values.values()) if (other > value) greater++;
      return {rank: greater + 1, value: displayNumber(value), total: values.size};
    };
    const entries = new Map(), area = new Map(), posts = new Map(), reactions = new Map();
    for (const [key, record] of artists) {
      entries.set(key, record.entries);
      if (record.area !== null) area.set(key, record.area);
      if (snapshot && record.posts.size) {
        posts.set(key, record.posts.size);
        let total = 0n;
        for (const post of record.posts.values()) for (const reaction of post.reactions) total += BigInt(reaction.count);
        reactions.set(key, total);
      }
    }
    return {entries: target ? rank(entries) : null, area: rank(area), posts: rank(posts), reactions: rank(reactions)};
  }

  const api = {reactionCombos, biggestDrops, rankArtists};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MapartistInsights = api;
})(globalThis);
