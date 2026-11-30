"""Build the generic tablet reference index from the public NLM SCD JSON download."""
import json
import re
import sys
from pathlib import Path

source = json.loads(Path(sys.argv[1]).read_text())
rows = sorted((row["rxcui"], row["name"]) for row in source["minConceptGroup"]["minConcept"]
              if row["tty"] == "SCD" and re.fullmatch(
                  r"[A-Za-z][A-Za-z -]+ [\d.]+ (MG|MCG|UNT) Oral Tablet", row["name"]))
if not rows or len({r[0] for r in rows}) != len(rows):
    raise ValueError("Expected unique tablet concept IDs")
target = Path(__file__).resolve().parents[1] / "server" / "rxnorm-tablets.json"
target.write_text("[\n" + ",\n".join(json.dumps(row) for row in rows) + "\n]\n")
print(f"Imported {len(rows)} generic tablet concepts")
