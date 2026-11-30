# Team CGX — Intelligent Predictive Maintenance Platform

React + TypeScript + Tailwind + shadcn-style UI + Lucide + Recharts. One unified intelligence engine, three role experiences (Senior, C-Level, Technician).

**All data is simulated.** Predictions, calls and financial figures are labelled and are not verified SKF data. The role switcher is a demo tool, not authentication.

## Run

```bash
npm install
npm run dev        # development
npm run build      # typecheck + production build into dist/
npm start          # serves dist/ (Databricks Apps entry, honours DATABRICKS_APP_PORT / PORT)
```

## Demo (bottom-left "Demo mode")
- **Auto: yellow** — degradation → yellow alert → windows → approval → dispatch → completion → executive financials.
- **Auto: red** — red alert → emergency call (first candidate declines, second accepts) → completion.
- Manual steps cover every control in the brief. "No reply" escalates to the senior and stops automated dispatch.
- "Simulate offline" demonstrates offline/error states. Realised vs projected finance updates on completion.

## Architecture
- `src/engine/*` — mock **unified engine** (telemetry, RUL, windows, safety checks, technician ranking, assistant, finance). No business logic lives in components.
- `src/services/api.ts` — the only seam to replace: each function maps to an engine endpoint (`/api/engine/...`, Databricks Model Serving / Jobs / Agent).
- `src/store/useStore.ts` — shared zustand state; all three roles read one snapshot.
- Safety rules: windows are never "safe" — only "constraints met · clearance pending"; emergency overrides optimisation; start-work is locked until the technician confirms the checklist.

## Databricks Apps
`app.yaml` + `server.mjs` (static server, `/healthz`). No external infrastructure; the map is a local SVG. Inter is loaded from Google Fonts — self-host it if the workspace blocks external fonts (falls back to system UI fonts).

### Diggibyte warehouse readings

In Predictive maintenance, **Load latest 20** reads the configured signal source through the Node server. The fleet model still uses simulation. Run the production build with `npm run build && npm start` (Node 20+). Static hosting alone cannot serve the warehouse endpoint.

Databricks Apps supplies the service principal via `DATABRICKS_CLIENT_ID` and `DATABRICKS_CLIENT_SECRET`. Set server environment variables `DATABRICKS_SQL_WAREHOUSE_ID` and `FOREWIND_SIGNAL_TABLE` (catalog.schema.table or view). Map four existing columns through `FOREWIND_COLUMN_TIME`, `FOREWIND_COLUMN_TURBINE`, `FOREWIND_COLUMN_SIGNAL`, and `FOREWIND_COLUMN_VALUE`. Use a timestamp column for ordering. For wide-format measurements a team view can present one signal per row. All viewers who can reach this server endpoint can see the selected readings: configure only a dataset approved for that audience. The server uses the [Statement Execution API](https://docs.databricks.com/aws/en/dev-tools/sql-execution-tutorial) at diggibyte.databricks.com. The warehouse identity needs read access to the source and permission to use the warehouse.

### Historical training and forecast weather

Open **Predictive maintenance → Historical wind-to-power training** and choose CARE, Kelmarsh, Penmanshiel or La Haute Borne. Each selection fits a fresh power baseline to the chosen turbine. The bundled windows, import command and dataset credits are documented in [training sources](public/training/SOURCES.md).

**Maintenance optimisation → Thornton Bank** fetches current 10 m forecast winds from MET Norway through the Node server. Start the production build with `npm run build && npm start`. The server needs outbound HTTPS to api.met.no. Historical samples also work when the weather provider is unavailable.

### Explain a CARE alert in the browser

Use the current reading to create a request. Forewind's Node server uses MiraConnect to reach the hub.

```js
import { createAlertExplanation } from "/explain-alert.js";

const explain = createAlertExplanation({
  dataset: "CARE to Compare v6", turbine_id: 10, event_id: 40,
  timestamp: "2022-12-25T11:50:00", alert: "Generator bearing heat above ambient",
  heat_above_ambient_c: 59, threshold_c: 56,
});
const job = await explain();
if (job.status === "done") console.log(job.text);
```

After a timeout or connection error, call the same `explain()` again to resume. A confirmed `failed` job can be rerun by creating a new request.

For the contest install, run `npm run seed:hub` as the Forewind service user.
It seeds the two codegeex.dev URLs in `$XDG_CONFIG_HOME/forewind/hub.env`
(default `~/.config/forewind/hub.env`) and preserves an existing file.
Load that file into the Node service environment and supply `MIRA_TOKEN` from
the service's secret configuration. The browser needs no configuration.

### Explain the simulated maintenance plan

In **Simulated fleet → Maintenance optimisation**, raise a yellow alert, then click
**Why this maintenance window?**. The app sends the nine candidate slots to the
hub using action `maintenance_window`. A sink advertising this action can call
`scripts/maintenance_window.py::explain_window(args)` and return its result.
The rule compares eligible slots by lost revenue, then by safety margin.
The explanation includes the chosen UTC interval and compares alternatives.
If every slot fails a check, it reports that there is no eligible window.

### General assistant for historical data

Open **Assistant** in dataset replay. In the simulated chat or Ask AI drawer, choose **Ask about recorded data**. Select an archive, one or more turbines and inclusive calendar dates. The initial selection follows the current historical track where available. Each question retains its selection. CARE event 40 alert rows are available separately from CARE's historical training measurements. All sources are public, bundled samples. CARE uses its anonymized dataset clock; the other date filters use UTC.

The server sends MiraConnect action `wind_question` with the question, dataset version, turbine IDs, dates and an absolute `data_url`. The default public origin is `https://forewind.codegeex.dev`; set `WINDAPP_PUBLIC_ORIGIN` on other deployments. The existing server-side MiraConnect settings are required. An eligible sink must advertise this action and be able to read the WindApp URL. The agent skill is a separate integration.

`GET /api/assistant/datasets` lists available samples and turbine coverage. The job URL calls `GET /api/assistant/readings` with a signed, read-only ticket valid for ten minutes from question creation (queue time included). The worker may narrow the turbine list or change dates within the granted interval. Each response includes the archive version, time convention, per-turbine column names, source timestamps, row values, matching row count and `next_offset`. To continue, replace the URL's `offset` with that value; null ends pagination. Empty selections return zero matching rows. Keep signed URLs out of chat replies and redact their query strings in deployment access logs.

In the general assistant, **Force AI evaluation** is initially unchecked. Checking it sends new questions exclusively as `wind_question_ai`. Register this action only on agent-backed sinks. The rule worker claims `wind_question` and cannot receive a forced question through this route. With no matching agent the job waits under the hub's queue policy; the app never retries it as a rule-based question. Archive questions include the same scoped data URL. In simulated conversations the agent receives a labelled snapshot of the focused simulated turbine.

### CSV downloads for SQL import

[CSV directory](data/csv) contains all five bundled replay extracts. Start with
[datasets.csv](data/csv/datasets.csv) for versions, row counts, source clocks
and timestamp column names. Each dataset CSV has one row per turbine and source
timestamp, the original measurement headers, and an added `turbine_id`.
Read turbine IDs as strings. Treat empty measurement cells as null. CARE uses
its anonymized dataset clock. The four compact training series are also
available in [training](data/csv/training), with power on the source scale.
These files cover the demo extracts. The complete upstream archives, credits
and per-source licences are linked in [training sources](public/training/SOURCES.md).
Regenerate with `python3 scripts/export_csv.py` from the repository root.

For the two-table SKF import use [forewind_datasets.csv](data/csv/skf/forewind_datasets.csv)
and [forewind_readings.csv](data/csv/skf/forewind_readings.csv). Join on `dataset_id`.
Read turbine IDs and values as strings on ingestion to preserve mixed source types;
an empty value denotes a missing reading. Each non-key source column becomes one
metric row, including empty cells. The catalog counts both original timestamp
records and resulting metric rows. Compact training series have separate IDs, so
overlapping replay dates remain distinguishable. Use the catalog clock before
interpreting timestamps. The simulator generates its fleet/history at runtime;
the branch contains no separate frozen simulation readings file.
Regenerate the per-source files first, then run `python3 scripts/export_skf.py`.
