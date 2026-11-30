// Only an explicitly entered medicine name is sent to RxNav.
const endpoint = "https://rxnav.nlm.nih.gov/REST/approximateTerm.json";
const ttl = 15 * 60 * 1000;

export function createMedicineLookup(fetcher = fetch) {
  const cache = new Map();
  const pending = new Map();
  const confirmedCandidates = new Map();

  function remember(map, key, value) {
    if (map.size >= 300) map.delete(map.keys().next().value);
    map.set(key, { value, expires: Date.now() + ttl });
  }

  function recent(map, key) {
    const entry = map.get(key);
    return entry?.expires > Date.now() ? entry.value : undefined;
  }

  async function request(query) {
    const url = new URL(endpoint);
    url.search = new URLSearchParams({ term: query, maxEntries: "4", option: "1" });
    const response = await fetcher(url, {
      signal: AbortSignal.timeout(3500),
      redirect: "error",
    });
    if (!response.ok) throw Error("RxNav unavailable");
    const data = await response.json();
    const candidates = data.approximateGroup?.candidate ?? [];
    return [...new Map(candidates
      .filter((entry) =>
        entry.rank === "1" && entry.source === "RXNORM" &&
        /^\d{1,15}$/.test(entry.rxcui) &&
        typeof entry.name === "string" && entry.name.length <= 250,
      )
      .slice(0, 4)
      .map((entry) => {
        const brand = /\[([^\]]+)\]$/.exec(entry.name)?.[1];
        const strength = /^(.+?) (\d+(?:\.\d+)? (?:MG|MCG|G))\b/i.exec(entry.name);
        return ["web:" + entry.rxcui, {
          medicine_id: "web:" + entry.rxcui,
          name: entry.name,
          identity: brand ?? strength?.[1] ?? entry.name,
          strength: strength?.[2].toLowerCase(),
          source: "web",
          verified: false,
        }];
      })).values()];
  }

  return {
    async search(query, org) {
      const key = query.toLowerCase();
      let candidates = recent(cache, key);
      if (!candidates) {
        if (!pending.has(key)) {
          pending.set(key, request(query).finally(() => pending.delete(key)));
        }
        candidates = await pending.get(key);
        remember(cache, key, candidates);
      }
      for (const candidate of candidates)
        remember(confirmedCandidates, org + ":" + candidate.medicine_id, candidate);
      return candidates;
    },
    candidate(id, org) {
      return recent(confirmedCandidates, org + ":" + id);
    },
  };
}
