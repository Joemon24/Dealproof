import React, { useEffect, useState } from "react";

export default function MedicineLookup({
  api,
  text,
  language,
  wholesalerId,
  recording,
  onUseSku,
}) {
  const [response, setResponse] = useState(null);
  const [error, setError] = useState("");
  const [choices, setChoices] = useState({});
  useEffect(() => {
    setResponse(null);
    setChoices({});
    setError("");
    if (!text.trim() || text.length > 2000) return;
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
  }, [api, text, language, wholesalerId]);
  if (error) return <p role="alert">Medicine lookup unavailable. {error}</p>;
  if (!recording && text.length > 2000)
    return (
      <p>For medicine name lookup, use up to 2,000 characters at a time.</p>
    );
  if (
    recording ||
    response?.original_transcript !== text ||
    response?.language !== language ||
    response?.wholesalerId !== wholesalerId
  )
    return null;
  return (
    <section aria-label="Medicine name lookup">
      <strong>Medicine names</strong>
      {response.mentions.length === 0 && (
        <p>No matching medicine name found. Check the spelling on the pack.</p>
      )}
      {response.mentions.map((m) => (
        <div key={m.start}>
          {m.candidates.length > 0 && !m.selected_medicine_id && (
            <p>
              Possible match: <strong>{m.candidates[0].name}</strong>. Confirm
              the name and strength on the pack.
            </p>
          )}
          <label>
            Heard “{m.spoken_text}”
            {m.candidates.length > 0 && (
              <select
                value={choices[m.start] ?? m.selected_medicine_id ?? ""}
                onChange={(e) =>
                  setChoices({ ...choices, [m.start]: e.target.value })
                }
              >
                <option value="">Choose the exact medicine</option>
                {m.candidates.map((c) => (
                  <option key={c.medicine_id} value={c.medicine_id}>
                    {c.name} · {c.source}
                  </option>
                ))}
              </select>
            )}
          </label>
          {m.candidates.some(
            (c) =>
              c.source === "DealProof" &&
              c.medicine_id === (choices[m.start] ?? m.selected_medicine_id),
          ) && (
            <button
              type="button"
              className="secondary"
              onClick={() =>
                onUseSku(
                  choices[m.start] ?? m.selected_medicine_id,
                  m.spoken_text,
                )
              }
            >
              Use this SKU in order review
            </button>
          )}
          {m.candidates.length === 0 && (
            <p>No catalog entry matches that strength.</p>
          )}
        </div>
      ))}
      {response.mentions.length > 0 && (
        <p>
          Check the full name against the pack before extracting the order.
          RxNorm entries are reference names from a saved US catalog and may be
          out of date. Order availability comes from the distributor.
        </p>
      )}
    </section>
  );
}
