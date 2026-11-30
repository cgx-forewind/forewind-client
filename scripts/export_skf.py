"""Combine the versioned Forewind extracts into two SQL-importable CSVs."""
import csv
import hashlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data/csv"
OUT = DATA / "skf"


def main():
    OUT.mkdir(exist_ok=True)
    with (DATA / "datasets.csv").open(encoding="utf-8", newline="") as stream:
        archives = list(csv.DictReader(stream))
    with (OUT / "forewind_datasets.csv").open("w", encoding="utf-8", newline="") as meta, (
        OUT / "forewind_readings.csv"
    ).open("w", encoding="utf-8", newline="") as measurements:
        catalog = csv.writer(meta, lineterminator="\n")
        readings = csv.writer(measurements, lineterminator="\n")
        catalog.writerow(["dataset_id", "series_kind", "version", "clock", "source_json",
                          "turbines", "source_rows", "reading_rows"])
        readings.writerow(["dataset_id", "turbine_id", "source_timestamp", "metric", "value"])
        for entry in archives:
            name = entry["dataset_id"]
            for kind in ["replay", "training"]:
                if kind == "training" and name == "care-event40":
                    continue
                training = kind == "training"
                dataset = f"{name}-training" if training else name
                file = DATA / ("training" if training else "") / f"{name}.csv"
                source = f"public/training/{name}.json" if training else entry["source_json"]
                version = hashlib.sha256((ROOT / source).read_bytes()).hexdigest()[:20]
                turbines = set()
                source_rows = reading_rows = 0
                with file.open(encoding="utf-8", newline="") as stream:
                    reader = csv.reader(stream)
                    header = next(reader)
                    ti = header.index("timestamp" if training else entry["time_column"])
                    fields = [(i, h) for i, h in enumerate(header) if i not in (0, ti)]
                    for row in reader:
                        turbines.add(row[0])
                        readings.writerows((dataset, row[0], row[ti], h, row[i]) for i, h in fields)
                        source_rows += 1
                        reading_rows += len(fields)
                catalog.writerow([dataset, kind, version, entry["clock"], source, len(turbines),
                                  source_rows, reading_rows])


if __name__ == "__main__":
    main()
