import time
import unittest
from .telemetry import parse, sample


class ContractTests(unittest.TestCase):
    def setUp(self):
        self.event = sample(7, int(time.time() // 2))

    def test_roundtrip(self):
        self.assertEqual(
            parse(self.event.topic, self.event.model_dump_json()), self.event
        )

    def test_topic(self):
        with self.assertRaises(ValueError):
            parse(self.event.topic.replace("007", "009"), self.event.model_dump_json())

    def test_invalid_values(self):
        for field, value in [
            ("temperature_c", 999),
            ("power_kw", -1),
            ("version", 2),
            ("event_id", "bad"),
            ("timestamp", "bad"),
            ("machine", 51),
        ]:
            with self.subTest(field=field), self.assertRaises(ValueError):
                parse(
                    self.event.topic,
                    self.event.model_copy(update={field: value}).model_dump_json(),
                )
