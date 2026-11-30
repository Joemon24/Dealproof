import { readFileSync } from "node:fs";

export const { medicines: medicineReferences } = JSON.parse(
  readFileSync(new URL("./data/medicine_reference.json", import.meta.url)),
);

export const spokenNameHints = new Map([
  ["acidromise", "azithromycin"],
  ["asithromycin", "azithromycin"],
  ["citrizine", "cetirizine"],
  ["cetrizine", "cetirizine"],
  ["citrozine", "cetirizine"],
  ["ಸಿಟ್ರಿಷನ್", "cetirizine"],
  ["ಸಿಟ್ರಿಜನ್", "cetirizine"],
  ["सेटिरिज़ीन", "cetirizine"],
  ["pan forty", "pan 40"],
]);

export function referenceNames(record) {
  const name = record.generic_name;
  const names = /^([^()]+) \(([^()]+)\)$/.exec(name);
  const terms = names ? [names[1], names[2]] : [name];
  return [...terms, ...(record.aliases ?? [])];
}
