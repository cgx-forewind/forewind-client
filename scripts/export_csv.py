"""Export the five bundled Forewind datasets for loading into SQL."""
import csv
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/csv"
IDS = ("care", "kelmarsh", "penmanshiel", "la-haute-borne", "care-event40")


def write_csv(name, columns, rows):
    path = OUT / name
    path.parent.mkdir(parents=True, exist_ok=True)
    if len(set(columns)) != len(columns):
        raise ValueError(f"Duplicate headers in {name}")
    with path.open("w", newline="", encoding="utf-8") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(columns)
        for row in rows:
            if len(row) != len(columns):
                raise ValueError(f"Wrong row width in {name}")
            writer.writerow(row)


def main():
    catalog = []
    for dataset in IDS:
        event = dataset == "care-event40"
        source = (ROOT / "public/care/event40.json" if event else
                  ROOT / f"public/training/metrics/{dataset}.json")
        raw = source.read_bytes()
        data = json.loads(raw)
        version = hashlib.sha256(raw).hexdigest()[:20]
        if event:
            columns = ["time_stamp", "heat_above_ambient_c", "threshold_c", "case_id"]
            groups = {"10": {"columns": columns, "rows": data["rows"]}}
            time_column = "time_stamp"
        else:
            groups = data["turbines"]
            columns = next(iter(groups.values()))["columns"]
            time_column = data["timeColumn"]
            sample = json.loads((ROOT / f"public/training/{dataset}.json").read_bytes())
            write_csv(f"training/{dataset}.csv",
                      ["turbine_id", "timestamp", "wind_speed_m_s", "active_power_source_scale"],
                      ([sample["turbine"], *row] for row in sample["rows"]))
        rows = []
        for turbine, group in groups.items():
            if group["columns"] != columns:
                raise ValueError(f"Column mismatch in {dataset}/{turbine}")
            index = columns.index(time_column)
            # Same timestamp precedence and ordering as assistant-data.mjs.
            by_stamp = {r[index]: r for r in group["rows"] + group.get("trainingRows", [])}
            rows.extend([turbine, *by_stamp[stamp]] for stamp in sorted(by_stamp))
        write_csv(f"{dataset}.csv", ["turbine_id", *columns], rows)
        clock = "CARE anonymized dataset clock" if dataset.startswith("care") else "UTC"
        catalog.append([dataset, version, time_column, clock, len(groups), len(rows),
                        source.relative_to(ROOT).as_posix()])
    write_csv("datasets.csv", ["dataset_id", "version", "time_column", "clock",
                               "turbines", "rows", "source_json"], catalog)


if __name__ == "__main__":
    main()
