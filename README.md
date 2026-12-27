# FactoryMind 0.5.0 · Predictive maintenance research lab

Upgrade a clean v0.4.0 checkout with the patch, keep the existing database and .env, then run `docker compose up -d --build api`. Run `docker compose exec -T api python -m unittest -v` and `py infra/smoke.py`. Open http://127.0.0.1:8002 and sign in as Super Admin.

## Reproduce an experiment

1. Open Research lab. Start with seed 42 and Train models. This trains both datasets locally on CPU. The Factory Manager can inspect and export results. Training is restricted to Super Admin and audited.
2. Switch classifier rows to inspect ROC, the confusion matrix and live estimates. Pick M-007 and compare with M-001. The sensor sample comes from the selected active machine on each refreshed frame. Inactive machines and stale feeds pause scoring.
3. Select UCI to evaluate current cooler condition separately. CSV downloads include the split (test=1). Use only the three sensor columns as inputs. Unit, cycle, target, split and remaining hours are excluded from training.
4. Use another seed to create an immutable run. Select an older run to replay it. The database stores the v1 recipe seed, actor, timestamp and measurements. Models are cached in memory and refit from the recipe after restart or eviction. Preserve the project revision and environment for reproducibility. No model binaries are uploaded or deployed. Use the supplied single-worker server.

## What the numbers mean

- The twin generator simulates 240 independent lifetimes with 24 observations at four-hour intervals before failure. It uses a random per-machine wear rate, load and noisy measurements. The first 180 machines train the models. The final 60 are held out. Changing the seed generates another population. No observed factory failures are included.
- The binary event is failure within 24 simulated hours. Classifiers use a fixed 0.5 threshold. False alarms count positive readings outside that window. Warning time uses the earliest positive inside it, with zero for missed events. Earlier false alarms never earn lead time. The 12-hour count measures how many failures received at least that much warning. Scores within a lifetime are correlated.
- Random Forest regression estimates remaining life within the 4–96 hour training range. Isolation Forest uses training rows outside the failure window with 3% contamination. The simulator has smoother sensor traces and no physical time-to-failure clock. Estimates are illustrative. Floor alerts and baseline probabilities remain separate.
- The live explanation enumerates all eight feature coalitions to compute interventional SHAP in probability units over 48 training background rows. Baseline plus contributions equals predicted probability. Correlated sensors complicate attribution. The largest contribution selects a review template for anomalies or elevated risk. These suggestions do not establish cause or initiate maintenance.
- Real measurements come from Helwig, Pignanelli and Schütze (2015), [Condition monitoring of hydraulic systems](https://doi.org/10.24432/C5CW21), UCI, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The included api/rig.csv averages TS1, VS1 and FS1 per cycle and binarizes profile column 1 at 3% cooler condition. Regenerate with `python infra/prepare_rig.py path/to/original.zip`. Retain this attribution with exported derivatives.
- The rig benchmark holds out approximately the last fifth of each contiguous cooler grade block. It includes transition cycles. Adjacent cycles and shared operating conditions can inflate accuracy. The fixed test split repeats across seeds. This measures diagnosis on one rig, with no future-failure or remaining-life labels. For a forecasting study, validate on separate time-stamped run-to-failure assets with full follow-up and a locked test cohort.

## Earlier setup and workflows


Local industrial digital twin with simulated equipment. Keep the application on loopback. No physical devices or external identity provider are required.

## Phase 04 upgrade from 0.3.1

Before switching branches, check that the 0.3.1 dashboard opens, the sidebar and role restrictions work, and the Phase 03.1 tests and smoke check pass. Keep your current database volume and .env. Apply the Phase 04 patch on a clean branch based on 0.3.1. Rebuild the API including its bundled UI.

```powershell
docker compose up -d --build api
py infra/smoke.py
docker compose exec api python -m unittest -v
```

Sign in again at http://127.0.0.1:8002. No new administrator is required. For the optional local Python setup run npm ci and npm run build under web before restarting the API. Local SQLite and Docker PostgreSQL are separate installations.

### Migration and persistence

The first API startup creates fm_assets, fm_lines, fm_service, fm_events and fm_registry_version in one transaction. It seeds the original 50 simulator records with placeholder manufacturer, model and serial values. Replace these from the real nameplate before using records as inventory. Existing appointments are copied once from the PostgreSQL jobs table or local orders.sqlite. Local registry data now lives in identity.sqlite. The original jobs remain untouched. A downgrade shows the old appointments and cannot display new service records. Keep a backup before downgrading.

### Acceptance walkthrough

1. In Machines, search M-007 and open its details. Inspect its readings and chart. Choose View in twin, then Asset record to return. A Viewer has current readings only.
2. A Factory Manager or Super Admin can create a line, rename it in Line map, register a machine and edit its line assignment. Serial numbers are unique after conversion to uppercase. IDs stay fixed. Refresh the registry after another user changes it.
3. Move the new machine from Planned to Active with a reason. Record service with an engineer account. Complete the appointment with work notes, then reload to check the timeline. History includes rescheduling, cancellation and completion. Only roles with maintenance access see service details and actor names.
4. Save the QR image. In Machines select Scan QR and upload a PNG or JPEG photo or the downloaded PNG. Decoding happens in the browser. Labels encode a plant-scoped ID such as FM:PLANT01:M-007. They contain no URL, credentials or sensor values. A copied label is not evidence of authenticity.
5. Try retirement only with a disposable example. Close existing service first. Retirement permanently locks the record. Active, Maintenance and Offline can transition among each other. Administrative changes never stop a simulator channel or command hardware.

### Simulator boundaries

M-001 through M-050 have fixed physical slots and sensor channels. The logical line map includes every machine. New records remain Unlinked, including after activation. Reassigning a line updates the machine metadata and logical map without physically moving a mesh. Health is withheld for missing telemetry, inactive stages or unlinked equipment.

The demo health score is the lower of two linearly interpolated sensor scores, rounded to an integer. Temperature anchors are 55, 75 and 85 °C. Vibration anchors are 2, 4 and 6 mm/s. The corresponding scores are 100, 70 and 35. The final slope continues to zero. These arbitrary scores are separate from the synthetic 24-hour prediction. Do not use them for real maintenance decisions.

## Phase 03.1 upgrade

On an existing Phase 03 installation run `docker compose up -d --build api`. Keep the existing database, .env and volumes. Sign in using your existing account. The API adds the current permission map to the administrator response. No schema migration or new admin account is required.

- Collapse the desktop navigation with the panel button. Narrow screens use a menu. Escape closes the menu or expanded floor.
- Select a machine, then use Focus selection, zoom controls and Reset view. The 2D grid also works without WebGL.
- Open Notifications to filter current machine alerts. Reading a notification leaves the equipment condition unchanged. Read flags are local to this page and clear on reload, sign-out, a severity change or resolution.
- Operators and higher can switch sensor metrics and inspect samples with a pointer or the arrow keys. Sample order follows received frames. Managers and administrators can compare classifier results in Research lab.
- Administration includes account search, status filters, pagination, confirmation dialogs and the last 100 audit events. The Permissions tab highlights a role using the live API policy. Change role assignments under People. The policy itself is read-only.
- My account shows your role, active devices, session expiry and password controls.

### Verification

Run `docker compose exec api python -m unittest -v` and `py infra/smoke.py`. Check one restricted account and one administrator. If the old UI is cached, reload the tab with Ctrl+F5.

## Upgrade from Phase 02

Keep the current .env and Docker volumes. From the repository root run:

```powershell
docker compose up -d --build
docker compose exec api python -m api.identity
py infra/smoke.py
```

The second command is interactive. Choose a username (3–40 letters, digits, underscores, dots or hyphens) and a unique password (12–128 characters). Input is hidden while typing the password. This command creates only the first Super Admin. Sign in at http://127.0.0.1:8002. Do not send passwords, tokens or .env contents to anyone.

The API initializes fm_users, fm_sessions and fm_audit on startup in the existing database. Existing service jobs and telemetry remain in place. A new installation needs the .env setup below before starting Docker. For local SQLite development, rebuild the UI with npm ci and npm run build in web, install requirements, then run .venv\\Scripts\\python.exe -m api.identity from the root. Local users are stored separately in identity.sqlite.

## Acceptance walkthrough

1. Sign in as the administrator. In a private window, request an account with a different username.
2. Open Administration and choose reload. Assign Viewer and approve. Sign in with the second account. Check that the floor is visible and the Maintenance and Research lab tabs are absent.
3. Change the account to Maintenance Engineer and save. The old session loses access on the next API request. Sign in again and schedule a service. Verify the audit log as administrator.
4. Open the account button to inspect sessions, revoke another browser or change your password. A password change ends all sessions. Keep access to the first admin account. No email recovery system is installed.

| Role | Capabilities |
|---|---|
| Viewer | Current machine readings, alerts and 3D floor |
| Operator | Viewer plus rolling sensor trends and the power cost calculator |
| Maintenance Engineer | Operator plus service scheduling and cancellation |
| Factory Manager | Engineer plus Research lab analytics, registry edits and line management |
| Super Admin | Manager plus approvals, role changes, disabling accounts, revocation and audit review |

All roles can manage their own sessions and password. Users cannot grant themselves access. Access changes invalidate existing sessions. The admin feed displays the last 100 events. The audit table retains older events.

## Developer notes

Write requests require X-FactoryMind: 1. The browser keeps the ten-minute JWT in memory and sends it as a Bearer token. The API rechecks session and role on each request. The rotating refresh credential uses an HttpOnly SameSite=Strict cookie scoped to /api/auth. Sessions have a fixed seven-day lifetime. The database stores refresh digests and Argon2id password hashes. A process-local signing key is regenerated at startup. Run a single API process. A reload or expired access token uses the refresh cookie. The public /health route returns simulation status and frame metadata for the smoke test. The protected /api/floor URL requires a Bearer token even when opened in a signed-in browser.

This is a local development configuration. Before network deployment, configure HTTPS and FM_HTTPS=1 in the API container, managed signing keys, independent rate limits, a recovery process, separate database privileges, authenticated MQTT and audit retention. The demo uses shared request limits and allows local HTTP cookies.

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

PostgreSQL and local SQLite do not synchronize with each other. The telemetry hypertable uses hourly chunks and a one-day retention policy. Initialization SQL only runs with a fresh database volume. Stop with docker compose down to keep data. To diagnose startup or test recovery:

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
- Open Schedule service, choose a UTC date, and save. Reload and check Maintenance. Edit or cancel the visit. The registry stores one upcoming service per machine in fm_service. A visit does not change simulated wear.
- Change the example electricity tariff to estimate hourly electricity expense at constant current power. This excludes demand charges, downtime and labor.
- Open Research lab. Explain why fewer false positives or missed failures might matter more than total accuracy.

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

## Legacy floor baseline

api/model.py uses seeds 42 and 43 for distinct synthetic training and test populations (6,000 and 2,000). A hidden wear variable, load and future shock generate the binary outcome. Temperature, vibration and power are noisy predictors. The 24h horizon is a hypothetical label, not a measured elapsed time. The smoother floor generator differs from the experiment. No real failure events are observed. Logistic regression is the preselected display baseline. Both models refit at startup.

Accuracy counts all correct classifications. F1 balances precision and recall at threshold 0.5. Average precision measures ranking across thresholds. Lower Brier scores indicate smaller squared probability errors. Report all four. Never present these scores as evidence of industrial accuracy.

## Next milestones and acceptance checks

2. Add WebSocket updates, stale-device states and an event history. Inject a fault into one machine and verify alert creation, acknowledgment and recovery without affecting adjacent machines.
3. Obtain licensed timestamped sensor and failure records. Define failures in the next 24 hours, exclude incomplete follow-up, split chronologically and by machine, and keep overlapping windows apart. Fit preprocessing only on training data. Tune thresholds and calibration on validation data. Compare a constant baseline, rules, logistic regression and random forest on an untouched test set. Report recall, precision, PR curves, Brier score, lead time, false alarms per machine-day and machine-level bootstrap intervals.
4. Add technician roles, work-order history, audit logs, downtime costs and human review of any generated maintenance advice. Before AWS deployment, implement authentication, authorization, TLS, secret management, backups, monitoring and budget limits.
