# FactoryMind 0.1.0

Local industrial digital twin prototype. All machines and outcomes are simulated.
No account, cloud resources, physical sensors or paid services required.
Keep the server on loopback. There is no authentication or industrial control interface.

## Run on Windows

1. Extract the ZIP completely into a writable folder. Install 64-bit Python 3.12 or 3.13 with the py launcher. Verify with `py -0p`.
2. Double-click Start.cmd. The first run downloads Python dependencies into .venv. The ZIP includes the compiled UI. A fresh Git checkout also needs Node.js 24 and npm to build it.
3. Wait for “Application startup complete”. Open http://127.0.0.1:8000 in Chrome or Edge. API documentation is at /docs. Keep the terminal open. Stop with Ctrl+C.
4. If 8000 is occupied, run `.\.venv\Scripts\python.exe -m uvicorn api.main:app --port 8010` and use that port in the browser.

## Demo walkthrough

- Start with M-007. Compare its vibration with M-001 using the machine selector. Drag to orbit, scroll to zoom, right-drag to pan. Reset restores the camera. Click the 3D view button to switch to a numbered map. WebGL unavailable? The map opens automatically.
- Open Schedule service, choose a UTC date, and save. Reload and check Maintenance. Edit or cancel the visit. SQLite stores one upcoming service per machine in orders.sqlite. A visit does not change simulated wear.
- Change the example electricity tariff to estimate hourly electricity expense at constant current power. This excludes demand charges, downtime and labor.
- Open Model lab. Explain why fewer false positives or missed failures might matter more than total accuracy.

## Architecture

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
git init -b main
git add .
git status
git commit -m "feat: add simulated factory twin and maintenance baseline"
git switch -c feature/telemetry-ingestion
```

Review staged files before committing. The included GitHub Actions workflow tests Python and compiles the UI on pushes and pull requests. No remote is configured.

For Linux or macOS with Python 3.12 and the included build:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m uvicorn api.main:app
```

## Research protocol

api/model.py uses seeds 42 and 43 for distinct synthetic training and test populations (6,000 and 2,000). A hidden wear variable, load and future shock generate the binary outcome. Temperature, vibration and power are noisy predictors. The 24h horizon is a hypothetical label, not a measured elapsed time. The smoother floor generator differs from the experiment. No real failure events are observed. Logistic regression is the preselected display baseline. Both models refit at startup.

Accuracy counts all correct classifications. F1 balances precision and recall at threshold 0.5. Average precision measures ranking across thresholds. Lower Brier scores indicate smaller squared probability errors. Report all four. Never present these scores as evidence of industrial accuracy.

## Next milestones and acceptance checks

1. Split the simulator into an MQTT publisher and subscriber. Use factory/01/machines/007/telemetry with event ID, UTC timestamp, sequence, units and schema version. Validate payloads. Add PostgreSQL with TimescaleDB and unique event handling. Replay duplicates and restart the broker to verify recovery. Use Docker Compose for the broker and database.
2. Add WebSocket updates, stale-device states and an event history. Inject a fault into one machine and verify alert creation, acknowledgment and recovery without affecting adjacent machines.
3. Obtain licensed timestamped sensor and failure records. Define failures in the next 24 hours, exclude incomplete follow-up, split chronologically and by machine, and keep overlapping windows apart. Fit preprocessing only on training data. Tune thresholds and calibration on validation data. Compare a constant baseline, rules, logistic regression and random forest on an untouched test set. Report recall, precision, PR curves, Brier score, lead time, false alarms per machine-day and machine-level bootstrap intervals.
4. Add technician roles, work-order history, audit logs, downtime costs and human review of any generated maintenance advice. Before AWS deployment, implement authentication, authorization, TLS, secret management, backups, monitoring and budget limits.
