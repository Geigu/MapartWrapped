import datetime as dt
import sqlite3
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch
import archive_bot as bot

UTC = dt.timezone.utc


def timestamp(value):
    return dt.datetime.fromisoformat(value).replace(tzinfo=UTC)


def message(date, name='😀', count=1, message_id=None):
    date = timestamp(date)
    return {'id': str(message_id or bot.snowflake_at(date) + 1), 'channel_id': '123',
            'timestamp': date.isoformat(), 'author': {'id': '789'},
            'attachments': [{'id': '456'}], 'content': '', 'embeds': [],
            'reactions': [{'emoji': {'id': None, 'name': name}, 'count': count,
                           'count_details': {'normal': count, 'burst': 0}}]}


class ArchiveBotTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.executescript(bot.SCHEMA)
        self.now = timestamp('2026-12-11T12:00:00')

    def tearDown(self):
        self.db.close()

    def test_window_and_pagination(self):
        start, end = bot.time_window(self.now)
        before_start = message('2025-12-31T23:59:59')
        first = message('2026-01-01T00:00:00')
        last = message('2026-12-31T23:59:59')
        at_end = message('2027-01-01T00:00:00')
        batches = [[at_end, last], [first, before_start]]
        with patch.object(bot, 'api', side_effect=batches) as mock_api:
            result = list(bot.history('secret', '123', start, end))
        self.assertEqual([m['id'] for m in result], [last['id'], first['id']])
        self.assertIn('before=' + str(bot.snowflake_at(end)), mock_api.call_args_list[0].args[0])
        self.assertIn('before=' + last['id'], mock_api.call_args_list[1].args[0])

    def test_reactions_updated_and_old_removed(self):
        entry = message('2026-05-01T00:00:00')
        bot.save_message(self.db, '10', '123', entry, self.now.isoformat(), set())
        self.assertEqual(self.db.execute('SELECT emoji_key, total FROM reactions').fetchall(), [('unicode:😀', 1)])
        entry['reactions'] = [{'emoji': {'id': None, 'name': '🔥'}, 'count': 4}]
        bot.save_message(self.db, '10', '123', entry, self.now.isoformat(), set())
        self.assertEqual(self.db.execute('SELECT emoji_key, total FROM reactions').fetchall(), [('unicode:🔥', 4)])
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM posts').fetchone()[0], 1)
        self.assertEqual(self.db.execute('SELECT attachment_id FROM attachment_refs').fetchone()[0], '456')
        entry['reactions'] = []
        bot.save_message(self.db, '10', '123', entry, self.now.isoformat(), set())
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM reactions').fetchone()[0], 0)

    def test_custom_emoji_image_and_retry(self):
        entry = message('2026-06-01T00:00:00')
        entry['reactions'] = [{'emoji': {'id': '99', 'name': 'party', 'animated': True}, 'count': 2}]
        failed = set()
        with patch.object(bot, 'request', side_effect=RuntimeError('offline')):
            bot.save_message(self.db, '10', '123', entry, self.now.isoformat(), failed)
        self.assertEqual(failed, {'custom:99'})
        self.assertIsNone(self.db.execute('SELECT image_data FROM emojis').fetchone()[0])
        with patch.object(bot, 'request', return_value=(b'GIF89a', 'image/gif')) as download:
            bot.save_message(self.db, '10', '123', entry, self.now.isoformat(), set())
            bot.save_message(self.db, '10', '123', entry, self.now.isoformat(), set())
        self.assertEqual(download.call_count, 1)
        self.assertIn('/99.gif', download.call_args.args[0])
        self.assertEqual(self.db.execute('SELECT image_data FROM emojis').fetchone()[0], b'GIF89a')

    def test_no_other_channel_and_no_invalid_pagination(self):
        entry = message('2026-06-01T00:00:00')
        with self.assertRaises(ValueError):
            bot.save_message(self.db, '10', '999', entry, self.now.isoformat(), set())
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM posts').fetchone()[0], 0)
        start, end = bot.time_window(self.now)
        bad = dict(entry, id=str(bot.snowflake_at(end)))
        with patch.object(bot, 'api', return_value=[bad]):
            with self.assertRaisesRegex(RuntimeError, 'pagination'):
                list(bot.history('secret', '123', start, end))

    def test_reference_from_embeds_not_binary(self):
        entry = message('2026-06-01T00:00:00')
        entry['embeds'] = [{'image': {'url': 'https://cdn.discordapp.com/attachments/55/66/test.png?ex=abc'}}]
        self.assertEqual(bot.attachment_refs(entry), {('123', '456'), ('55', '66')})

    def test_sync_stores_only_current_year(self):
        first = message('2026-01-01T00:00:00')
        last = message('2026-12-31T23:59:59')
        older = message('2025-12-31T23:59:59')
        channel = {'id': '123', 'name': 'mapart-archive', 'guild_id': '10'}
        with patch.object(bot, 'api', side_effect=[channel, [last, first, older]]):
            count, refs, failed, _, _ = bot.sync(self.db, 'secret', '123', self.now)
        self.assertEqual((count, refs, failed), (2, 2, set()))
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM posts').fetchone()[0], 2)
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM reactions').fetchone()[0], 2)


    def test_systemd_credential_and_database_directory(self):
        with tempfile.TemporaryDirectory() as folder:
            directory = Path(folder)
            (directory / 'discord-token').write_text('test-token', encoding='utf-8')
            env = {'CREDENTIALS_DIRECTORY': folder, 'ARCHIVE_DB_DIR': folder, 'DISCORD_CHANNEL_ID': '123'}
            start, end = bot.time_window(self.now)
            with patch.dict(bot.os.environ, env, clear=True), \
                    patch.object(bot, 'sync', return_value=(0, 0, set(), start, end)) as sync:
                self.assertEqual(bot.main(), 0)
            self.assertEqual(sync.call_args.args[1:3], ('test-token', '123'))
            self.assertTrue((directory / f'archive-{dt.datetime.now(UTC).year}.sqlite3').exists())

    def test_named_channel_guard(self):
        with patch.object(bot, 'api', return_value={'id': '123', 'name': 'general', 'guild_id': '10'}):
            with self.assertRaisesRegex(RuntimeError, '#mapart-archive'):
                bot.sync(self.db, 'secret', '123', self.now)


if __name__ == '__main__':
    unittest.main()
