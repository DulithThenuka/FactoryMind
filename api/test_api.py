import unittest
import tempfile
from pathlib import Path
from fastapi.testclient import TestClient
from . import main


class Tests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(setattr, main, 'db', main.db)
        main.db = Path(tmp.name) / 'test.db'
        self.client = TestClient(main.app)

    def test_floor(self):
        rows = self.client.get('/api/floor').json()['machines']
        self.assertEqual(len(rows), 50)
        for row in rows:
            self.assertEqual(row['values'], row['history'][-1])
            self.assertTrue(0 <= row['risk'] <= 100)

    def test_limits(self):
        self.assertEqual(main.status(85, 0, 3), 'Critical')
        self.assertEqual(main.status(70, 4, 3), 'Warning')

    def test_orders(self):
        data = dict(machine=7, due='2099-10-01', task='Routine service')
        url = '/api/orders'
        self.assertEqual(self.client.put(url, json=data).json(), [data])
        self.assertEqual(self.client.put(url, json=dict(data, machine=51)).status_code, 422)
        self.assertEqual(self.client.delete(url+'/7').json(), [])
