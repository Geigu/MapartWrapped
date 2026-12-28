import sqlite3
import unittest
from archive_bot import SCHEMA
from export_snapshot import snapshot


class SnapshotTests(unittest.TestCase):
    def test_year_boundaries_reactions_and_data_minimisation(self):
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.executescript(SCHEMA)
        db.executemany('INSERT INTO posts VALUES (?,?,?,?,?,?)', [
            ('1', '2', '3', 'private-user', '2025-12-31T23:59:59+00:00', '2026-12-01T00:00:00+00:00'),
            ('4', '2', '3', 'private-user', '2026-01-01T00:00:00+00:00', '2026-12-01T00:00:00+00:00'),
            ('5', '2', '3', 'private-user', '2027-01-01T00:00:00+00:00', '2026-12-01T00:00:00+00:00')])
        db.execute('INSERT INTO attachment_refs VALUES (?,?,?)', ('4', '3', '99'))
        db.execute('INSERT INTO emojis VALUES (?,?,?,?,?,?,?)', ('unicode:🔥', '🔥', None, 0, None, None, None))
        db.execute('INSERT INTO reactions VALUES (?,?,?,?,?)', ('4', 'unicode:🔥', 7, 7, 0))
        result = snapshot(db, 2026)
        self.assertEqual(len(result['posts']), 1)
        self.assertEqual(result['posts'][0]['id'], '4')
        self.assertEqual(result['posts'][0]['attachments'], ['3/99'])
        self.assertEqual(result['posts'][0]['reactions'][0]['count'], 7)
        self.assertNotIn('author_id', result['posts'][0])
        self.assertNotIn('private-user', str(result))


if __name__ == '__main__':
    unittest.main()
