# FactoryMind 0.2.0

Local industrial digital twin prototype. All machines and outcomes are simulated.
No account, cloud resources, physical sensors or paid services required.
Keep the server on loopback. There is no authentication or industrial control interface.

## Phase 02 — MQTT and TimescaleDB

Use Docker Desktop with Linux containers and Compose v2. In PowerShell at the repository root:

```powershell
if (!(Test-Path .env)) {
  "POSTGRES_PASSWORD=$([guid]::NewGuid().ToString('N'))" | Set-Content -Encoding ascii .env
}
docker compose up -d --build
docker compose ps
py infra/smoke.py
```

Open http://127.0.0.1:8002 and look for MQTT simulator online. Only the API/UI port is published. Keep .env private and retain it with the database volume. The local anonymous broker and single database role are for isolated development. The Timescale image tracks latest-pg16. Pin a verified digest before deployment.

The publisher emits 50 QoS 1 JSON messages per two seconds. The consumer validates the topic (for example factory/01/machines/007/telemetry), schema, deterministic event ID, UTC timestamp, ranges and sequence. The sequence counts two-second Unix slots. Units are encoded in field names. A unique time/machine key ignores replays. The consumer acknowledges accepted messages after commit. Complete 50-machine frames feed the same UI and ML baseline. A missing device blocks the whole frame. If the latest complete frame exceeds ten seconds, the API responds 503 and the UI flags stale data. No offline backfill is guaranteed.

PostgreSQL holds service jobs separately from local SQLite. No automatic migration. The telemetry hypertable uses hourly chunks and a one-day retention policy. Initialization SQL only runs with a fresh database volume. Stop with docker compose down to keep data. To diagnose startup or test recovery:

```powershell
docker compose logs --tail 40 database consumer broker
docker compose exec database psql -U factorymind -d factorymind -c "SELECT hypertable_name FROM timescaledb_information.hypertables"
docker compose restart broker
py infra/smoke.py
```

The GitHub Actions integration job verifies two advancing MQTT frames and the hypertable. Wait for both jobs to pass before merging. Browser requests still poll every two seconds.

## Optional local simulation on Windows

1. Extract the ZIP completely into a writable folder. Install 64-bit Python 3.12 or 3.13 with the py launcher. Verify with `py -0p`.
2. Double-click Start.cmd. The first run downloads Python dependencies into .venv. Source checkouts need Node.js 24 and npm to build the UI.
3. Wait for “Application startup complete”. Open http://127.0.0.1:8000 in Chrome or Edge. API documentation is at /docs. Keep the terminal open. Stop with Ctrl+C.
4. If 8000 is occupied, run `.\.venv\Scripts\python.exe -m uvicorn api.main:app --port 8010` and use that port in the browser.

## Demo walkthrough

- Start with M-007. Compare its vibration with M-001 using the machine selector. Drag to orbit, scroll to zoom, right-drag to pan. Reset restores the camera. Click the 3D view button to switch to a numbered map. WebGL unavailable? The map opens automatically.
- Open Schedule service, choose a UTC date, and save. Reload and check Maintenance. Edit or cancel the visit. SQLite stores one upcoming service per machine in orders.sqlite. A visit does not change simulated wear.
- Change the example electricity tariff to estimate hourly electricity expense at constant current power. This excludes demand charges, downtime and labor.
- Open Model lab. Explain why fewer false positives or missed failures might matter more than total accuracy.

## Local fallback architecture

React + TypeScript + Three.js → same-origin FastAPI → in-process simulator, scikit-learn and SQLite.
GET /api/floor reconstructs 30 two-second samples per machine from the server clock. Browser polling pauses between responses. History is generated on demand, not persisted. PUT /api/orders replaces the next appointment. DELETE /api/orders/{machine} cancels it.

Warnings start at 75 °C or 4 mm/s. Critical starts at 85 °C or 6 mm/s. These are arbitrary demo thresholds. Suggestions use a vibration-first rule. Never use this demo to make real service or safety decisions.

## Development

Open the extracted FactoryMind directory in VS Code. Start the API with Start.cmd. For hot reload, run the following in a second PowerShell terminal with Node 24 installed.

```powershell
cd web
npm ci
npm run dev
```

Use the Vite URL during development. Its proxy targets port 8000. Run npm run build inside web to refresh the UI served by FastAPI. From the project root run:

```powershell
.\.venv\Scripts\python.exe -m unittest -v
.\.venv\Scripts\python.exe -m api.model
```

GitHub Actions runs unit tests, builds the UI and tests the Docker stack.

For Linux or macOS with Python 3.12 after running npm ci and npm run build in web:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m uvicorn api.main:app
```

## Research protocol

api/model.py uses seeds 42 and 43 for distinct synthetic training and test populations (6,000 and 2,000). A hidden wear variable, load and future shock generate the binary outcome. Temperature, vibration and power are noisy predictors. The 24h horizon is a hypothetical label, not a measured elapsed time. The smoother floor generator differs from the experiment. No real failure events are observed. Logistic regression is the preselected display baseline. Both models refit at startup.

Accuracy counts all correct classifications. F1 balances precision and recall at threshold 0.5. Average precision measures ranking across thresholds. Lower Brier scores indicate smaller squared probability errors. Report all four. Never present these scores as evidence of industrial accuracy.

## Next milestones and acceptance checks

2. Add WebSocket updates, stale-device states and an event history. Inject a fault into one machine and verify alert creation, acknowledgment and recovery without affecting adjacent machines.
3. Obtain licensed timestamped sensor and failure records. Define failures in the next 24 hours, exclude incomplete follow-up, split chronologically and by machine, and keep overlapping windows apart. Fit preprocessing only on training data. Tune thresholds and calibration on validation data. Compare a constant baseline, rules, logistic regression and random forest on an untouched test set. Report recall, precision, PR curves, Brier score, lead time, false alarms per machine-day and machine-level bootstrap intervals.
4. Add technician roles, work-order history, audit logs, downtime costs and human review of any generated maintenance advice. Before AWS deployment, implement authentication, authorization, TLS, secret management, backups, monitoring and budget limits.
