(() => {
  'use strict';

  const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
  const slug = value => clean(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'story';
  const scope = value => {
    const encoded = Array.from(value.trim().toLowerCase(), char =>
      /^[a-z0-9_-]$/.test(char) ? char : `~${char.codePointAt(0).toString(16)}~`).join('');
    return /^(?:community|con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(encoded)
      ? `~${encoded.codePointAt(0).toString(16)}~${encoded.slice(1)}` : encoded;
  };
  const escapeHTML = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));

  async function copy(text) {
    if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
      try { await navigator.clipboard.writeText(text); return; } catch { /* Try the selection fallback. */ }
    }
    const input = document.createElement('textarea');
    input.value = text; input.setAttribute('readonly', '');
    input.style.position = 'fixed'; input.style.left = '-9999px';
    document.body.appendChild(input); input.select();
    let copied = false;
    try { copied = typeof document.execCommand === 'function' && document.execCommand('copy'); }
    catch { /* Show the manual fallback. */ }
    finally { input.remove(); }
    if (!copied) throw new Error('Clipboard access was denied. Select and copy the text below instead.');
  }

  function mount({artist, slides}) {
    const panel = document.getElementById('share-panel');
    if (!panel) throw new Error('Share panel not found.');
    const hosted = location.protocol === 'http:' || location.protocol === 'https:';
    const title = artist === null ? 'Community' : artist;
    const artistScope = artist === null ? 'community' : scope(artist);
    const profile = new URL(`p/${artistScope}`, location.href).href;
    const base = new URL(`s/${artistScope}/`, location.href);
    const embed = `<iframe src="${escapeHTML(profile)}" title="${escapeHTML(`${title} — Mapartist Wrapped`)}" width="100%" height="800" loading="lazy"></iframe>`;
    panel.replaceChildren();
    const status = document.createElement('p');
    status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    const manual = document.createElement('textarea');
    manual.readOnly = true; manual.hidden = true; manual.rows = 4;
    manual.setAttribute('aria-label', 'Text to copy manually');
    manual.style.width = '100%';
    function button(label, action) {
      const element = document.createElement('button');
      element.type = 'button'; element.textContent = label;
      element.style.margin = '0.3rem';
      element.addEventListener('click', async () => {
        element.disabled = true;
        try { await action(); } catch (error) { status.textContent = error.message || 'Something went wrong. Please try again.'; }
        finally { element.disabled = false; }
      });
      panel.appendChild(element);
      return element;
    }
    async function copyValue(value, success) {
      manual.hidden = true;
      try { await copy(value); status.textContent = success; }
      catch (error) { manual.value = value; manual.hidden = false; manual.focus(); manual.select(); throw error; }
    }
    const profileButton = button(artist === null ? 'Copy community link' : 'Copy profile link',
      () => copyValue(profile, artist === null ? 'Community link copied.' : 'Profile link copied.'));
    const embedButton = button('Copy iframe embed', () => copyValue(embed, 'Iframe HTML copied.'));
    if (!hosted) {
      for (const element of [profileButton, embedButton]) {
        element.disabled = true;
        element.title = 'Host this site over HTTP or HTTPS to share links.';
      }
    }
    panel.append(status, manual);

    {
      const controls = document.createElement('div');
      controls.className = 'story-share';
      const share = document.createElement('button');
      share.type = 'button';
      share.setAttribute('aria-label', 'Copy link to this story');
      share.title = 'Copy link to this story';
      share.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13.5a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7l-1.6 1.6M14 10.5a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.6-1.6"/></svg>';
      const message = document.createElement('p');
      message.className = 'story-share-status';
      message.setAttribute('role', 'status'); message.setAttribute('aria-live', 'polite');
      const fallback = document.createElement('textarea');
      fallback.readOnly = true; fallback.hidden = true; fallback.rows = 3;
      fallback.setAttribute('aria-label', 'Link to copy manually');
      let statusTimer;
      share.addEventListener('click', async () => {
        clearTimeout(statusTimer);
        share.disabled = true; fallback.hidden = true;
        let statusDuration = 6000;
        try {
          const slide = slides.find(item => !item.hidden);
          if (!slide) throw new Error('No story is currently selected.');
          if (!hosted) throw new Error('Publish this site over HTTP or HTTPS to share a story link.');
          const title = clean(slide.querySelector('h2')?.textContent) || 'Story';
          const cityElement = slide.querySelector('#city-comparison');
          const city = cityElement?.dataset.cityId || '';
          if (city && !/^[a-zA-Z0-9_-]{1,80}$/.test(city)) throw new Error('The selected city cannot be shared.');
          const sharedUrl = new URL(slug(title), base);
          if (city) sharedUrl.searchParams.set('city', city);
          try { await copy(sharedUrl.href); }
          catch {
            fallback.value = sharedUrl.href; fallback.hidden = false; fallback.focus(); fallback.select();
            throw new Error('Clipboard access was denied. Copy the link below.');
          }
          message.textContent = 'Story link copied.';
          statusDuration = 2000;
        } catch (error) {
          message.textContent = error.message || 'Could not create the share link.';
        } finally {
          share.disabled = false;
          statusTimer = setTimeout(() => { message.textContent = ''; }, statusDuration);
        }
      });
      controls.append(share, message, fallback);
      document.getElementById('story-share').replaceChildren(controls);
    }
  }

  window.MapartistShare = {mount, slug, scope};
})();
