"""Backfill one Discord channel into SQLite using an official bot account."""
from contextlib import closing
import datetime as dt
import getpass
import json
import os
import re
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

API = 'https://discord.com/api/v10'
CDN = 'https://cdn.discordapp.com/emojis'
UTC = dt.timezone.utc
EPOCH = 1420070400000
ATTACHMENT = re.compile(r'https://(?:cdn\.discordapp\.com|media\.discordapp\.net)/attachments/([0-9]+)/([0-9]+)(?:/|\?|$)')
SCHEMA = '''
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS posts (
  message_id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, channel_id TEXT NOT NULL,
  author_id TEXT, sent_at TEXT NOT NULL, observed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS attachment_refs (
  message_id TEXT NOT NULL REFERENCES posts(message_id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL, attachment_id TEXT NOT NULL,
  PRIMARY KEY (message_id, channel_id, attachment_id)
);
CREATE TABLE IF NOT EXISTS emojis (
  emoji_key TEXT PRIMARY KEY, name TEXT, discord_id TEXT, animated INTEGER NOT NULL,
  image_url TEXT, image_type TEXT, image_data BLOB
);
CREATE TABLE IF NOT EXISTS reactions (
  message_id TEXT NOT NULL REFERENCES posts(message_id) ON DELETE CASCADE,
  emoji_key TEXT NOT NULL REFERENCES emojis(emoji_key),
  total INTEGER NOT NULL, normal INTEGER, burst INTEGER,
  PRIMARY KEY (message_id, emoji_key)
);
'''


def request(url, token=None):
    headers = {'User-Agent': 'DiscordBot (https://discord.com, 1.0)'}
    if token:
        headers['Authorization'] = 'Bot ' + token
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=30) as response:
                return response.read(), response.headers.get_content_type()
        except urllib.error.HTTPError as exc:
            if exc.code != 429 or attempt == 4:
                raise RuntimeError(f'Discord request failed: HTTP {exc.code}') from None
            try:
                wait = float(json.loads(exc.read()).get('retry_after', 1))
            except (ValueError, TypeError, json.JSONDecodeError):
                wait = float(exc.headers.get('Retry-After', '1'))
            time.sleep(max(wait, 0))
    raise RuntimeError('Discord rate limit exceeded')


def api(path, token):
    body, _ = request(API + path, token)
    return json.loads(body)


def time_window(now):
    year = now.astimezone(UTC).year
    return dt.datetime(year, 1, 1, tzinfo=UTC), dt.datetime(year + 1, 1, 1, tzinfo=UTC)


def snowflake_at(timestamp):
    return (int(timestamp.timestamp() * 1000) - EPOCH) << 22


def parse_time(value):
    result = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
    if result.tzinfo is None:
        raise ValueError('Discord timestamp has no timezone')
    return result.astimezone(UTC)


def history(token, channel_id, start, end):
    before = snowflake_at(end)
    while True:
        batch = api(f'/channels/{channel_id}/messages?limit=100&before={before}', token)
        if not isinstance(batch, list):
            raise RuntimeError('Unexpected Discord message response')
        if not batch:
            break
        oldest = min(int(message['id']) for message in batch)
        if oldest >= before:
            raise RuntimeError('Discord pagination did not advance')
        reached_start = False
        for message in batch:
            sent = parse_time(message['timestamp'])
            if start <= sent < end:
                yield message
            elif sent < start:
                reached_start = True
        if reached_start:
            break
        before = oldest


def attachment_refs(message):
    refs = set()
    channel = str(message['channel_id'])
    for item in message.get('attachments', []):
        if str(item.get('id', '')).isdigit():
            refs.add((channel, str(item['id'])))
    # Attachment URLs may also be present in text or rich embeds; retain only their IDs.
    for origin_channel, attachment in ATTACHMENT.findall(json.dumps({
        'content': message.get('content', ''), 'embeds': message.get('embeds', [])
    }, ensure_ascii=False)):
        refs.add((origin_channel, attachment))
    return refs


def save_message(db, guild_id, channel_id, message, observed_at, failed_emoji):
    message_id = str(message['id'])
    if str(message['channel_id']) != channel_id:
        raise ValueError('Message does not belong to the selected channel')
    prepared = []
    for reaction in message.get('reactions', []):
        emoji = reaction['emoji']
        emoji_id = str(emoji['id']) if emoji.get('id') is not None else None
        name = emoji.get('name')
        if emoji_id:
            if not emoji_id.isdigit():
                raise ValueError('Invalid custom emoji ID')
            key = 'custom:' + emoji_id
            animated = bool(emoji.get('animated'))
            image_url = f'{CDN}/{emoji_id}.{"gif" if animated else "png"}?size=128'
            current = db.execute('SELECT image_data FROM emojis WHERE emoji_key = ?', (key,)).fetchone()
            image_data = current[0] if current else None
            image_type = 'image/gif' if animated else 'image/png'
            if image_data is None and key not in failed_emoji:
                try:
                    image_data, actual_type = request(image_url)
                    if actual_type != image_type or not image_data:
                        raise RuntimeError('Unexpected emoji image response')
                except (RuntimeError, OSError):
                    failed_emoji.add(key)
        else:
            if not name:
                raise ValueError('Unicode reaction has no emoji')
            key, animated, image_url, image_type, image_data = 'unicode:' + name, False, None, None, None
        details = reaction.get('count_details') or {}
        prepared.append((key, name, emoji_id, int(animated), image_url, image_type, image_data,
                         int(reaction['count']), details.get('normal'), details.get('burst')))
    with db:
        db.execute('''INSERT INTO posts VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(message_id) DO UPDATE SET guild_id=excluded.guild_id,
            channel_id=excluded.channel_id, author_id=excluded.author_id,
            sent_at=excluded.sent_at, observed_at=excluded.observed_at''',
                   (message_id, guild_id, channel_id, str(message['author']['id']) if message.get('author', {}).get('id') else None,
                    parse_time(message['timestamp']).isoformat(), observed_at))
        db.execute('DELETE FROM attachment_refs WHERE message_id = ?', (message_id,))
        db.executemany('INSERT INTO attachment_refs VALUES (?, ?, ?)',
                       [(message_id, *ref) for ref in attachment_refs(message)])
        db.execute('DELETE FROM reactions WHERE message_id = ?', (message_id,))
        for key, name, emoji_id, animated, url, image_type, data, count, normal, burst in prepared:
            db.execute('''INSERT INTO emojis VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(emoji_key) DO UPDATE SET name=excluded.name, animated=excluded.animated,
                image_url=excluded.image_url, image_type=excluded.image_type,
                image_data=COALESCE(excluded.image_data, emojis.image_data)''',
                       (key, name, emoji_id, animated, url, image_type, data))
            db.execute('INSERT INTO reactions VALUES (?, ?, ?, ?, ?)', (message_id, key, count, normal, burst))


def sync(db, token, channel_id, now):
    channel = api('/channels/' + channel_id, token)
    if str(channel.get('id')) != channel_id or channel.get('name') != 'mapart-archive' or not channel.get('guild_id'):
        raise RuntimeError('The configured channel is not a server channel named #mapart-archive')
    start, end = time_window(now)
    observed = now.astimezone(UTC).isoformat()
    guild_id = str(channel['guild_id'])
    failed_emoji = set()
    count = refs = 0
    for message in history(token, channel_id, start, end):
        save_message(db, guild_id, channel_id, message, observed, failed_emoji)
        count += 1
        refs += len(attachment_refs(message))
    return count, refs, failed_emoji, start, end


def main():
    token = os.environ.get('DISCORD_BOT_TOKEN')
    channel_id = os.environ.get('DISCORD_CHANNEL_ID', '')
    credential_dir = os.environ.get('CREDENTIALS_DIRECTORY')
    if not token and credential_dir:
        try:
            token = (Path(credential_dir) / 'discord-token').read_text(encoding='utf-8').strip()
        except OSError as exc:
            print(f'Cannot read systemd credential: {exc}', file=sys.stderr)
            return 2
    if not channel_id.isdigit():
        print('Set numeric DISCORD_CHANNEL_ID as an environment variable.', file=sys.stderr)
        return 2
    if not token and sys.stdin.isatty():
        token = getpass.getpass('Discord bot token: ')
    if not token:
        print('Provide DISCORD_BOT_TOKEN or run interactively.', file=sys.stderr)
        return 2
    now = dt.datetime.now(UTC)
    path = Path(os.environ.get('ARCHIVE_DB_DIR', Path(__file__).parent)) / f'archive-{now.year}.sqlite3'
    try:
        with closing(sqlite3.connect(path)) as db:
            db.executescript(SCHEMA)
            count, refs, failed, start, end = sync(db, token, channel_id, now)
        print(f'Synced {count} messages, {refs} attachment references; UTC window {start.isoformat()} to {end.isoformat()} (exclusive).')
        if count and not refs:
            print('Warning: no attachment references found. Verify MESSAGE CONTENT INTENT and archive format.', file=sys.stderr)
        if failed:
            print(f'Could not download {len(failed)} custom emoji images. Re-run to retry.', file=sys.stderr)
            return 1
        return 0
    except (RuntimeError, OSError, ValueError, KeyError, sqlite3.Error, json.JSONDecodeError) as exc:
        print(f'Sync failed: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
