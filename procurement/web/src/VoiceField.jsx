import { createLocalRecording } from "./localRecording.js";
import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { voiceLocale } from "./voiceLocale.js";
import { createSpeechSession } from "./speechSession.js";
import { createTranscriptInput } from "./transcriptInput.js";
import { translate } from "../../shared/localization.js";
const noop = () => {};
const activeStates = ["requesting_permission", "listening", "processing"];
export default function VoiceField({
  label,
  value,
  onChange,
  languageMode = "en",
  interfaceLanguage = "en",
  disabled = false,
  rows = 4,
  maxLength = 10000,
  placeholder,
  onRecordingChange = noop,
  phraseHints = [],
  fieldId,
  validationError,
  speechApi,
  prominent = false,
  examples = [],
  onUseExample,
}) {
  const localRun = useRef(null);
  const [localAvailable, setLocalAvailable] = useState(false),
    [localActive, setLocalActive] = useState(false),
    [localError, setLocalError] = useState("");
  useEffect(() => {
    let alive = true;
    if (speechApi)
      speechApi("/speech/status")
        .then((status) => {
          if (alive) setLocalAvailable(status.available);
        })
        .catch(() => {});
    return () => {
      alive = false;
      localRun.current?.dispose();
    };
  }, [speechApi]);
  const initialValue = useRef(value);
  const id = useId(),
    field = useRef(null),
    run = useRef(null),
    latest = useRef(onChange);
  latest.current = onChange;
  const debug = (event, detail) => {
    try {
      if (window.sessionStorage.getItem("dealproof-voice-debug") !== "1")
        return;
      const entry = { at: new Date().toISOString(), event, ...detail };
      const trace = (window.__dealproofVoiceDiagnostics ??= []);
      trace.push(entry);
      if (trace.length > 100) trace.shift();
      console.debug("[DealProof voice]", entry);
    } catch {} // Diagnostics must never break input, including private browsing.
  };
  const input = useRef(null);
  if (!input.current)
    input.current = createTranscriptInput({
      emit: (text, source) => latest.current(text, source),
      debug,
    });
  const Recognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;
  const supported = Boolean(Recognition && window.isSecureContext);
  const browserEnabled = languageMode === "en";
  const [phase, setPhase] = useState(supported ? "ready" : "unsupported"),
    [interim, setInterim] = useState(""),
    [error, setError] = useState(null),
    [alternatives, setAlternatives] = useState([]);
  useEffect(() => {
    run.current?.dispose();
    localRun.current?.dispose();
    setPhase(supported ? "ready" : "unsupported");
    setInterim("");
    setError(null);
    setLocalError("");
    setLocalActive(false);
  }, [languageMode]);
  const t = (key) => translate(interfaceLanguage, key),
    capturing = activeStates.includes(phase);
  const browserServiceUnavailable = [
    "service-not-allowed",
    "language-not-supported",
  ].includes(error?.code);
  useLayoutEffect(() => {
    if (interim) input.current.preview(field.current, value, interim);
    else input.current.sync(field.current, value);
  }, [value, interim]);
  useEffect(() => {
    onRecordingChange(capturing);
    return () => onRecordingChange(false);
  }, [capturing, onRecordingChange]);
  useEffect(() => () => run.current?.dispose(), []);
  useEffect(() => {
    const element = field.current;
    const before = (event) => input.current.beforeInput(event);
    const change = () => input.current.input(element);
    element.addEventListener("beforeinput", before);
    element.addEventListener("change", change);
    return () => {
      element.removeEventListener("beforeinput", before);
      element.removeEventListener("change", change);
    };
  }, []);

  const messages = {
    "not-allowed": "mic_permission_help",
    "service-not-allowed": "mic_service_denied",
    "no-speech": "mic_no_speech",
    "no-match": "mic_no_speech",
    "no-results": "mic_no_results",
    "audio-capture": "mic_no_device",
    network: "mic_network",
    "language-not-supported": "mic_language",
    "start-timeout": "mic_timeout",
    "start-failed": "mic_start_failed",
    "stop-failed": "mic_error",
  };
  function start() {
    if (capturing || !supported || !browserEnabled) return;
    run.current?.dispose();
    localRun.current?.dispose();
    setLocalActive(false);
    setLocalError("");
    setError(null);
    setInterim("");
    setAlternatives([]);
    run.current = createSpeechSession({
      Recognition,
      phraseHints,
      Phrase: window.SpeechRecognitionPhrase,
      onAlternatives: setAlternatives,
      locale: voiceLocale(languageMode).browserTag,
      initialText: field.current.value,
      onText: (text) => {
        if (text.length <= maxLength) {
          input.current.replace(field.current, text, "browser-mic");
          setError(null);
        } else setError({ code: "text-limit", key: "mic_text_limit" });
      },
      onInterim: setInterim,
      onPhase: setPhase,
      onError: (code) => {
        setError({ code, key: messages[code] ?? "mic_error" });
      },

      debug,
    });
    run.current.start();
  }
  function cancelCapture() {
    run.current?.dispose();
    localRun.current?.dispose();
    setInterim("");
    setAlternatives([]);
    setPhase("stopped");
  }

  function clearTranscript() {
    cancelCapture();
    setLocalActive(false);
    setLocalError("");
    setError(null);
    input.current.replace(field.current, "", "typed");
    field.current.focus();
  }

  function editTranscript(element) {
    // An edit takes ownership of everything currently visible in the field.
    if (capturing) cancelCapture();
    input.current.input(element);
  }

  function startLocal() {
    if (capturing) return;
    run.current?.dispose();
    localRun.current?.dispose();
    setError(null);
    setLocalError("");
    setLocalActive(true);
    setAlternatives([]);
    setInterim("");
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setLocalError(
        "This browser cannot record audio here. Use HTTPS or localhost and a recording-capable browser.",
      );
      return;
    }
    localRun.current = createLocalRecording({
      mediaDevices: navigator.mediaDevices,
      MediaRecorder: window.MediaRecorder,
      languageMode,
      initialText: field.current.value,
      upload: (blob, mode, signal) =>
        speechApi(
          "/speech/transcribe?language_mode=" + encodeURIComponent(mode),
          blob,
          "POST",
          signal,
        ),
      onText: (text, source) => {
        if (text.length <= maxLength)
          input.current.replace(field.current, text, source);
        else setLocalError(t("mic_text_limit"));
      },
      onPhase: setPhase,
      onError: setLocalError,
      debug,
    });
    localRun.current.start();
  }
  return (
    <div className={prominent ? "voice-field voice-field-main" : "voice-field"}>
      <div className="voice-controls actions">
        <button
          type="button"
          className="secondary"
          disabled={disabled}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            if (capturing) cancelCapture();
            input.current.desktop();
            field.current.focus({ preventScroll: true });
          }}
        >
          Dictate with Wispr Flow
        </button>
        {browserEnabled && <button
          type="button"
          className={browserServiceUnavailable ? "secondary" : "voice-start"}
          disabled={disabled || !supported || !browserEnabled || (localActive && capturing)}
          onClick={
            capturing
              ? () =>
                  localActive ? localRun.current?.stop() : run.current?.stop()
              : start
          }
        >
          {prominent && (
            <svg
              viewBox="0 0 24 24"
              width="22"
              height="22"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              aria-hidden="true"
            >
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 10v1a7 7 0 0 0 14 0v-1m-7 8v4m-4 0h8" />
            </svg>
          )}
          {capturing && !localActive
            ? (phase === "processing" ? "Finishing dictation…" : t("stop_listening"))
            : speechApi
              ? "Start speaking"
              : t("start_listening")}
        </button>}
        {onUseExample && (
          <details className="voice-examples">
            <summary>Try an Example</summary>
            <p>Sample data</p>
            {examples.map((example, index) => (
              <button type="button" className="secondary" key={index}
                onClick={() => onUseExample(example.transcript)}>
                {example.label}
              </button>
            ))}
          </details>
        )}
        {localActive && capturing && phase !== "processing" && (
          <button type="button" onClick={() => localRun.current?.stop()}>
            Stop recording
          </button>
        )}
        {capturing && (
          <button type="button" className="secondary" onClick={cancelCapture}>
            Cancel dictation
          </button>
        )}
      </div>
      {!browserEnabled && <p>Use Wispr Flow for regional and mixed-language dictation.</p>}
      {localError && <p role="alert">{localError}</p>}
      {browserEnabled && <p className={`microphone-status microphone-${phase}`} role="status">
        {browserServiceUnavailable
          ? "Browser speech unavailable"
          : prominent
            ? ({
                ready: "Ready to speak",
                listening: "Listening…",
                processing: localActive ? "Transcribing locally…" : "Finishing dictation…",
                stopped: capturing ? "Finishing…" : "Review what you said",
                requesting_permission: "Waiting for microphone access",
                unsupported: "Microphone unavailable",
                permission_denied: "Microphone unavailable",
                recognition_error: "Could not hear you",
              }[phase] ?? t(`mic_state_${phase}`))
            : t(`mic_state_${phase}`)}
        {interim && <span> · Draft words are still being recognized</span>}
      </p>}
      {!supported && (
        <p role="note">
          {t(window.isSecureContext ? "mic_unsupported" : "mic_secure_context")}
        </p>
      )}
      {error && (
        <p role="alert">
          {browserServiceUnavailable && localAvailable
            ? "The browser speech service rejected this language or session. Use Record with local speech engine to capture audio without that service."
            : t(error.key)}{" "}
          {prominent ? (
            <details>
              <summary>Error details</summary>
              <small>
                {error.code} · {voiceLocale(languageMode).browserTag}
              </small>
            </details>
          ) : (
            <small>
              (speech: {error.code}; {voiceLocale(languageMode).browserTag})
            </small>
          )}
        </p>
      )}
      {alternatives.length > 0 && (
        <details>
          <summary>{t("speech_alternatives")}</summary>
          <p>{t("speech_alternatives_help")}</p>
          {alternatives.map((text, index) => (
            <p key={index}>{text}</p>
          ))}
        </details>
      )}
      <label htmlFor={fieldId ?? id}>
        {label}
        <textarea
          id={fieldId ?? id}
          ref={field}
          rows={rows}
          maxLength={maxLength}
          defaultValue={initialValue.current}
          placeholder={placeholder}
          readOnly={disabled}
          aria-invalid={validationError ? true : undefined}
          aria-describedby={
            validationError ? `${id}-help ${id}-error` : `${id}-help`
          }
          onPaste={() => input.current.paste()}
          onInput={(event) => editTranscript(event.currentTarget)}
          onChange={(event) => editTranscript(event.currentTarget)}
          onCompositionStart={() => {
            input.current.compositionStart();
            if (capturing) cancelCapture();
          }}
          onCompositionEnd={(event) =>
            input.current.compositionEnd(event.currentTarget)
          }
          onBlur={(event) => input.current.blur(event.currentTarget)}
        />
      </label>
      {prominent && (value || interim || capturing) && (
        <button type="button" className="secondary" disabled={disabled} onClick={clearTranscript}>
          Clear transcript
        </button>
      )}
      {validationError && (
        <small className="field-error" id={`${id}-error`}>
          {validationError}
        </small>
      )}
      <details className="speech-help">
        <summary>Microphone help &amp; options</summary>
        <p id={`${id}-help`}>
          You can type or use your Wispr Flow shortcut in the order field.
          Browser speech may use an online speech service.
        </p>
        {speechApi && localAvailable && (
          <button
            type="button"
            className={
              supported && !browserServiceUnavailable ? "secondary" : undefined
            }
            disabled={
              disabled ||
              !localAvailable ||
              (capturing && !localActive) ||
              (localActive && phase === "processing")
            }
            onClick={
              localActive && capturing
                ? () => localRun.current?.stop()
                : startLocal
            }
          >
            {localActive && capturing
              ? phase === "processing"
                ? "Transcribing on local model…"
                : "Stop local recording"
              : "Record with local speech engine"}
          </button>
        )}
        {speechApi && !localAvailable && (
          <p>Local speech is unavailable. You can still type your order.</p>
        )}
      </details>
    </div>
  );
}
