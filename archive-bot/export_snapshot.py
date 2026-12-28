"""Export the archive's post/reaction metadata without message text or user data."""
import argparse
import datetime as dt
import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path


def snapshot(db, year):
    db.row_factory = sqlite3.Row
    start = f'{year:04d}-01-01T00:00:00+00:00'
    end = f'{year + 1:04d}-01-01T00:00:00+00:00'
    posts = {}
    for row in db.execute('''SELECT message_id, guild_id, channel_id, sent_at, observed_at
                             FROM posts WHERE sent_at >= ? AND sent_at < ? ORDER BY sent_at, message_id''', (start, end)):
        posts[row['message_id']] = {'id': row['message_id'], 'guild_id': row['guild_id'],
            'channel_id': row['channel_id'], 'sent_at': row['sent_at'], 'observed_at': row['observed_at'],
            'attachments': [], 'reactions': []}
    for row in db.execute('''SELECT a.message_id, a.channel_id, a.attachment_id FROM attachment_refs a
                             JOIN posts p ON p.message_id=a.message_id WHERE p.sent_at >= ? AND p.sent_at < ?
                             ORDER BY a.message_id, a.channel_id, a.attachment_id''', (start, end)):
        posts[row['message_id']]['attachments'].append(row['channel_id'] + '/' + row['attachment_id'])
    for row in db.execute('''SELECT r.message_id, r.emoji_key, e.name, e.discord_id, r.total
                             FROM reactions r JOIN emojis e ON e.emoji_key=r.emoji_key
                             JOIN posts p ON p.message_id=r.message_id WHERE p.sent_at >= ? AND p.sent_at < ?
                             ORDER BY r.message_id, r.emoji_key''', (start, end)):
        posts[row['message_id']]['reactions'].append({'emoji_key': row['emoji_key'], 'name': row['name'],
                                                      'discord_id': row['discord_id'], 'count': row['total']})
    return {'year': year, 'exported_at': dt.datetime.now(dt.timezone.utc).isoformat(), 'posts': list(posts.values())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--db', required=True, help='Path to the archive SQLite database')
    parser.add_argument('--year', type=int, default=dt.datetime.now(dt.timezone.utc).year)
    args = parser.parse_args()
    if not 2015 <= args.year <= 9998:
        parser.error('year must be between 2015 and 9998')
    uri = Path(args.db).resolve().as_uri() + '?mode=ro'
    try:
        with closing(sqlite3.connect(uri, uri=True)) as db:
            db.execute('BEGIN')
            json.dump(snapshot(db, args.year), sys.stdout, ensure_ascii=True, separators=(',', ':'))
            print()
    except (OSError, sqlite3.Error) as exc:
        print(f'Export failed: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
