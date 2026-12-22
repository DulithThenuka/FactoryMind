CREATE TABLE IF NOT EXISTS telemetry (
    observed_at timestamptz NOT NULL,
    machine smallint NOT NULL CHECK (machine BETWEEN 1 AND 50),
    temperature_c real NOT NULL,
    vibration_mm_s real NOT NULL,
    power_kw real NOT NULL,
    PRIMARY KEY (observed_at, machine)
);
CREATE TABLE IF NOT EXISTS jobs (
    machine smallint PRIMARY KEY CHECK (machine BETWEEN 1 AND 50),
    due date NOT NULL,
    task text NOT NULL
);
