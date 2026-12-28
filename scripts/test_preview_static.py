import http.client
from http.server import ThreadingHTTPServer
from pathlib import Path
import sys
import threading
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from preview_static import StaticHandler


class PreviewTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), StaticHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def request(self, method, path, body=None):
        connection = http.client.HTTPConnection('127.0.0.1', self.server.server_port)
        connection.request(method, path, body=body)
        response = connection.getresponse()
        status = response.status
        response.read()
        connection.close()
        return status

    def test_site_is_readable(self):
        self.assertEqual(self.request('GET', '/'), 200)
        self.assertEqual(self.request('GET', '/mapartist-preview.html'), 200)
        self.assertEqual(self.request('HEAD', '/assets/background.png'), 200)
        self.assertEqual(self.request('HEAD', '/assets/tnttrivia/js/renderer.js'), 200)
        self.assertEqual(self.request('HEAD', '/assets/tnttrivia/assets/sfx/fuse.ogg'), 200)

    def test_private_files_and_old_api_are_not_served(self):
        self.assertEqual(self.request('GET', '/archive-bot/mapartist-archive-token.sh'), 404)
        self.assertEqual(self.request('GET', '/%2eenv'), 404)
        self.assertEqual(self.request('GET', '/api/city-boundary?id=berlin-de'), 404)
        self.assertEqual(self.request('POST', '/api/appeal', '{}'), 501)
        self.assertEqual(self.request('POST', '/api/share', '{}'), 501)


if __name__ == '__main__':
    unittest.main()
