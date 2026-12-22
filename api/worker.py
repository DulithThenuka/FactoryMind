"""Run as python -m api.worker publish or consume."""

import logging
import os
import sys
import threading
import time

from paho.mqtt import client as mqtt
import psycopg
from .telemetry import DSN, TOPIC, insert, parse, sample

HOST = os.getenv("MQTT_HOST", "127.0.0.1")


def publish():
    ready = threading.Event()
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="fm-simulator")
    client.on_connect = lambda c, u, f, rc, p: (
        ready.set() if not rc.is_failure else None
    )
    client.on_disconnect = lambda *args: ready.clear()
    client.connect_async(HOST)
    client.loop_start()
    last = -1
    while ready.wait():
        tick = int(time.time() // 2)
        if tick != last:
            for machine in range(1, 51):
                event = sample(machine, tick)
                client.publish(event.topic, event.model_dump_json(), qos=1)
            last = tick
        time.sleep(0.1)


def consume():
    if not DSN:
        raise RuntimeError("FACTORY_DSN is required")
    client = mqtt.Client(
        mqtt.CallbackAPIVersion.VERSION2,
        client_id="fm-ingestor",
        clean_session=False,
        manual_ack=True,
    )

    def subscribe(c, userdata, flags, rc, props):
        if not rc.is_failure:
            c.subscribe(TOPIC, qos=1)

    def receive(c, con, message):
        try:
            event = parse(message.topic, message.payload)
        except ValueError:
            logging.warning("Rejected invalid telemetry")
        else:
            # Commit before ACK. A DB error exits the worker for Compose to restart.
            with con.transaction():
                insert(con, event)
        c.ack(message.mid, message.qos)

    with psycopg.connect(DSN, autocommit=True) as con:
        client.user_data_set(con)
        client.on_connect = subscribe
        client.on_message = receive
        client.connect_async(HOST)
        client.loop_forever(retry_first_connection=True)


if __name__ == "__main__":
    {"publish": publish, "consume": consume}[sys.argv[1]]()
