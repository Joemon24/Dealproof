// A single instance remains owned until onend, including final results after Stop.
export function createSpeechSession({
  Recognition,
  locale,
  initialText,
  onText,
  onInterim,
  onPhase,
  onError,
  phraseHints = [],
  Phrase,
  onAlternatives = () => {},
  debug = () => {},
  maxRestarts = 2,
  startupTimeoutMs = 12000,
  noResultTimeoutMs = 15000,
  stopTimeoutMs = 3000,
  restartDelayMs = 250,
  defer = setTimeout,
  cancelDefer = clearTimeout,
}) {
  let useHints = true;
  let startedAt,
    firstText = false,
    firstFinal = false;
  const elapsed = () => Math.round(performance.now() - startedAt);
  let lastPublished = initialText;
  const publish = (text) => {
    if (text !== lastPublished) {
      lastPublished = text;
      onText(text);
    }
  };
  let current,
    stopRequested = false,
    disposed = false,
    terminal = false;
  let restarts = 0,
    accumulated = initialText,
    segments = new Map();
  let startupTimer, stopTimer, sessionTimer, restartTimer, resultTimer;
  const phase = (value) => {
    debug("state", { state: value });
    if (!disposed) onPhase(value);
  };
  const finalText = () => {
    const spoken = [...segments]
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v)
      .filter(Boolean)
      .join(" ");
    return !spoken
      ? accumulated
      : accumulated +
          (!accumulated || /\s$/.test(accumulated) ? "" : " ") +
          spoken;
  };
  const clear = () => {
    for (const timer of [
      startupTimer,
      stopTimer,
      sessionTimer,
      restartTimer,
      resultTimer,
    ])
      cancelDefer(timer);
  };
  const commit = () => {
    const value = finalText();
    if (!disposed) {
      publish(value);
      onInterim("");
    }
    accumulated = value;
    segments.clear();
  };
  function fail(code, detail) {
    if (disposed || terminal) return;
    terminal = true;
    stopRequested = true;
    clear();
    debug("error", { code, detail });
    onInterim("");
    onError(code, detail);
    phase(
      ["not-allowed", "service-not-allowed"].includes(code)
        ? "permission_denied"
        : "recognition_error",
    );
    const instance = current;
    current = null;
    try {
      instance?.abort();
    } catch {}
  }
  function begin() {
    if (disposed || stopRequested || terminal || current) return;
    phase("requesting_permission");
    try {
      const instance = new Recognition();
      current = instance;
      instance.lang = locale;
      instance.continuous = true;
      instance.interimResults = true;
      instance.maxAlternatives = 5;
      if (useHints && Phrase && "phrases" in instance) {
        try {
          instance.phrases = phraseHints
            .slice(0, 100)
            .map((text) => new Phrase(text, 5));
        } catch {
          debug("phrase-hints-unavailable", { locale });
        }
      }
      instance.onstart = () => {
        if (current !== instance || disposed) return;
        cancelDefer(startupTimer);
        debug("start", { locale });
        resultTimer = defer(() => {
          if (current === instance && !disposed && !stopRequested) {
            debug("no-results", {});
            onError("no-results");
          }
        }, noResultTimeoutMs);
        phase(stopRequested ? "processing" : "listening");
      };
      for (const name of ["audiostart", "audioend", "soundstart", "soundend"]) {
        instance[`on${name}`] = () => {
          if (current === instance && !disposed) debug(name, {});
        };
      }
      instance.onnomatch = () => {
        if (current === instance && !disposed) {
          debug("nomatch", {});
          onError("no-match");
        }
      };
      instance.onspeechstart = () => {
        if (current === instance && !stopRequested) {
          debug("speechstart", {});
          phase("listening");
        }
      };
      instance.onspeechend = () => {
        if (current === instance && !disposed) {
          debug("speechend", {});
          phase("processing");
        }
      };
      instance.onresult = (event) => {
        if (current !== instance || disposed || terminal) return;
        cancelDefer(resultTimer);
        const interim = [];
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          if (result.isFinal) segments.set(i, result[0].transcript.trim());
          else interim.push(result[0].transcript);
        }
        const alternatives = [];
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          if (!result.isFinal) continue;
          for (let j = 1; j < Math.min(result.length, 5); j++) {
            const variant = new Map(segments);
            variant.set(i, result[j].transcript.trim());
            const spoken = [...variant]
              .sort((a, b) => a[0] - b[0])
              .map(([, v]) => v)
              .filter(Boolean)
              .join(" ");
            alternatives.push(
              accumulated +
                (!accumulated || /\s$/.test(accumulated) ? "" : " ") +
                spoken,
            );
          }
        }
        onAlternatives([...new Set(alternatives)].slice(0, 10));
        debug("result", {
          resultIndex: event.resultIndex,
          finalSegments: segments.size,
          interimSegments: interim.length,
        });
        if (!firstText && (interim.length || segments.size)) {
          firstText = true;
          debug("first-dictated-text", { ms: elapsed() });
        }
        if (!firstFinal && segments.size) {
          firstFinal = true;
          debug("first-final-segment", { ms: elapsed() });
        }
        publish(finalText());
        onInterim(interim.join(" ").trim());
        if (!stopRequested) phase(interim.length ? "listening" : "processing");
      };
      instance.onerror = (event) => {
        if (current !== instance || disposed || terminal) return;
        debug("recognition-error", { code: event.error });
        if (
          event.error === "phrases-not-supported" &&
          useHints &&
          !stopRequested
        ) {
          // Contextual biasing is optional even when the browser exposes the API.
          // Retry once without hints, preserving text and the exact locale.
          useHints = false;
          cancelDefer(startupTimer);
          cancelDefer(resultTimer);
          commit();
          current = null;
          try {
            instance.abort();
          } catch {}
          phase("processing");
          restartTimer = defer(begin, restartDelayMs);
          return;
        }
        if (event.error === "no-speech") return; // onend retries within a fixed budget.
        if (stopRequested && event.error === "aborted") return;
        fail(event.error || "unknown", event.message);
      };
      instance.onend = () => {
        if (current !== instance || disposed) return;
        cancelDefer(startupTimer);
        cancelDefer(stopTimer);
        cancelDefer(resultTimer);
        current = null;
        debug("end", { stopRequested, restarts, ms: elapsed() });
        commit();
        if (terminal) return;
        if (!stopRequested && restarts < maxRestarts) {
          restarts++;
          phase("processing");
          restartTimer = defer(begin, restartDelayMs);
        } else {
          clear();
          stopRequested = true;
          if (accumulated === initialText && !terminal) {
            onError("no-speech");
            phase("stopped");
          } else phase("stopped");
        }
      };
      startupTimer = defer(() => fail("start-timeout"), startupTimeoutMs);
      instance.start();
    } catch (error) {
      fail(
        error.name === "NotAllowedError"
          ? "not-allowed"
          : error.name === "NotSupportedError"
            ? "language-not-supported"
            : "start-failed",
        error.name,
      );
    }
  }
  return {
    start() {
      if (current || disposed || terminal || stopRequested) return;
      startedAt = performance.now();
      sessionTimer = defer(() => this.stop(), 60000);
      begin();
    },
    stop() {
      if (disposed || terminal || stopRequested) return;
      stopRequested = true;
      cancelDefer(restartTimer);
      cancelDefer(startupTimer);
      cancelDefer(resultTimer);
      phase("processing");
      if (!current) {
        clear();
        commit();
        phase("stopped");
        return;
      }
      const instance = current;
      stopTimer = defer(() => {
        if (current !== instance) return;
        commit();
        current = null;
        clear();
        try {
          instance.abort();
        } catch {}
        phase("stopped");
      }, stopTimeoutMs);
      try {
        instance.stop();
      } catch (error) {
        fail("stop-failed", error.name);
      }
    },
    dispose() {
      disposed = true;
      stopRequested = true;
      clear();
      const instance = current;
      current = null;
      try {
        instance?.abort();
      } catch {}
    },
  };
}
