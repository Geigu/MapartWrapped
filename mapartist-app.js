(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const data = window.MapartistData;
  const assets = window.MAPART_ASSETS || {};
  const artworks = assets.artworks || {}, emojis = assets.emojis || {};
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const number = value => new Intl.NumberFormat('en', {maximumFractionDigits: 1}).format(value);
  const pretty = value => String(value).toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  const local = path => typeof path === 'string' && /^assets\/(?!.*(?:^|\/)\.\.(?:\/|$))[a-zA-Z0-9_./-]+$/.test(path) ? path : '';
  const imagePath = work => local(artworks[data.attachmentKey(work.url)]);
  const stat = (label, value) => `<div class="stat-line"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`;
  const top = values => values.length ? values.filter(item => item[1] === values[0][1]).map(item => item[0]).join(', ') : 'Not available';
  const count = value => `<span class="count" data-count="${value}">0</span>`;
  const slide = (title, description, content, cls = '') => `<section class="story ${cls}" hidden><h2>${esc(title)}</h2>${description ? `<p class="description">${esc(description)}</p>` : ''}${content}</section>`;
  const chartColours = ['#dfbf73', '#a98d5c', '#716a56', '#b8afa0', '#8b7855', '#575650', '#d2c49c', '#887f6c'];
  function bars(values) {
    if (!values.length) return '<p class="empty">No data available.</p>';
    const max = values[0][1];
    return `<div class="chart-grid">${values.slice(0, 8).map(([label, n]) => `<div class="chart-row" data-value="${n}"><span>${esc(label)}</span><strong>${number(n)}</strong><i class="chart-track" aria-hidden="true"><i class="chart-fill" style="width:${max ? n / max * 100 : 0}%"></i></i></div>`).join('')}</div>${values.length > 8 ? `<p class="chart-note">Showing 8 of ${number(values.length)}.</p>` : ''}`;
  }
  function formatPictures(works) {
    const formats = new Map();
    for (const {width, height} of works) {
      if (!width || !height) continue;
      const label = `${width} × ${height}`;
      const item = formats.get(label) || {width, height, count: 0};
      item.count++;
      formats.set(label, item);
    }
    const values = [...formats.values()].sort((a, b) => b.count - a.count || `${a.width} × ${a.height}`.localeCompare(`${b.width} × ${b.height}`));
    if (!values.length) return '<p class="empty">No usable dimensions available.</p>';
    const pictures = values.slice(0, 3).map(({width, height, count: amount}) => {
      const max = Math.max(width, height), area = BigInt(width) * BigInt(height), grid = width <= 24 && height <= 24;
      return `<div class="format-picture"><div class="format-picture-frame" aria-hidden="true"><div class="format-picture-shape${grid ? ' is-grid' : ''}" style="width:${width / max * 100}%;height:${height / max * 100}%;${grid ? `--grid-x:${100 / width}%;--grid-y:${100 / height}%` : ''}"></div></div><div><strong>${number(width)} × ${number(height)}</strong><span>${number(amount)} ${amount === 1 ? 'MapArt' : 'MapArts'} · ${number(area)} ${area === 1n ? 'Map ID' : 'Map IDs'} per MapArt</span>${grid ? '' : '<span>Grid omitted for large formats</span>'}</div></div>`;
    }).join('');
    const others = values.slice(3, 8).map(({width, height, count: amount}) => `<div><strong>${number(width)} × ${number(height)}</strong><span>${number(amount)} ${amount === 1 ? 'MapArt' : 'MapArts'}</span></div>`).join('');
    return `<div class="format-pictures" tabindex="0" aria-label="Most common formats">${pictures}${others ? `<div class="format-others">${others}</div>` : ''}</div>${values.length > 8 ? `<p class="chart-note">Showing 8 of ${number(values.length)}.</p>` : ''}`;
  }
  function donut(values, center, caption) {
    const total = values.reduce((sum, item) => sum + item[1], 0);
    if (!total) return '<p class="empty">No data available.</p>';
    let position = 0;
    const stops = values.map(([, n], i) => {
      const start = position;
      position += n / total * 100;
      return `${chartColours[i % chartColours.length]} ${start}% ${position}%`;
    }).join(', ');
    return `<div class="chart-donut" role="img" aria-label="${esc(`${center} ${caption}`)}" style="background:conic-gradient(${stops})"><div class="chart-center"><strong>${esc(center)}</strong><span>${esc(caption)}</span></div></div><div class="chart-legend">${values.map(([label, n], i) => `<div class="chart-row"><i class="chart-swatch" style="--swatch:${chartColours[i % chartColours.length]}" aria-hidden="true"></i><span>${esc(label)}</span><strong>${number(n)}</strong></div>`).join('')}</div>`;
  }
  let rows = [], artists = [], snapshot = null, current = null, joined = null, index = 0, gallery = [], galleryShown = 0, galleryState = null, network = null, city = null, game = null, countGeneration = 0;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  if (local(assets.background)) document.body.style.setProperty('--art-background', `url("${local(assets.background)}")`);

  function showArtistOptions(visible) {
    $('artist').hidden = !visible;
    $('artist-search').setAttribute('aria-expanded', String(visible));
  }
  function populate(query = '') {
    const matches = artists.filter(name => name.toLowerCase().includes(query.trim().toLowerCase()));
    $('artist').replaceChildren(...matches.map(name => new Option(name, name)));
    if (!matches.length) $('artist').append(new Option('No matching artists', ''));
    $('artist').size = Math.min(6, Math.max(2, matches.length));
    $('artist').selectedIndex = matches.findIndex(name => data.artistKey(name) === data.artistKey(query));
    showArtistOptions(document.activeElement === $('artist-search') && ($('artist').selectedIndex < 0 || matches.length > 1));
    updateArtistSelection();
  }
  function updateArtistSelection() {
    const community = $('scope-community').checked, name = $('artist').value;
    $('artist-fields').hidden = community;
    $('show').disabled = !community && !name;
    $('show').textContent = community ? 'See Community Wrapped' : name ? `See ${name}’s Wrapped` : 'See Wrapped';
    $('start').querySelector('h1').textContent = community ? 'The community’s year in map art.' : name ? `${name}’s year in map art.` : 'A year in map art.';
  }
  function picture(work, className = '') {
    const path = imagePath(work);
    return path ? `<img class="${className}" src="${esc(path)}" alt="${esc(work.name)}" loading="lazy">` : `<p class="image-error">Image not available: ${esc(work.name)}.</p>`;
  }
  function emojiIcon(emoji) {
    const name = emoji.discord_id ? `:${emoji.name || 'unknown'}:` : (emoji.name || 'unknown');
    const flag = !emoji.discord_id && /^[\u{1f1e6}-\u{1f1ff}]{2}$/u.test(name);
    const path = emoji.discord_id ? local(emojis[emoji.discord_id]) : flag ? `assets/emoji/unicode/${[...name].map(char => char.codePointAt(0).toString(16)).join('-')}.svg` : '';
    return path ? `<img class="emoji-icon" src="${esc(path)}" alt="${esc(name)}" title="${esc(name)}"><span class="emoji-fallback" hidden>${esc(name)}</span>` : `<span>${esc(name)}</span>`;
  }
  function emojisList(items) {
    return items.length ? items.map(emoji => `<span class="emoji-entry">${emojiIcon(emoji)} (${number(emoji.count)})</span>`).join(' ') : 'No reactions recorded';
  }
  function comboSlide(community) {
    const pairs = joined ? window.MapartistInsights.reactionCombos(joined.posts) : [];
    const symbol = emoji => `<div class="combo-symbol">${emojiIcon(emoji)}${emoji.discord_id ? `<span class="combo-name">${esc(`:${emoji.name || 'unknown'}:`)}</span>` : ''}</div>`;
    const content = !joined ? '<p class="empty">Discord post data is unavailable.</p>' : pairs.length ? `<div class="combo-summary"><p class="insight-number">${count(pairs[0].posts)}</p><p class="hero-caption">${pairs[0].posts === 1 ? 'post' : 'posts'} with both reactions</p></div>${pairs.length > 1 ? `<p class="chart-note">${number(pairs.length)} pairs tied for first</p>` : ''}<div class="combo-list" role="list" tabindex="0" aria-label="Most frequent reaction pairs">${pairs.map(pair => `<div class="combo-pair" role="listitem">${symbol(pair.emojis[0])}<span class="combo-plus" aria-hidden="true">+</span>${symbol(pair.emojis[1])}</div>`).join('')}</div>` : '<p class="empty">No pair of reactions was recorded on the same linked post.</p>';
    return slide(community ? 'The community’s signature combo' : 'Your signature combo', 'Reactions most often found together on a linked post. Ties are shown together.', content);
  }
  function dropSlide(community) {
    const result = window.MapartistInsights.biggestDrops(joined ? (community ? joined.posts.filter(post => post.works.length) : joined.posts) : []);
    const content = result.drops.length ? result.drops.map(({post, area}) => {
      const link = /^\d+$/.test(post.guild_id) && /^\d+$/.test(post.channel_id) && /^\d+$/.test(post.id) ? `<a href="https://discord.com/channels/${post.guild_id}/${post.channel_id}/${post.id}" target="_blank" rel="noopener noreferrer">View post on Discord</a>` : '';
      return `<section class="drop-result"><div class="drop-summary"><p class="insight-number">${number(area)}</p><p class="hero-caption">total ${area === 1 || area === 1n ? 'Map ID' : 'Map IDs'} in this post</p><p>${esc(new Date(post.sent_at).toISOString().slice(0, 10))}</p>${link}</div><div class="drop-artworks" role="list" tabindex="0" aria-label="Artwork sizes adding up to the post total">${post.works.map((work, i) => {
        const size = BigInt(work.width) * BigInt(work.height);
        return `<div class="drop-addend" role="listitem">${i ? '<span class="drop-plus" aria-hidden="true">+</span>' : ''}<figure>${picture(work)}<figcaption><strong>${esc(work.name)}</strong><span>${number(work.width)} × ${number(work.height)} = ${number(size)} ${size === 1n ? 'Map ID' : 'Map IDs'}</span></figcaption></figure></div>`;
      }).join('')}</div></section>`;
    }).join('') : `<p class="empty">${!joined ? 'Discord post data is unavailable.' : joined.posts.length ? 'No linked post has complete size data.' : community ? 'No posts could be linked to the archive.' : 'No posts could be linked to this artist.'}</p>`;
    return slide('The big drop', community ? 'The largest linked post by combined map area. Ties are shown together.' : 'Your largest post by combined map area. Ties are shown together.', `${content}${result.excluded ? `<p class="hint">${number(result.excluded)} linked ${result.excluded === 1 ? 'post was' : 'posts were'} excluded because size data is incomplete.</p>` : ''}`);
  }
  function rankingSlide(name) {
    const ranks = window.MapartistInsights.rankArtists(rows, joined ? snapshot : null, name);
    const metrics = [['Archive entries', ranks.entries, 'entry', 'entries'], ['Total Map IDs', ranks.area, 'Map ID', 'Map IDs'], ['Longest posting streak', ranks.streak, 'day', 'days'], ['Reactions received', ranks.reactions, 'reaction', 'reactions']];
    return slide('Your archive ranks', 'Compared with other artists in the archive. Ties share a rank.', `<div class="rank-grid">${metrics.map(([label, value, singular, plural]) => `<div class="rank-item"><span>${esc(label)}</span><strong>${value ? `#${number(value.rank)}` : '—'}</strong><p>${value ? `${number(value.value)} ${esc(value.value === 1 || value.value === 1n ? singular : plural)}` : 'Not available'}</p></div>`).join('')}</div>`);
  }
  function hiddenGemSlide() {
    const posts = window.MapartistInsights.leastReactedPosts(joined?.posts || []);
    const content = posts.length ? `<button id="reveal-gem" class="reveal-action" type="button">Reveal your hidden gem</button><div id="hidden-gem" tabindex="-1" hidden><div aria-live="polite" aria-atomic="true">${posts.map((post, i) => {
      const link = /^\d+$/.test(post.guild_id) && /^\d+$/.test(post.channel_id) && /^\d+$/.test(post.id) ? `<a href="https://discord.com/channels/${post.guild_id}/${post.channel_id}/${post.id}" target="_blank" rel="noopener noreferrer">View post on Discord</a>` : '<p class="hint">Discord link unavailable.</p>';
      return `<section class="gem-post" data-gem-post${i ? ' hidden' : ''}><div class="gem-facts"><p class="insight-number">${number(post.totalReactions)}</p><p class="hero-caption">${post.totalReactions === 1 ? 'reaction' : 'reactions'}</p><p>${esc(new Date(post.sent_at).toISOString().slice(0, 10))}</p>${link}</div><div class="gem-artworks">${post.works.map(work => `<figure>${picture(work)}<figcaption>${esc(work.name)}</figcaption></figure>`).join('')}</div></section>`;
    }).join('')}${posts.length > 1 ? `<p id="gem-position">1 / ${number(posts.length)}</p>` : ''}</div>${posts.length > 1 ? '<div class="gem-controls" role="group" aria-label="Navigate tied posts"><button type="button" class="secondary" data-gem-step="-1">Previous post</button><button type="button" class="secondary" data-gem-step="1">Next post</button></div>' : ''}</div>` : `<p class="empty">${joined ? 'No posts could be linked to this artist.' : 'Discord post data is unavailable.'}</p>`;
    const metrics = stat('Average size', current.average === null ? 'Not available' : `${number(current.average)} maps`)
      + stat('Median size', current.median === null ? 'Not available' : `${number(current.median)} maps`)
      + stat('Most common format', top(current.formats));
    return slide('Your hidden gem', posts.length > 1 ? 'Your linked posts with the fewest reactions.' : 'Your linked post with the fewest reactions.', `<div class="gem-overview"><div class="gem-feature">${content}</div><div class="gem-stats">${metrics}</div></div>`);
  }
  function communityLeaderboard(title, description, values, unit) {
    if (!values.length) return slide(title, description, '<p class="empty">No data available.</p>');
    const winningValue = values[0][1], winners = values.filter(([, value]) => value === winningValue);
    const runners = values.slice(winners.length, winners.length + 5);
    const standings = runners.length ? `<div class="community-standings">${runners.map(([name, value]) => `<div class="community-standing"><span>#${values.findIndex(([, other]) => other === value) + 1}</span><strong>${esc(name)}</strong><b>${number(value)}</b></div>`).join('')}</div>` : '';
    const label = winningValue === 1 || winningValue === 1n ? unit : `${unit}s`;
    return slide(title, description, `<div class="community-winner"><span class="community-winner-rank">#1</span><strong class="community-winner-name">${winners.map(([name]) => esc(name)).join(' · ')}</strong><p class="community-winner-value">${count(winningValue)} <span>${esc(label)}</span></p></div>${standings}`, unit === 'day' ? 'story-streak' : '');
  }
  function communityRankingSlides(leaders) {
    return communityLeaderboard('Most maparts', 'Archive entries credited to each artist.', leaders.entries, 'mapart')
      + communityLeaderboard('Most reactions received', 'Reactions on linked posts. Collaborations count for each credited artist.', leaders.reactions, 'reaction');
  }
  function postMoment(post, label) {
    const work = post.works.find(item => imagePath(item)) || post.works[0];
    const link = /^\d+$/.test(post.guild_id) && /^\d+$/.test(post.channel_id) && /^\d+$/.test(post.id)
      ? `<a href="https://discord.com/channels/${post.guild_id}/${post.channel_id}/${post.id}" target="_blank" rel="noopener noreferrer">View post on Discord</a>` : '';
    return `<div class="moment"><div>${work ? picture(work, 'moment-image') : '<p class="image-error">Image not available.</p>'}</div><div><h3>${label}</h3><p>${esc(new Date(post.sent_at).toISOString().slice(0, 10))}</p><p>${post.works.length ? esc(post.works.map(item => item.name).join(', ')) : 'Archive post'}</p>${link}</div></div>`;
  }
  function discordSlides(community) {
    const postsTitle = community ? 'Community posts' : 'Your posts';
    if (!joined) return slide(postsTitle, 'Discord post data is unavailable.', '<p class="empty">The snapshot could not be loaded. Post and reaction statistics are unavailable.</p>');
    const maxMonth = Math.max(0, ...joined.monthly.map(item => item[1]));
    const peakMonths = joined.monthly.filter(([, value]) => maxMonth > 0 && value === maxMonth).map(([name]) => esc(name));
    const monthlyChart = `<div class="monthly-chart"><h3 class="monthly-chart-title">Posts by month · ${esc(snapshot.year)}</h3>${maxMonth ? `<p class="monthly-peak">${peakMonths.join(', ')}: ${number(maxMonth)} ${maxMonth === 1 ? 'post' : 'posts'}${peakMonths.length > 1 ? ' each' : ''}</p>` : '<p class="monthly-peak">No posts recorded this year.</p>'}<div class="monthly-bars">${joined.monthly.map(([name, value]) => `<div class="monthly-item"${maxMonth > 0 && value === maxMonth ? ' data-peak="true"' : ''}><span class="monthly-value">${number(value)}</span><div class="monthly-track" aria-hidden="true"><div class="monthly-fill" style="height:${maxMonth ? value / maxMonth * 100 : 0}%"></div></div><span class="monthly-label">${esc(name)}</span></div>`).join('')}</div></div>`;
    let result = slide(postsTitle, community ? 'Posts in the MapArt Archive channel.' : 'Posts linked to your archive entries.', `<p class="hero-number">${count(joined.posts.length)}</p><p class="hero-caption">archive posts</p>${joined.posts.length ? '' : `<p class="empty">${community ? 'No posts were recorded in the archive.' : 'No posts could be linked to this artist.'}</p>`}${monthlyChart}${joined.matchedWorks < joined.totalWorks ? `<p class="hint">${number(joined.totalWorks - joined.matchedWorks)} archive entries could not be linked to a post.</p>` : ''}`);
    if (!joined.posts.length) return result + slide('Reactions received', 'From linked archive posts.', '<p class="empty">No linked posts are available for reaction statistics.</p>');
    const posts = [...joined.posts].sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at) || a.id.localeCompare(b.id));
    const first = posts[0], last = posts[posts.length - 1];
    result += slide('First and last', community ? '' : 'Your first and last linked posts.', postMoment(first, community ? 'First archive post' : 'First map posted') + postMoment(last, community ? 'Last archive post' : 'Last map posted'), 'story-moments');
    const cutoff = joined.emojis[Math.min(3, joined.emojis.length) - 1]?.count;
    const most = joined.emojis.filter(item => item.count > 0 && item.count >= cutoff);
    const emojiRanking = most.length ? `<div class="emoji-ranking" role="list" tabindex="0" aria-label="Most-used emojis, including ties for third">${most.map(emoji => `<div class="emoji-rank" role="listitem"><span class="emoji-rank-icon">${emojiIcon(emoji)}</span><span class="emoji-rank-track" aria-hidden="true"><span style="width:${emoji.count / most[0].count * 100}%"></span></span><strong>${number(emoji.count)}</strong></div>`).join('')}</div>` : '<p class="empty">No reactions recorded.</p>';
    const highest = joined.topPosts.length ? joined.topPosts[0].totalReactions : 0;
    const topPosts = joined.topPosts.filter(post => post.totalReactions === highest);
    result += slide('Reactions received', 'Reaction counts as recorded during archive scans. Ties are shown together.', `<p class="hero-number">${count(joined.totalReactions)}</p><p class="hero-caption">reactions received</p><div class="reaction-layout"><div class="reaction-highlights" tabindex="0" aria-label="Most-reacted posts">${topPosts.length ? topPosts.map(post => postMoment(post, `Most-reacted post · ${number(post.totalReactions)} ${post.totalReactions === 1 ? 'reaction' : 'reactions'}`)).join('') : '<p class="empty">No reactions recorded.</p>'}</div><div class="reaction-emojis"><h3>Most-used emojis</h3>${emojiRanking}<div class="stat-line reaction-rarest"><span>Rarest emojis</span><strong>${emojisList(joined.rarest)}</strong></div></div></div>`, 'story-reactions');
    return result;
  }
  function podium(partners, community) {
    if (!partners.length) return `<p class="empty">${community ? 'No collaborations are listed in the archive.' : 'No collaborators are listed for your entries. This was a solo run.'}</p>`;
    const groups = [];
    for (const [name, n] of partners) {
      let group = groups[groups.length - 1];
      if (!group || group.count !== n) { group = {rank: groups.reduce((sum, item) => sum + item.names.length, 0) + 1, count: n, names: []}; groups.push(group); }
      group.names.push(name);
    }
    return `<div class="podium">${groups.filter(group => group.rank <= 3).map(group => `<div class="podium-place" data-rank="${group.rank}"><span class="podium-rank">#${group.rank}</span><div>${group.rank === 1 ? `<button id="reveal" class="reveal-action" type="button">Reveal #1</button><div id="winner" hidden>${esc(group.names.join(', '))}</div>` : `<strong>${esc(group.names.join(', '))}</strong>`}<p>${number(group.count)} shared ${group.count === 1 ? 'entry' : 'entries'}</p></div></div>`).join('')}</div>`;
  }
  function renderGallery() {
    const target = $('gallery');
    const next = gallery.slice(galleryShown, galleryShown + 9);
    target.insertAdjacentHTML('beforeend', next.map(work => `<figure>${picture(work)}</figure>`).join(''));
    galleryShown += next.length;
    if ($('more')) $('more').hidden = galleryShown >= gallery.length;
  }
  function celebrate(id) {
    if (motion.matches) return;
    const confetti = $(id), colours = ['#dfbf73', '#f4e8c7', '#f2a365', '#a5c887', '#fff'];
    confetti.replaceChildren();
    for (let i = 0; i < 56; i++) {
      const piece = document.createElement('i');
      piece.style.setProperty('--x', `${Math.random() * 100}%`);
      piece.style.setProperty('--w', `${6 + Math.random() * 6}px`);
      piece.style.setProperty('--h', `${9 + Math.random() * 9}px`);
      piece.style.setProperty('--drift', `${Math.random() * 160 - 80}px`);
      piece.style.setProperty('--spin', `${Math.random() * 1200 - 600}deg`);
      piece.style.setProperty('--duration', `${2.6 + Math.random() * 1.3}s`);
      piece.style.setProperty('--delay', `${Math.random() * .6}s`);
      piece.style.setProperty('--colour', colours[i % colours.length]);
      confetti.appendChild(piece);
    }
    setTimeout(() => confetti.replaceChildren(), 4500);
  }
  function sendAppeal(event) {
    event.preventDefault();
    const state = galleryState, message = $('message').value.trim();
    if (state.sending) return;
    if (!message || [...message].length > 100) {
      $('send-error').textContent = 'Enter a message of up to 100 characters.';
      return;
    }
    state.sending = true;
    $('send').disabled = true;
    $('send-error').textContent = '';
    $('gallery-veil').hidden = false;
    setTimeout(() => {
      if (state !== galleryState) return;
      state.unlocked = true;
      $('message').value = '';
      $('gallery-appeal').closest('.story').querySelector('.description').textContent = 'Explore the artworks in this archive.';
      $('gallery-appeal').hidden = true;
      $('gallery-veil').hidden = true;
      $('gallery-unlocked').hidden = false;
      renderGallery();
      celebrate('gallery-confetti');
    }, motion.matches ? 300 : 2200);
  }
  function repositoryURL() {
    return 'https://github.com/Geigu/MapartWrapped';
  }
  function showSlide(next) {
    const slides = [...$('report').querySelectorAll('.story')];
    const generation = ++countGeneration;
    if (next !== index && slides[index]?.querySelector('#city-comparison')) city?.finish();
    if (next !== index && slides[index]?.querySelector('#maplillion')) game?.hide?.();
    index = Math.max(0, Math.min(next, slides.length - 1));
    slides.forEach((item, i) => { item.hidden = i !== index; });
    $('previous').disabled = index === 0;
    $('next').disabled = index === slides.length - 1;
    $('position').textContent = `${index + 1} / ${slides.length}`;
    $('progress').querySelectorAll('button').forEach((button, i) => { button.classList.toggle('active', i <= index); button.setAttribute('aria-current', i === index ? 'step' : 'false'); });
    slides[index].querySelectorAll('[data-count]').forEach(element => {
      const end = Number(element.dataset.count);
      if (motion.matches || !end) { element.textContent = number(end); return; }
      element.textContent = '0';
      const start = performance.now();
      const tick = now => {
        if (generation !== countGeneration || slides[index] !== element.closest('.story')) return;
        const progress = Math.min(1, (now - start) / (element.closest('.blocks-number') ? 3000 : 650));
        element.textContent = number(Math.round(end * (1 - Math.pow(1 - progress, 3))));
        if (progress < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    if (slides[index].querySelector('#city-comparison')) city?.show();
    if (slides[index].classList.contains('story-finale')) celebrate('finale-confetti');
    window.scrollTo(0, 0);
  }
  function build(name) {
    const community = name === null, displayName = community ? 'Community' : name;
    if (network) { network.destroy(); network = null; }
    if (city) { city.destroy(); city = null; }
    if (game) { game.destroy(); game = null; }
    current = data.summarize(rows, name);
    try { joined = snapshot ? data.joinArchive(rows, snapshot, name) : null; } catch { joined = null; }
    const leaders = community ? window.MapartistInsights.communityLeaders(rows, joined ? snapshot : null) : null;
    const n = current.works.length, unknown = current.works.filter(work => !work.artists.length).length, collaborative = n - current.solo - unknown;
    const technique = new Map();
    current.works.forEach(work => {
      const type = String(work.type).toUpperCase(), palette = String(work.palette).toUpperCase();
      const label = type === 'FLAT' && palette === 'CARPETONLY' ? 'Flat Carpet' : pretty(work.type);
      technique.set(label, (technique.get(label) || 0) + 1);
    });
    const techniques = [...technique].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    gallery = current.works;
    galleryShown = 0;
    galleryState = {unlocked: false, sending: false};
    const total = current.sized.length ? count(current.totalTiles) : 'Unavailable';
    const blocks = current.sized.length && Number.isSafeInteger(current.totalTiles * 128 * 128) ? current.totalTiles * 128 * 128 : null;
    let html = slide(community ? 'The community’s year in maps' : `${name}’s year in maps`, community ? 'A year in the MapArt Archive.' : 'Your year in the MapArt Archive.', `<div class="year-overview"><div class="year-lead"><p class="hero-number">${count(n)}</p><p class="hero-caption">archive entries</p></div><div class="year-secondary"><span>Total Map IDs</span><strong>${total}</strong><p>Sum of map sizes (width × height), not a count of unique IDs.${current.sized.length < n ? ` ${number(n - current.sized.length)} entries without usable sizes are excluded.` : ''}</p></div></div>`);
    html += slide('Total blocks placed', community ? 'An estimate based on the community’s map dimensions.' : 'An estimate based on your map dimensions.', `<p class="insight-number blocks-number">${blocks === null ? 'Unavailable' : count(blocks)}</p><p class="hero-caption">estimated blocks</p><p class="blocks-note">1 map = 128 × 128 = 16,384 blocks.${current.sized.length < n ? ` ${number(n - current.sized.length)} entries without usable sizes are excluded.` : ''}</p>`);
    html += slide(community ? 'The community, city-sized' : 'Your maps, city-sized', 'Compare the estimated map area with a capital city.', '<div id="city-comparison"></div>');
    html += community ? communityLeaderboard('Longest posting streak', 'Consecutive days with linked archive posts. Ties share a rank.', leaders.streaks, 'day') : hiddenGemSlide();
    html += slide(community ? 'Community formats' : 'Your formats', 'Sizes and orientations by archive entry.', `<div class="chart-layout"><div class="chart-formats"><h3>Formats</h3>${formatPictures(current.sized)}</div><div class="chart-shapes"><h3>Orientation</h3>${donut(current.shapes, number(current.sized.length), 'maps')}</div></div>`);
    html += slide(community ? 'Best MapArt duos' : 'Best MapArt buddy', community ? 'The pairs with the most shared entries. Equal counts share a rank.' : 'Your most frequent collaborators. Equal counts share a rank.', podium(current.partners, community));
    html += slide('Solo or together?', 'Each entry is counted once, regardless of team size.', `<div class="collab-layout"><div class="collab-breakdown"><div class="collab-bar" aria-hidden="true"><span class="collab-solo" style="width:${n ? current.solo / n * 100 : 0}%"></span><span class="collab-together" style="width:${n ? collaborative / n * 100 : 0}%"></span>${unknown ? `<span class="collab-unknown" style="width:${unknown / n * 100}%"></span>` : ''}</div><div class="collab-labels"><span><i class="collab-key collab-solo"></i><strong>${number(current.solo)}</strong> solo ${current.solo === 1 ? 'entry' : 'entries'}</span><span><i class="collab-key collab-together"></i><strong>${number(collaborative)}</strong> collaborative ${collaborative === 1 ? 'entry' : 'entries'}</span>${unknown ? `<span><i class="collab-key collab-unknown"></i><strong>${number(unknown)}</strong> unknown ${unknown === 1 ? 'entry' : 'entries'} (no artist listed)</span>` : ''}<span><strong>${number(n)}</strong> total ${n === 1 ? 'entry' : 'entries'}</span></div></div><div class="collab-metrics">${stat(community ? 'Collaboration pairs' : 'Different collaborators', number(current.partners.length))}${stat('Largest team', current.largestTeam ? `${number(current.largestTeam)} ${current.largestTeam === 1 ? 'artist' : 'artists'}` : 'Not available')}</div></div>`);
    const paletteLabels = {CARPETONLY: 'Carpet', FULLCOLOUR: 'Full colour', GREYSCALE: 'Greyscale', TWOCOLOUR: 'Two colour'};
    html += slide(community ? 'Community technique and palette' : 'Your technique and palette', 'Flat Carpet combines flat maps with the carpet palette.', `<div class="chart-controls" role="group" aria-label="Select a breakdown"><button type="button" data-breakdown="technique" aria-pressed="true">Technique</button><button type="button" data-breakdown="palette" aria-pressed="false">Palette</button></div><div class="breakdown-panel" data-panel="technique"><h3>Technique</h3>${bars(techniques)}</div><div class="breakdown-panel" data-panel="palette" hidden><h3>Palette</h3>${bars(current.palettes.map(([label, value]) => [paletteLabels[label.toUpperCase()] || pretty(label), value]))}</div>`);
    html += discordSlides(community);
    html += comboSlide(community);
    html += dropSlide(community);
    html += community ? communityRankingSlides(leaders) : rankingSlide(name);
    html += slide('Mapillion', 'Name a map. Less-reacted posts take you deeper.', '<div id="maplillion"></div>');
    html += slide(community ? 'Community gallery' : `${name}’s gallery`, 'This gallery has been censored. Write a pretend message to unlock it.', `<div id="gallery-appeal"><div class="censored-gallery" tabindex="0" aria-label="Censored gallery: ${n} artworks">${current.works.map(() => '<div class="censored-frame" aria-hidden="true"><img class="censored-icon" src="mapartist-logo.png" alt=""></div>').join('')}</div><div class="gallery-compose" role="region" aria-labelledby="compose-title"><div class="gallery-compose-head" id="compose-title">New E-mail to Hausemaster</div><form id="appeal-form"><div class="gallery-compose-row">To <strong>Hausemaster</strong></div><div class="gallery-compose-row">Subject <strong>Please uncensor my gallery</strong></div><label for="message" class="visually-hidden">Your message</label><textarea id="message" rows="3" maxlength="200" placeholder="Write your message..." required></textarea><p class="gallery-compose-help">This message is just for fun. Nothing is sent or saved.</p><p id="send-error" class="gallery-compose-error" role="alert"></p><div class="gallery-compose-footer"><button id="send" class="gallery-compose-send" type="submit">Send</button><span id="message-count" class="gallery-compose-count" aria-live="polite">0 / 100</span></div></form></div></div><div id="gallery-unlocked" hidden><div id="gallery" class="gallery" aria-label="${community ? 'Community' : esc(name)}’s MapArt"></div><button id="more" class="secondary" type="button">Show more</button></div><div id="gallery-veil" class="gallery-veil" role="status" aria-live="polite" hidden><p>ONE ETERNITY LATER...</p></div><div id="gallery-confetti" class="gallery-confetti" aria-hidden="true"></div>`);
    html += slide(community ? 'The community’s MapArt network' : 'Your MapArt network', community ? 'Explore the community’s maps.' : 'Explore your maps and collaborators.', '<div id="art-network" class="art-network"></div>');
    html += slide(community ? 'Share the community’s year' : `Share ${name}’s year`, community ? 'Share the community Wrapped.' : 'Share this artist profile.', '<div id="share-panel"></div>', 'story-share-page');
    const repository = repositoryURL();
    const githubLogo = '<svg viewBox="0 0 24 24" role="img" aria-label="GitHub"><path d="M12 .297C5.37.297 0 5.67 0 12.297c0 5.3 3.438 9.8 8.207 11.387.6.113.793-.262.793-.577v-2.234c-3.338.724-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.09-.745.083-.73.083-.73 1.205.084 1.839 1.236 1.839 1.236 1.07 1.835 2.807 1.305 3.492.998.108-.775.418-1.305.762-1.605-2.665-.304-5.467-1.333-5.467-5.932 0-1.31.468-2.38 1.236-3.22-.124-.304-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23a11.5 11.5 0 0 1 6.006 0c2.291-1.552 3.297-1.23 3.297-1.23.653 1.652.242 2.872.119 3.176.77.84 1.235 1.91 1.235 3.22 0 4.61-2.807 5.625-5.479 5.922.43.37.823 1.096.823 2.209v3.294c0 .318.192.694.801.576A12.005 12.005 0 0 0 24 12.297C24 5.67 18.627.297 12 .297Z"/></svg>';
    html += slide('Thanks for making so many amazing maparts this year!', '', `<div class="finale-content">${githubLogo}${repository ? `<a class="finale-link" href="${esc(repository)}" target="_blank" rel="noopener noreferrer">Go to repository</a>` : '<button type="button" disabled>Go to repository</button>'}<p>This project is open source. If you enjoyed this project, make sure to star this repository :).</p></div><div id="finale-confetti" class="gallery-confetti" aria-hidden="true"></div>`, 'story-finale');
    $('report').innerHTML = html;
    $('report').querySelector('.story-finale').dataset.storyEnding = '';
    $('artist-title').textContent = displayName;
    network = window.MapartistNetwork.mount({root: $('art-network'), artist: name, works: current.works, getImage: imagePath});
    city = window.MapartistCity.mount({root: $('city-comparison'), blocks});
    game = window.Maplillion.mount({root: $('maplillion'), artist: name, posts: joined?.posts || [], rows, snapshot: joined ? snapshot : null});
    const slides = [...$('report').querySelectorAll('.story')];
    window.MapartistShare.mount({artist: name, slides});
    $('progress').innerHTML = slides.map((item, i) => `<button type="button" aria-label="Go to story ${i + 1}: ${esc(item.querySelector('h2').textContent)}" data-slide="${i}"></button>`).join('');
    $('change').textContent = community ? 'Change view' : 'Change artist';
    $('start').hidden = true; $('wrapped').hidden = false; $('change').hidden = false; $('story-share').hidden = false;
    const requested = new URLSearchParams(location.search).get('story');
    const requestedStory = requested === 'maplillion' ? 'mapillion' : requested;
    const storyIndex = requestedStory && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(requestedStory)
      ? slides.findIndex(item => window.MapartistShare.slug(item.querySelector('h2').textContent) === requestedStory) : -1;
    showSlide(storyIndex < 0 ? 0 : storyIndex);
  }
  let queueTimer = null;
  function finishQueue() {
    if ($('queue-chat').hidden) return;
    clearInterval(queueTimer);
    $('queue-position').hidden = true;
    $('queue-chat').hidden = true;
    $('queue-attack').hidden = true;
    $('queue-agreed').classList.remove('queue-attention');
    $('queue-loading-title').textContent = 'Loading Mapart Wrapped of 2026';
    $('queue-loading').hidden = false;
    $('queue').setAttribute('aria-labelledby', 'queue-loading-title');
    $('queue').removeAttribute('aria-describedby');
    $('queue-loading-title').focus({preventScroll: true});
    const start = performance.now(), duration = motion.matches ? 500 : 2200;
    const update = () => {
      const elapsed = performance.now() - start;
      const progress = motion.matches ? 100 : Math.min(100, Math.floor(elapsed / duration * 100));
      $('queue-progress').setAttribute('aria-valuenow', progress);
      $('queue-progress-fill').style.width = `${progress}%`;
      if (elapsed >= duration) {
        clearInterval(loadingTimer);
        $('queue').hidden = true;
        document.body.classList.remove('queue-active');
        document.querySelector('main').inert = false;
        $('start').hidden = false;
        $('start').focus({preventScroll: true});
      }
    };
    const loadingTimer = setInterval(update, 50);
    update();
  }
  function enterQueue() {
    $('queue-position').hidden = false;
    $('queue-chat').hidden = false;
    $('queue-no').hidden = false;
    $('queue-agreed').classList.remove('queue-attention');
    $('queue-attack').hidden = true;
    $('queue-loading').hidden = true;
    $('queue').setAttribute('aria-labelledby', 'queue-position');
    $('queue').setAttribute('aria-describedby', 'queue-prompt');
    $('queue-prompt').textContent = 'Before you get to see Mapartist Wrapped, please donate to the Hausemaster Charity.';
    let position = 13000 + Math.floor(Math.random() * 8001);
    const update = () => {
      const text = `Position in queue: ${position}`;
      $('queue-position').textContent = text;
      $('queue-chat-position').textContent = text;
    };
    update();
    document.querySelector('main').inert = true;
    document.body.classList.add('queue-active');
    $('queue').hidden = false;
    $('queue').focus({preventScroll: true});
    queueTimer = setInterval(() => {
      position--;
      update();
      if (position === 0) finishQueue();
    }, 5000);
  }
  $('scope-artist').addEventListener('change', updateArtistSelection);
  $('scope-community').addEventListener('change', updateArtistSelection);
  $('artist-search').addEventListener('input', event => populate(event.target.value));
  $('artist-search').addEventListener('focus', () => { if (!$('artist').value) showArtistOptions(true); });
  $('artist-search').addEventListener('keydown', event => {
    if (event.key === 'Escape') showArtistOptions(false);
    if (event.key === 'ArrowDown' && !$('artist').hidden && $('artist').options[0]?.value) {
      event.preventDefault();
      if ($('artist').selectedIndex < 0) {
        $('artist').selectedIndex = 0;
        selectArtist(false);
      }
      $('artist').focus();
    }
  });
  let artistKeyboard = false;
  const selectArtist = close => {
    if (!$('artist').value) return;
    $('artist-search').value = $('artist').value;
    updateArtistSelection();
    if (close) { showArtistOptions(false); $('show').focus({preventScroll: true}); }
  };
  $('artist').addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); selectArtist(true); }
    else if (event.key === 'Escape') { $('artist-search').focus({preventScroll: true}); showArtistOptions(false); }
    else if (['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) artistKeyboard = true;
  });
  $('artist').addEventListener('keyup', () => { artistKeyboard = false; });
  $('artist').addEventListener('change', () => selectArtist(!artistKeyboard));
  $('artist').addEventListener('click', () => selectArtist(true));
  $('show').addEventListener('click', () => { if ($('scope-community').checked) build(null); else if ($('artist').value) build($('artist').value); });
  $('queue-agreed').addEventListener('click', finishQueue);
  $('queue-no').addEventListener('click', event => {
    $('queue-no').hidden = true;
    (event.detail === 0 ? $('queue-agreed') : $('queue')).focus({preventScroll: true});
    if (motion.matches) $('queue-agreed').classList.add('queue-attention');
    else $('queue-attack').hidden = false;
  });
  $('queue-attack').addEventListener('animationend', event => {
    if (event.target === $('queue-attack')) {
      $('queue-attack').hidden = true;
      if (!$('queue-chat').hidden) $('queue-agreed').classList.add('queue-attention');
    }
  });
  $('change').addEventListener('click', () => { if (network) { network.destroy(); network = null; } if (city) { city.destroy(); city = null; } if (game) { game.destroy(); game = null; } galleryState = null; current = null; $('wrapped').hidden = true; $('change').hidden = true; $('story-share').hidden = true; $('start').hidden = false; $('start').focus({preventScroll: true}); });
  $('previous').addEventListener('click', () => showSlide(index - 1));
  $('next').addEventListener('click', () => showSlide(index + 1));
  $('progress').addEventListener('click', event => { const button = event.target.closest('[data-slide]'); if (button) showSlide(Number(button.dataset.slide)); });
  $('report').addEventListener('click', event => {
    const breakdown = event.target.closest('[data-breakdown]');
    if (breakdown) {
      const story = breakdown.closest('.story');
      story.querySelectorAll('[data-breakdown]').forEach(button => button.setAttribute('aria-pressed', String(button === breakdown)));
      story.querySelectorAll('[data-panel]').forEach(panel => { panel.hidden = panel.dataset.panel !== breakdown.dataset.breakdown; });
    }
    if (event.target.id === 'more') renderGallery();
    if (event.target.id === 'reveal') { event.target.hidden = true; $('winner').hidden = false; }
    if (event.target.id === 'reveal-gem') {
      event.target.hidden = true;
      $('hidden-gem').hidden = false;
      $('hidden-gem').focus();
    }
    const gemStep = event.target.closest('[data-gem-step]');
    if (gemStep) {
      const posts = [...$('hidden-gem').querySelectorAll('[data-gem-post]')];
      const currentPost = posts.findIndex(post => !post.hidden);
      const nextPost = (currentPost + Number(gemStep.dataset.gemStep) + posts.length) % posts.length;
      posts[currentPost].hidden = true;
      posts[nextPost].hidden = false;
      $('gem-position').textContent = `${number(nextPost + 1)} / ${number(posts.length)}`;
    }
  });
  $('report').addEventListener('input', event => {
    if (event.target.id !== 'message') return;
    const text = [...event.target.value.replace(/[\r\n]+/g, ' ')].slice(0, 100).join('');
    event.target.value = text;
    $('message-count').textContent = `${[...text].length} / 100`;
  });
  $('report').addEventListener('submit', event => { if (event.target.id === 'appeal-form') sendAppeal(event); });
  $('report').addEventListener('error', event => {
    if (event.target.matches('img.emoji-icon')) { const fallback = event.target.nextElementSibling; if (fallback) fallback.hidden = false; event.target.remove(); }
    else if (event.target.matches('img')) { const message = document.createElement('p'); message.className = 'image-error'; message.textContent = `Image could not be loaded${event.target.alt ? `: ${event.target.alt}` : ''}.`; event.target.replaceWith(message); }
  }, true);
  document.addEventListener('keydown', event => {
    if ($('wrapped').hidden) return;
    if (event.target.closest('.art-network, .maplillion') || event.target.matches('input, select, textarea') || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); showSlide(index + (event.key === 'ArrowRight' ? 1 : -1)); }
  });
  let touch = null;
  $('report').addEventListener('touchstart', event => {
    touch = event.touches.length === 1 && !event.target.closest('.gallery-compose, .art-network, .mapartist-city, .maplillion, .heat-scroll, .drop-artworks, .gem-artworks, select, button')
      ? {x: event.touches[0].clientX, y: event.touches[0].clientY} : null;
  }, {passive:true});
  $('report').addEventListener('touchend', event => { if (!touch || event.touches.length || !event.changedTouches.length) { touch = null; return; } const dx = event.changedTouches[0].clientX - touch.x, dy = event.changedTouches[0].clientY - touch.y; touch = null; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) showSlide(index + (dx < 0 ? 1 : -1)); }, {passive:true});
  $('report').addEventListener('touchcancel', () => { touch = null; }, {passive:true});
  try {
    if (typeof window.MAPART_DEFAULT_CSV !== 'string') throw new Error('The archive data is missing.');
    rows = data.parseCSV(window.MAPART_DEFAULT_CSV);
    artists = data.artistNames(rows);
    if (!artists.length) throw new Error('No artist names were found in the archive.');
    snapshot = window.MAPART_DEFAULT_SNAPSHOT || null;
    populate();
    const params = new URLSearchParams(location.search), requested = params.get('artist');
    const name = requested && artists.find(item => data.artistKey(item) === data.artistKey(requested));
    if (params.get('community') === '1') { $('scope-community').checked = true; updateArtistSelection(); build(null); }
    else if (name) build(name);
    else {
      if (requested) $('error').textContent = 'This artist was not found in the archive.';
      enterQueue();
    }
  } catch (error) { $('error').textContent = error.message || 'The archive could not be read.'; $('show').disabled = true; $('start').hidden = false; }
})();
