"""Build local artwork thumbnails and emoji assets from the read-only archive."""
import base64
import collections
import concurrent.futures
import csv
import io
import json
import os
import re
import shlex
import subprocess
import urllib.error
import urllib.request
import zlib
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageOps

ROOT = Path(__file__).resolve().parent.parent
DOWNLOADS = Path.home() / 'Downloads'
KEY = re.compile(r'https://(?:cdn\.discordapp\.com|media\.discordapp\.net)/attachments/(\d+/\d+)(?:/|\?|$)')
PRIORITY = {'vorks_', 'tutulalasisi', 'deafboy45', 'isshi', 'graderone1', 'geigi', 'piston plaza'}
# Artwork excluded only from the shared background after visual review.
BACKGROUND_EXCLUDE = {
    '349277718954901514/' + value for value in (
        '1464735113437778224', '1465408137707126969', '1458323421329887367',
        '1559902088429969488', '1466070312948076869', '1560258806615638036',
        '1498097333781532794', '1457539610086342656', '1460904708637200549',
        '1469597253105614913', '1534244548413231135', '1507457482073706566',
        '1535069936580563004', '1468469920525324338', '1578651517647458356',
        '1489604043805294754', '1474528670554132511', '1507514264422711356'
    )
}
REMOTE = r'''
import base64, datetime as dt, json, re, sqlite3, sys, time, urllib.request, urllib.error
from pathlib import Path
sys.path.insert(0, '/opt/mapartist-archive')
import archive_bot

db = sqlite3.connect('file:/var/lib/mapartist-archive/archive-2026.sqlite3?mode=ro', uri=True)
for eid, typ, data in db.execute("SELECT discord_id, image_type, image_data FROM emojis WHERE discord_id IS NOT NULL AND image_data IS NOT NULL"):
    if str(eid).isdigit() and typ in ('image/png', 'image/gif'):
        print(json.dumps({'emoji': eid, 'type': typ, 'data': base64.b64encode(data).decode()}), flush=True)
db.close()
token = Path('/etc/mapartist-archive/discord-token').read_text().strip()
start = dt.datetime(2026, 1, 1, tzinfo=dt.timezone.utc)
end = dt.datetime(2027, 1, 1, tzinfo=dt.timezone.utc)
pattern = re.compile(r'https://(?:cdn\.discordapp\.com|media\.discordapp\.net)/attachments/\d+/\d+/[^\s\"<>]+')
try:
    for message in archive_bot.history(token, '349277718954901514', start, end):
        urls = []
        for a in message.get('attachments', []):
            if a.get('url'):
                urls.append(a['url'])
        for embed in message.get('embeds', []):
            def walk(value):
                if isinstance(value, str):
                    urls.extend(pattern.findall(value))
                elif isinstance(value, dict):
                    for item in value.values(): walk(item)
                elif isinstance(value, list):
                    for item in value: walk(item)
            walk(embed)
        urls.extend(pattern.findall(message.get('content', '')))
        if urls:
            print(json.dumps({'post': message['id'], 'urls': urls}), flush=True)
except Exception as exc:
    print(json.dumps({'error': str(exc)}), flush=True)
'''


def strip_png_metadata(data):
    signature = b'\x89PNG\r\n\x1a\n'
    if not data.startswith(signature):
        raise ValueError('Invalid PNG signature')
    output, offset = bytearray(signature), len(signature)
    while offset + 12 <= len(data):
        size = int.from_bytes(data[offset:offset + 4], 'big')
        end = offset + size + 12
        if end > len(data):
            raise ValueError('Truncated PNG chunk')
        kind = data[offset + 4:offset + 8]
        checksum = int.from_bytes(data[end - 4:end], 'big')
        if zlib.crc32(data[offset + 4:end - 4]) & 0xffffffff != checksum:
            raise ValueError('Invalid PNG checksum')
        if kind not in (b'eXIf', b'tEXt', b'zTXt', b'iTXt'):
            output.extend(data[offset:end])
        offset = end
        if kind == b'IEND':
            if offset != len(data):
                raise ValueError('Unexpected data after PNG')
            return bytes(output)
    raise ValueError('Missing PNG end')


def sources():
    with (DOWNLOADS / 'export.csv').open(encoding='utf-8-sig', newline='') as stream:
        rows = list(csv.reader(stream))[1:]
    rows = [next(csv.reader([row[0]])) if len(row) == 1 else row for row in rows]
    works = collections.defaultdict(list)
    for row in rows:
        if len(row) > 6:
            match = KEY.search(row[6])
            if match:
                works[match.group(1)].append(row)
    snapshot = json.loads((DOWNLOADS / 'mapartist-posts-2026.json').read_text(encoding='utf-8'))
    posts = collections.defaultdict(list)
    for post in snapshot['posts']:
        for key in set(post['attachments']):
            posts[key].append(post['id'])
    eligible = {key: (rows[0], posts[key][0]) for key, rows in works.items()
                if len(posts[key]) == 1}
    print('csv_rows', len(rows), 'csv_keys', len(works), 'csv_duplicate_keys', sum(len(x) > 1 for x in works.values()),
          'snapshot_duplicate_keys', sum(len(x) > 1 for x in posts.values()), 'eligible', len(eligible), flush=True)
    return eligible


def download(item):
    key, url = item
    target = ROOT / 'assets' / 'art' / (key.replace('/', '-') + '.webp')
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'MapartistWrapped/1.0'})
        with urllib.request.urlopen(req, timeout=35) as response:
            data = response.read(40 * 1024 * 1024 + 1)
        if len(data) > 40 * 1024 * 1024:
            return key, 'over 40 MiB'
        with Image.open(io.BytesIO(data)) as source:
            source.seek(0)
            image = ImageOps.exif_transpose(source).convert('RGB')
            image.thumbnail((768, 768), Image.Resampling.LANCZOS)
            image.save(target, 'WEBP', quality=82, method=4)
        return key, None
    except Exception as exc:
        return key, type(exc).__name__ + ': ' + str(exc)[:160]


def make_background(arts, eligible):
    groups = collections.defaultdict(list)
    for key in sorted(arts):
        if key in BACKGROUND_EXCLUDE:
            continue
        artists = [name.strip().lower() for name in re.split(r',|&|\band\b', eligible[key][0][1], flags=re.IGNORECASE)]
        artist = next((name for name in artists if name in PRIORITY), artists[0])
        groups[artist].append(key)
    chosen = []
    for _ in range(4):
        for name in sorted(PRIORITY):
            if groups[name]:
                chosen.append(groups[name].pop(0))
    names = sorted(groups, key=lambda name: (-len(groups[name]), name))
    while len(chosen) < 66 and names:
        names = [name for name in names if groups[name]]
        for name in names:
            if len(chosen) == 66:
                break
            chosen.append(groups[name].pop(0))
    tile, gap = 176, 12
    canvas = Image.new('RGB', (1920, 1080), '#11110f')
    mask = Image.new('L', (tile, tile))
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, tile - 1, tile - 1), radius=9, fill=255)
    for i, key in enumerate(chosen):
        with Image.open(ROOT / arts[key]) as image:
            thumb = ImageOps.fit(image.convert('RGB'), (tile, tile), method=Image.Resampling.LANCZOS)
            thumb = ImageEnhance.Brightness(thumb).enhance(0.28)
            thumb = ImageEnhance.Color(thumb).enhance(0.65)
            canvas.paste(thumb, ((i % 11) * (tile + gap) - 65, (i // 11) * (tile + gap) - 15), mask)
    canvas.save(ROOT / 'assets' / 'background.png', optimize=True)
    return len(chosen)


def main():
    host = os.environ.get('MAPART_ARCHIVE_HOST')
    if not host:
        raise SystemExit('Set MAPART_ARCHIVE_HOST to the archive bot SSH host.')
    # Unicode flag SVGs are vendored separately and must survive asset rebuilds.
    flags = set(re.findall(r'[\U0001f1e6-\U0001f1ff]{2}', (ROOT / 'default-data.js').read_text(encoding='utf-8')))
    missing_flags = [
        '-'.join(f'{ord(char):x}' for char in flag) + '.svg'
        for flag in sorted(flags)
        if not (ROOT / 'assets' / 'emoji' / 'unicode' /
                ('-'.join(f'{ord(char):x}' for char in flag) + '.svg')).is_file()
    ]
    if missing_flags:
        raise FileNotFoundError('Missing vendored Unicode flags: ' + ', '.join(missing_flags))
    eligible = sources()
    for subdir in ('art', 'emoji'):
        (ROOT / 'assets' / subdir).mkdir(parents=True, exist_ok=True)
    process = subprocess.Popen(['ssh', host, 'python3 -c ' + shlex.quote(REMOTE)], stdout=subprocess.PIPE, text=True, encoding='utf-8')
    urls = {}
    emojis = {}
    errors = []
    for line in process.stdout:
        item = json.loads(line)
        if 'emoji' in item:
            eid = str(item['emoji'])
            suffix = 'gif' if item['type'] == 'image/gif' else 'png'
            path = ROOT / 'assets' / 'emoji' / (eid + '.' + suffix)
            data = base64.b64decode(item['data'], validate=True)
            path.write_bytes(strip_png_metadata(data) if suffix == 'png' else data)
            emojis[eid] = path.relative_to(ROOT).as_posix()
        elif 'error' in item:
            errors.append(item['error'])
        elif 'post' in item:
            for url in item['urls']:
                match = KEY.match(url)
                if match:
                    key = match.group(1)
                    if key in eligible and eligible[key][1] == item['post']:
                        urls[key] = url
    code = process.wait()
    if code:
        errors.append('SSH/remote exit ' + str(code))
    print('fresh_urls', len(urls), 'emojis', len(emojis), 'remote_errors', errors, flush=True)
    arts = {}
    failures = collections.Counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        for key, error in pool.map(download, urls.items()):
            if error:
                failures[error] += 1
            else:
                arts[key] = 'assets/art/' + key.replace('/', '-') + '.webp'
    print('downloaded', len(arts), 'download_errors', dict(failures), flush=True)
    tile_count = make_background(arts, eligible) if arts else 0
    index = {'artworks': arts, 'emojis': emojis, 'background': 'assets/background.png' if arts else None}
    (ROOT / 'asset-index.js').write_text('window.MAPART_ASSETS = ' + json.dumps(index, ensure_ascii=True, separators=(',', ':')) + ';\n', encoding='utf-8')
    sizes = sum(p.stat().st_size for p in (ROOT / 'assets').rglob('*') if p.is_file())
    print('asset_bytes', sizes, 'background_tiles', tile_count, flush=True)


if __name__ == '__main__':
    main()
