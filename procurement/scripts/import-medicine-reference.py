import argparse
import json
import re
import subprocess
import xml.etree.ElementTree as ET
from pathlib import Path

parser = argparse.ArgumentParser(description="Import attached DealProof medicine references.")
parser.add_argument("pdf", help="Major Global & Indian Medicines Reference Dataset")
parser.add_argument("supplement", help="JSON supplement with a medicines array")
args = parser.parse_args()
output = Path(__file__).resolve().parents[1] / "server/data/medicine_reference.json"

def extract(*flags):
    return subprocess.check_output(["pdftotext", *flags, args.pdf, "-"], text=True)

clipped = set()
for page in ET.fromstring(extract("-bbox-layout")).findall(".//{*}page"):
    for line in page.findall(".//{*}line"):
        words = line.findall("{*}word")
        if (words and float(words[0].attrib["xMin"]) > 600
                and float(words[-1].attrib["xMax"]) > float(page.attrib["width"])):
            clipped.add(" ".join(word.text or "" for word in words))

def unique(values, notes, field):
    result = []
    for value in values:
        if value.casefold() in {x.casefold() for x in result} or (value == "Sun" and "Sun Pharma" in result):
            notes.append(f"Duplicate {field}: {value}")
        elif value:
            result.append(value)
    return result

split = lambda s: [x.strip() for x in s.strip(' ,').split(',')]
rows = []
for page in extract("-layout").split('\f'):
    current = None
    for line in page.splitlines():
        m = re.match(r'^\s+(\d+)\s+(\S.*)', line)
        if m:
            parts = list(re.finditer(r'\S(?:.*?\S)?(?= {2,}|$)', m[2]))
            assert len(parts) == 5, line
            current = (int(m[1]), [p[0] for p in parts], [m.start(2)+p.start() for p in parts], [])
            rows.append(current)
        elif current and not line.strip():
            current = None
        elif current:
            _, cols, starts, classes = current
            for part in re.finditer(r'\S(?:.*?\S)?(?= {2,}|$)', line.rstrip()):
                column = min(range(5), key=lambda i: abs(starts[i] - part.start()))
                if column == 0: classes.append(part[0])
                else: cols[column] += ('' if cols[column].endswith('-') else ' ') + part[0]

records = []
for row_id, (generic, brands, manufacturers, strengths, indications), _, classes in rows:
    notes = []
    if any(indications.startswith(line) for line in clipped):
        notes.append("Indication column extends past the source page edge. Source wording may be incomplete.")
    if row_id == 53:
        notes.append("The PDF reports restrictions in some markets. Regulatory status was not verified.")
        indications = "Gastric acidity"
    combo = [b for b in split(brands) if '(combo)' in b or (row_id == 57 and b == "Meftal-Spas")]
    if combo: notes.append("Combination brands excluded from single-ingredient matching: " + ', '.join(combo))
    # The PDF clips some indication text at its right edge. Keep source wording
    # and mark it for review instead of filling those cells with inferred claims.
    records.append(dict(id=f'pdf-{row_id}',generic_name=generic,therapeutic_class=' '.join(classes),brands=unique([b for b in split(brands) if b not in combo],notes,'brand'),manufacturers=unique(split(manufacturers),notes,'manufacturer'),strengths=split(strengths),indications=indications,source='pdf',verified=False,notes=notes))
assert len(records) == 172
assert all(x['therapeutic_class'] for x in records)
supplement = json.loads(Path(args.supplement).read_text())['medicines']
for i, item in enumerate(supplement, 1):
    records.append(dict(id=f'supplement-{i}',generic_name=item['generic'],therapeutic_class=item['class'],brands=item['brands'],manufacturers=[],strengths=item['strengths'],indications=None,aliases=item.get('aliases',[]),source='supplement',verified=False,controlled=item.get('controlled',False),notes=[item['notes']] if item.get('notes') else []))
output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps({'indications_note':'Unverified PDF transcription. Some cells are clipped in the source. This field is excluded from medicine matching and the application UI.','medicines':records},ensure_ascii=False,indent=2)+'\n')
print(f"Imported {len(rows)} PDF records and {len(supplement)} supplement records.")
