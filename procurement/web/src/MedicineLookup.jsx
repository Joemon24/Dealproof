import React, { useEffect, useState } from "react";

export default function MedicineLookup({ api, text, language, wholesalerId, recording, onSaveUnavailable, busy, onFindSupplier }) {
  const [response, setResponse] = useState(null);
  const [error, setError] = useState("");
  const [choices, setChoices] = useState({});
  const [webName, setWebName] = useState("");
  const [webResult, setWebResult] = useState(null);
  const [searching, setSearching] = useState(false);
  const [suppliers, setSuppliers] = useState(null);
  async function findSupplier(candidate) {
    try {
      setSuppliers(await onFindSupplier(candidate.name));
    } catch (cause) {
      setError(cause.message);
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
        const result = await api("/pharma/voice/match", { transcript: text, language, wholesaler_id: wholesalerId }, "POST", abort.signal);
        if (!abort.signal.aborted) setResponse({ ...result, language, wholesalerId });
      } catch (cause) {
        if (!abort.signal.aborted) setError(cause.message);
      }
    }, 450);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [api, text, language, wholesalerId, recording]);

  if (recording || !text.trim()) return null;
  const current = response?.original_transcript === text && response?.language === language && response?.wholesalerId === wholesalerId;
  const mentions = current ? response.mentions : [];
  async function searchWeb(event) {
    event.preventDefault();
    setSearching(true);
    try {
      setWebResult(await api("/pharma/reference-search", { name: webName.trim() }));
    } catch (cause) {
      setWebResult({ error: cause.message });
    } finally {
      setSearching(false);
    }
  }
  const referenceAction = (candidate) => (
    <div className="actions" key={candidate.medicine_id}>
      <button type="button" className="secondary" onClick={() => findSupplier(candidate)}>Find Supplier</button>
      {wholesalerId && <button type="button" className="secondary" disabled={busy}
        onClick={() => onSaveUnavailable(candidate.medicine_id)}>Save for Later</button>}
    </div>
  );
  return (
    <section aria-label="Medicine name lookup" className="medicine-lookup">
      {suppliers && (suppliers.length
        ? <p>{suppliers.map((item) => `${item.supplier}: ${item.product} · ${item.pack}`).join("; ")}</p>
        : <p>No matching supplier found.</p>)}
      {error && <p role="alert">Medicine lookup unavailable. {error}</p>}
      {current && mentions.length === 0 && <p>Check the medicine name on the pack.</p>}
      {mentions.map((mention) => {
        const selected = mention.candidates.find((candidate) => candidate.medicine_id === choices[mention.start]);
        const unavailable = selected?.source !== "DealProof" && selected?.listed_by_supplier === false;
        return <div key={mention.start}>
          {unavailable ? <strong>Medicine not available</strong> : <strong>Medicine name</strong>}
          <p>Medicine: {selected?.name ?? mention.candidates[0]?.name ?? mention.spoken_text}</p>
          <p>{mention.strength_warning ?? "Check the medicine name and strength before continuing."}</p>
          {mention.candidates.length > 0 && <label>Choose the correct strength and pack
            <select value={choices[mention.start] ?? ""} onChange={(event) => setChoices({ ...choices, [mention.start]: event.target.value })}>
              <option value="">Select medicine</option>
              {mention.candidates.map((candidate) => <option key={candidate.medicine_id} value={candidate.medicine_id}>
                {candidate.name}{candidate.strength_label ? ` · ${candidate.strength_label}` : ""}
              </option>)}
            </select>
          </label>}
          {unavailable && referenceAction(selected)}
          <details><summary>Medicine details</summary>
            <p>Heard: {mention.spoken_text}</p>
            {mention.clarification && <p>{mention.clarification}</p>}
            {mention.recognized?.map((candidate) => <p key={candidate.medicine_id}>{candidate.name} · {candidate.source}</p>)}
          </details>
        </div>;
      })}
      <details><summary>Search medicine references</summary>
        <form onSubmit={searchWeb}>
          <label>Medicine name from the pack
            <input value={webName} maxLength={65} onChange={(event) => { setWebName(event.target.value); setWebResult(null); }} />
          </label>
          <button type="submit" disabled={searching || webName.trim().length < 3}>{searching ? "Searching…" : "Search"}</button>
        </form>
        {webResult?.error && <p role="alert">{webResult.error}</p>}
        {webResult?.offline && <p>Search unavailable. Try again later.</p>}
        {webResult?.candidates?.length === 0 && !webResult.offline && <p>No matching supplier found. Correct the medicine name or save it for later.</p>}
        {webResult?.candidates?.map((candidate) => <div key={candidate.medicine_id}>
          <strong>Medicine not available</strong><p>Medicine: {candidate.name}</p>
          <p>Select the correct strength and pack.</p>
          {referenceAction(candidate)}
        </div>)}
        <details><summary>Medicine details</summary><p>Online references are unverified and may be sent to a public speech-independent medicine lookup service.</p></details>
      </details>
    </section>
  );
}
