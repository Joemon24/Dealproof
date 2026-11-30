// Voice mode is independent of the saved interface language.
import { languageChoices } from "./localization.js";
export const speechChoices = [
  ...languageChoices,
  { id: "ml", label: "Malayalam · മലയാളം" },
  { id: "ta", label: "Tamil · தமிழ்" },
  { id: "te", label: "Telugu · తెలుగు" },
];
export const speechModes = speechChoices.map(({ id }) => id);
export const speechBase = (mode) =>
  ({ hinglish: "hi", kanglish: "kn" })[mode] ?? mode;
