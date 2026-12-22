CREATE EXTENSION IF NOT EXISTS timescaledb;
SELECT create_hypertable('telemetry','observed_at',
    chunk_time_interval => INTERVAL '1 hour', if_not_exists => TRUE);
SELECT add_retention_policy('telemetry', INTERVAL '1 day', if_not_exists => TRUE);
