(() => {
  'use strict';

  const number = value => new Intl.NumberFormat('en', {maximumFractionDigits: 1}).format(value);
  const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
  const slug = value => clean(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'story';
  const escapeHTML = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));

  let renderer;
  function loadRenderer() {
    if (!renderer) renderer = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'html2canvas-1.4.1.min.js';
      script.onload = () => window.html2canvas ? resolve(window.html2canvas) : reject(new Error('The PNG renderer could not be loaded.'));
      script.onerror = () => reject(new Error('The PNG renderer could not be loaded.'));
      document.head.appendChild(script);
    }).catch(error => { renderer = null; throw error; });
    return renderer;
  }

  function localImage(src) {
    try {
      const url = new URL(src, location.href);
      return location.protocol === 'file:' ? url.protocol === 'file:' && url.href.startsWith(new URL('.', location.href).href) : /^https?:$/.test(url.protocol) && url.origin === location.origin;
    } catch { return false; }
  }

  function missingImage(image) {
    const fallback = document.createElement('span');
    fallback.className = image.classList.contains('emoji-icon') ? 'emoji-fallback' : 'gallery-image-missing';
    fallback.textContent = image.alt ? `Image unavailable: ${image.alt}` : 'Image unavailable';
    image.replaceWith(fallback);
  }

  async function prepareImages(root) {
    let missing = 0;
    await Promise.all([...root.querySelectorAll('img')].map(async image => {
      const src = image.getAttribute('src');
      if (!src || !localImage(src)) { missingImage(image); missing++; return; }
      image.loading = 'eager';
      try {
        if (!image.complete) await new Promise((resolve, reject) => {
          image.addEventListener('load', resolve, {once: true});
          image.addEventListener('error', reject, {once: true});
        });
        if (!image.naturalWidth) throw new Error('Image unavailable');
      } catch { missingImage(image); missing++; }
    }));
    return missing;
  }

  function preserveImageFits(root) {
    root.querySelectorAll('img').forEach(image => {
      const style = getComputedStyle(image), box = image.getBoundingClientRect();
      if (style.objectFit !== 'contain' || !box.width || !box.height || !image.naturalWidth || !image.naturalHeight) return;
      const scale = Math.min(box.width / image.naturalWidth, box.height / image.naturalHeight);
      const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
      if (Math.abs(width - box.width) < 1 && Math.abs(height - box.height) < 1 && !image.getAttribute('src').toLowerCase().endsWith('.svg')) return;
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(box.width); canvas.height = Math.ceil(box.height);
      canvas.style.width = `${box.width}px`; canvas.style.height = `${box.height}px`; canvas.style.display = style.display;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas is unavailable in this browser.');
      const [x, y] = style.objectPosition.split(/\s+/).map(value => parseFloat(value) / 100);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(image, (box.width - width) * (Number.isFinite(x) ? x : .5), (box.height - height) * (Number.isFinite(y) ? y : .5), width, height);
      image.replaceWith(canvas);
    });
  }

  function renderDonuts(root) {
    root.querySelectorAll('.chart-donut').forEach(donut => {
      const rows = [...donut.nextElementSibling.querySelectorAll('.chart-row')];
      const slices = rows.map(row => ({
        colour: row.querySelector('.chart-swatch').style.getPropertyValue('--swatch'),
        value: Number(row.querySelector('strong').textContent.replace(/,/g, ''))
      }));
      const total = slices.reduce((sum, slice) => sum + slice.value, 0);
      if (!total || slices.some(slice => !slice.colour || !Number.isFinite(slice.value))) throw new Error('The chart could not be rendered for export.');
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 400;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas is unavailable in this browser.');
      let angle = -Math.PI / 2;
      slices.forEach(({colour, value}) => {
        const end = angle + value / total * 2 * Math.PI;
        ctx.beginPath(); ctx.moveTo(200, 200);
        ctx.arc(200, 200, 200, angle, end);
        ctx.closePath(); ctx.fillStyle = colour; ctx.fill();
        angle = end;
      });
      donut.style.background = `url("${canvas.toDataURL()}") center / 100% 100% no-repeat`;
    });
  }

  function blobFrom(canvas) {
    return new Promise((resolve, reject) => {
      try { canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed.')), 'image/png'); }
      catch (error) { reject(error); }
    });
  }

  async function downloadStory(slide, artist, gallery, canExportGallery, status) {
    const title = clean(slide.querySelector('h2')?.textContent) || 'Story';
    const isGallery = !!slide.querySelector('#gallery');
    const exportGallery = isGallery;
    const city = slide.querySelector('#city-comparison');
    if (city && (!city.dataset.citySnapshot || city.querySelector('.city-status')?.textContent.trim())) throw new Error('Open the city story and wait for the map to load before exporting.');
    const requireGallery = () => {
      if (exportGallery && !canExportGallery()) throw new Error('Unlock the gallery before exporting it.');
    };
    requireGallery();
    status.textContent = `Preparing ${title}…`;
    const html2canvas = await loadRenderer();
    requireGallery();
    const stage = document.createElement('div');
    stage.className = 'page';
    stage.style.cssText = 'position:absolute;left:-100000px;top:0;width:1100px;max-width:none;padding:30px 56px 50px;background-color:#101111;z-index:-1';
    const background = window.MAPART_ASSETS?.background;
    if (background && localImage(background)) stage.style.backgroundImage = `linear-gradient(rgba(9,10,10,.80),rgba(9,10,10,.90)),url("${new URL(background, location.href).href}")`;
    stage.style.backgroundSize = 'cover';
    stage.style.backgroundPosition = 'center';
    const brand = document.querySelector('.site-header .brand')?.cloneNode(true);
    if (brand) stage.appendChild(brand);
    const wrapped = document.createElement('div');
    wrapped.className = 'wrapped';
    const meta = document.createElement('div');
    meta.className = 'story-meta'; meta.textContent = artist;
    wrapped.appendChild(meta);
    const clone = slide.cloneNode(true);
    clone.hidden = false;
    if (city) {
      clone.querySelector('details.city-note')?.remove();
      clone.querySelector('.city-boundary-attribution')?.remove();
      const attribution = document.createElement('p');
      attribution.style.cssText = 'margin:12px 0 0;font-size:12px;line-height:1.4;color:#b4b7b0;overflow-wrap:anywhere';
      attribution.textContent = `Map: OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors (openstreetmap.org/copyright). ${city.querySelector('.city-source-detail')?.textContent || ''}`;
      clone.querySelector('#city-comparison').appendChild(attribution);
    }
    const originalCanvases = [...slide.querySelectorAll('canvas')];
    const originalSelects = [...slide.querySelectorAll('select')];
    clone.querySelectorAll('select').forEach((select, index) => {
      [...select.options].forEach(option => option.toggleAttribute('selected', option.value === originalSelects[index].value));
      select.value = originalSelects[index].value;
    });
    clone.querySelectorAll('[data-count]').forEach(element => { element.textContent = number(Number(element.dataset.count)); });
    clone.querySelectorAll('#winner, #largest-work').forEach(element => { element.hidden = false; });
    clone.querySelectorAll('.reveal-action, .story-share, #share-panel, button:not(.art-network-node):not(.heat-day)').forEach(element => element.remove());
    clone.querySelector('.chart-controls')?.remove();
    clone.querySelectorAll('.art-network-world').forEach(element => { element.style.animation = 'none'; });
    clone.querySelectorAll('.combo-list').forEach(element => { element.style.maxHeight = 'none'; element.style.overflow = 'visible'; });
    clone.querySelectorAll('.breakdown-panel').forEach((panel, index) => {
      panel.hidden = false;
      if (index) panel.style.marginTop = '24px';
    });
    if (exportGallery) {
      clone.querySelector('#gallery-appeal')?.remove();
      clone.querySelector('#gallery-veil')?.remove();
      clone.querySelector('#gallery-confetti')?.remove();
      clone.querySelector('#more')?.remove();
      clone.querySelector('#gallery-unlocked').hidden = false;
      const target = clone.querySelector('#gallery');
      target.replaceChildren();
      gallery.forEach(item => {
        const figure = document.createElement('figure');
        const image = document.createElement('img');
        image.alt = item.name || 'Artwork';
        if (item.src && localImage(item.src)) image.src = item.src;
        figure.appendChild(image); target.appendChild(figure);
      });
    }
    wrapped.appendChild(clone); stage.appendChild(wrapped);
    document.body.appendChild(stage);
    try {
      const missing = await prepareImages(stage);
      const clonedCanvases = [...stage.querySelectorAll('.story canvas')];
      await Promise.all(clonedCanvases.map(async (canvas, index) => {
        const image = document.createElement('img');
        image.alt = '';
        const original = originalCanvases[index];
        image.src = original.classList.contains('maplibregl-canvas') && slide.querySelector('#city-comparison')?.dataset.citySnapshot || original.toDataURL();
        await image.decode();
        const mapView = original.classList.contains('maplibregl-canvas') && canvas.closest('.city-map-view');
        if (mapView) {
          const mapBox = mapView.closest('.city-map');
          mapBox.style.transitionProperty = 'none';
          mapBox.style.height = `${Math.min(700, Math.max(240, mapView.clientWidth * image.naturalHeight / image.naturalWidth))}px`;
          const box = mapView.getBoundingClientRect(), fitted = document.createElement('canvas');
          fitted.width = Math.ceil(box.width); fitted.height = Math.ceil(box.height);
          const context = fitted.getContext('2d');
          if (!context || !fitted.width || !fitted.height) throw new Error('Map export is unavailable.');
          const scale = Math.min(fitted.width / image.naturalWidth, fitted.height / image.naturalHeight);
          const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
          context.drawImage(image, (fitted.width - width) / 2, (fitted.height - height) / 2, width, height);
          fitted.style.cssText = 'display:block;width:100%;height:100%';
          mapView.replaceChildren(fitted);
        } else canvas.replaceWith(image);
      }));
      preserveImageFits(stage);
      renderDonuts(stage);
      if (document.fonts?.ready) await document.fonts.ready;
      requireGallery();
      const pageHeight = 1600;
      const totalHeight = Math.ceil(stage.scrollHeight);
      const boxes = [...stage.querySelectorAll('h2, h3, p, .stat-line, .chart-row, .chart-donut, .moment, .size-artworks figure, .drop-artworks figure, .combo-pair, .rank-item, .gallery figure')].map(element => {
        const rect = element.getBoundingClientRect(), top = rect.top - stage.getBoundingClientRect().top;
        return {top, bottom: top + rect.height};
      });
      const blobs = [];
      for (let y = 0; y < totalHeight;) {
        requireGallery();
        let end = Math.min(totalHeight, y + pageHeight);
        if (end < totalHeight) {
          const crossing = boxes.filter(box => box.top < end && box.bottom > end && box.top > y + pageHeight / 3);
          if (crossing.length) end = Math.floor(Math.min(...crossing.map(box => box.top)));
        }
        const canvas = await html2canvas(stage, {backgroundColor: '#101111', scale: 1, x: 0, y, width: 1100, height: end - y, windowWidth: window.innerWidth, windowHeight: window.innerHeight, logging: false, useCORS: false, allowTaint: false});
        blobs.push(await blobFrom(canvas));
        y = end;
      }
      requireGallery();
      for (let i = 0; i < blobs.length; i++) {
        const url = URL.createObjectURL(blobs[i]);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${slug(artist)}-${slug(title)}${blobs.length > 1 ? `-page-${i + 1}` : ''}.png`;
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        if (i + 1 < blobs.length) await new Promise(resolve => setTimeout(resolve, 150));
        requireGallery();
      }
      status.textContent = `Started ${number(blobs.length)} PNG ${blobs.length === 1 ? 'download' : 'downloads'} for ${title}.${missing ? ` ${number(missing)} image${missing === 1 ? ' was' : 's were'} unavailable and shown as placeholders.` : ''}${blobs.length > 1 ? ' Allow multiple downloads if your browser asks.' : ''}`;
    } finally { stage.remove(); }
  }

  async function copy(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try { await navigator.clipboard.writeText(text); return; } catch { /* Try the selection fallback. */ }
    }
    const input = document.createElement('textarea');
    input.value = text; input.setAttribute('readonly', '');
    input.style.position = 'fixed'; input.style.left = '-9999px';
    document.body.appendChild(input); input.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } finally { input.remove(); }
    if (!copied) throw new Error('Clipboard access was denied. Select and copy the text below instead.');
  }

  function mount({artist, slides, gallery, canExportGallery, prepareSlide}) {
    const panel = document.getElementById('share-panel');
    if (!panel) throw new Error('Share panel not found.');
    const url = new URL(location.href);
    url.search = ''; url.hash = '';
    url.searchParams.set(artist === null ? 'community' : 'artist', artist === null ? '1' : artist);
    const title = artist === null ? 'Community' : artist;
    const hosted = url.protocol === 'http:' || url.protocol === 'https:';
    const profile = url.href;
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
    button(artist === null ? 'Copy community link' : 'Copy profile link',
      () => copyValue(profile, artist === null ? 'Community link copied.' : 'Profile link copied.'));
    const embedButton = button('Copy iframe embed', () => copyValue(embed, 'Iframe HTML copied.'));
    if (!hosted) { embedButton.disabled = true; embedButton.title = 'Host this site over HTTP or HTTPS to use an embed.'; }
    const heading = document.createElement('h3'); heading.textContent = 'Download a story'; panel.appendChild(heading);
    const note = document.createElement('p');
    note.textContent = 'Long stories and galleries may download multiple PNG pages. Unavailable images are noted in the export.';
    panel.appendChild(note);
    const label = document.createElement('label'); label.htmlFor = 'export-category'; label.textContent = 'Choose a category'; panel.appendChild(label);
    const select = document.createElement('select'); select.id = 'export-category';
    slides.forEach((slide, index) => {
      if (!slide.querySelector('#share-panel') && !slide.classList.contains('story-finale')) {
        select.add(new Option(clean(slide.querySelector('h2')?.textContent) || 'Story', String(index)));
      }
    });
    panel.appendChild(select);
    const download = button('Download PNG', async () => {
      const selected = slides[Number(select.value)];
      if (selected.querySelector('#gallery') && !canExportGallery()) throw new Error('Unlock the gallery before exporting it.');
      if (selected.querySelector('#city-comparison')) await prepareSlide?.(selected);
      return downloadStory(selected, title, Array.isArray(gallery) ? gallery : [], canExportGallery, status);
    });
    download.id = 'download-png';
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
          const sharedUrl = new URL(profile);
          sharedUrl.searchParams.set('story', slug(title));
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

  window.MapartistShare = {mount, slug};
})();
