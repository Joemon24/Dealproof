import React, { useEffect, useState } from "react";

export default function MedicineLookup({
  api,
  text,
  language,
  wholesalerId,
  recording,
  onSaveUnavailable,
  busy,
}) {
  const [response, setResponse] = useState(null);
  const [error, setError] = useState("");
  const [choices, setChoices] = useState({});
  const [webName, setWebName] = useState("");
  const [webResult, setWebResult] = useState(null);
  const [searching, setSearching] = useState(false);
  const canSearch = webName.trim().length >= 3;
  async function searchWeb(event) {
    event.preventDefault();
    if (!canSearch || searching) return;
    setSearching(true);
    setWebResult(null);
    try {
      setWebResult(await api("/pharma/reference-search", { name: webName.trim() }));
    } catch (error) {
      setWebResult({ error: error.message });
    } finally {
      setSearching(false);
    }
  }
  useEffect(() => {
    setResponse(null);
    setChoices({});
    setError("");
    if (recording || !text.trim() || text.length > 2000) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await api(
          "/pharma/voice/match",
          { transcript: text, language, wholesaler_id: wholesalerId },
          "POST",
          abort.signal,
        );
        if (!abort.signal.aborted)
          setResponse({ ...result, language, wholesalerId });
      } catch (e) {
        if (!abort.signal.aborted) setError(e.message);
      }
    }, 450);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [api, text, language, wholesalerId, recording]);

  if (!recording && text.length > 2000)
    return (
      <p>For medicine name lookup, use up to 2,000 characters at a time.</p>
    );
  if (recording || !text.trim()) return null;
  const current =
    response?.original_transcript === text &&
    response?.language === language &&
    response?.wholesalerId === wholesalerId;
  const mentions = current ? response.mentions : [];
  return (
    <section aria-label="Medicine name lookup">
      <strong>Medicine names</strong>
      {error && <p role="alert">Medicine lookup unavailable. {error}</p>}
      {current && mentions.length === 0 && (
        <p>No matching medicine name found. Check the spelling on the pack.</p>
      )}
      {mentions.map((m) => (
        <div key={m.start}>
          {m.candidates.length > 0 && !m.selected_medicine_id && (
            <p>
              Possible match: <strong>{m.candidates[0].name}</strong>. Confirm
              the name and strength on the pack. Name-match score: {Math.round(m.candidates[0].score * 100)}%.
            </p>
          )}
          <label>
            Heard “{m.spoken_text}”
            {m.candidates.length > 0 && (
              <select
                value={choices[m.start] ??
                  m.candidates.find((candidate) =>
                    candidate.source === "DealProof" &&
                    candidate.medicine_id === m.selected_medicine_id)?.medicine_id ?? ""}
                onChange={(e) =>
                  setChoices({ ...choices, [m.start]: e.target.value })
                }
              >
                <option value="">Choose the exact medicine</option>
                {m.candidates.map((c) => (
                  <option key={c.medicine_id} value={c.medicine_id}>
                    {c.name}{c.strength_label ? ` · ${c.strength_label}` : ""} · {c.source}
                  </option>
                ))}
              </select>
            )}
          </label>
          {wholesalerId && m.candidates.some((candidate) =>
            candidate.source !== "DealProof" &&
            !candidate.listed_by_supplier &&
            candidate.medicine_id === choices[m.start],
          ) && (
            <>
              <p>Recognized but not in this distributor’s catalog.</p>
              <button type="button" className="secondary" disabled={busy}
                onClick={() => onSaveUnavailable(choices[m.start])}>
                Confirm and save to Unavailable Items
              </button>
            </>
          )}
          {m.clarification && <p>{m.clarification}</p>}
          {m.strength_warning && (
            <p>
              {m.strength_warning} Recognized name: {m.recognized[0].name}.
              {m.recognized[0].strength_label && " Reference strengths: " + m.recognized[0].strength_label + "."}
            </p>
          )}
        </div>
      ))}
      {mentions.length > 0 && (
        <p>
          Check the full name against the pack before extracting the order.
          RxNorm entries are reference names from a saved US catalog and may be
          out of date. Order availability comes from the distributor.
        </p>
      )}
      <details>
        <summary>Look up a medicine name online</summary>
        <form onSubmit={searchWeb}>
          <label>
            Medicine name from the label
            <input value={webName} maxLength={65} placeholder="Enter only the medicine name"
              disabled={searching}
              onChange={(event) => {
                setWebName(event.target.value);
                setWebResult(null);
              }} />
          </label>
          <p>Only this name is sent to the National Library of Medicine. Results are unverified references.</p>
          <button type="submit" disabled={searching || !canSearch}>
            {searching ? "Looking up…" : "Search medicine references"}
          </button>
          {!canSearch && <small>Enter at least three characters.</small>}
        </form>
        {webResult?.error && <p role="alert">{webResult.error}</p>}
        {webResult?.offline && <p role="alert">Online lookup is unavailable. Check the pack or try again later.</p>}
        {webResult && !webResult.error && !webResult.offline && !webResult.candidates.length && (
          <p>No reference found. Check the medicine spelling on the pack.</p>
        )}
        {webResult?.candidates?.map((candidate) => (
          <div key={candidate.medicine_id}>
            <p>{candidate.name}</p>
            {wholesalerId && (
              <button type="button" className="secondary" disabled={busy}
                onClick={() => onSaveUnavailable(candidate.medicine_id)}>
                Confirm and save to Unavailable Items
              </button>
            )}
          </div>
        ))}
      </details>
    </section>
  );
}
