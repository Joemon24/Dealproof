// Browser audio capture only: no SpeechRecognition service and never concurrent
// with it. Tracks, timers and uploads are released on stop, failure or unmount.
export function createLocalRecording({
  mediaDevices,
  MediaRecorder,
  upload,
  languageMode,
  initialText,
  onText,
  onPhase,
  onError,
  maxDuration = 60000,
  debug = () => {},
}) {
  let stream,
    recorder,
    timer,
    disposed = false,
    stopRequested = false,
    failed = false,
    started = false,
    recordingStarted;
  const abort = new AbortController();
  const release = () => {
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
  };
  const fail = (error) => {
    failed = true;
    release();
    if (!disposed) {
      onPhase("recognition_error");
      onError(error.message || "Recording failed");
    }
  };
  return {
    async start() {
      if (started || disposed) return;
      started = true;
      onPhase("requesting_permission");
      try {
        stream = await mediaDevices.getUserMedia({ audio: true, video: false });
        if (disposed || stopRequested) {
          release();
          if (!disposed) onPhase("stopped");
          return;
        }
        const mimeType = [
          "audio/webm;codecs=opus",
          "audio/mp4",
          "audio/ogg;codecs=opus",
        ].find((type) => MediaRecorder.isTypeSupported(type));
        recorder = new MediaRecorder(
          stream,
          mimeType ? { mimeType } : undefined,
        );
        const chunks = [];
        recorder.ondataavailable = (event) => {
          if (event.data.size) chunks.push(event.data);
        };
        recorder.onerror = () =>
          fail(
            new Error("Microphone recording failed. Check the input device."),
          );
        recorder.onstop = async () => {
          release();
          if (disposed || failed) return;
          onPhase("processing");
          try {
            const blob = new Blob(chunks, { type: recorder.mimeType });
            if (!blob.size || blob.size > 8 * 1024 * 1024)
              throw Error(
                "Recording is empty or too large. Try a shorter recording.",
              );
            const processingStarted = performance.now();
            debug("local-audio-ready", {
              bytes: blob.size,
              recordingMs: Math.round(processingStarted - recordingStarted),
            });
            const result = await upload(blob, languageMode, abort.signal);
            debug("local-final-transcript", {
              processingMs: Math.round(performance.now() - processingStarted),
            });
            if (disposed || failed) return;
            onText(
              initialText +
                (!initialText || /\s$/.test(initialText) ? "" : " ") +
                result.transcript,
              "local-mic",
            );
            onPhase("stopped");
          } catch (error) {
            fail(error);
          }
        };
        recordingStarted = performance.now();
        recorder.start();
        onPhase("listening");
        timer = setTimeout(() => this.stop(), maxDuration);
      } catch (error) {
        fail(error);
      }
    },
    stop() {
      stopRequested = true;
      clearTimeout(timer);
      if (recorder?.state === "recording") {
        onPhase("processing");
        recorder.stop();
      } else if (!stream) onPhase("stopped");
    },
    dispose() {
      disposed = true;
      stopRequested = true;
      abort.abort();
      release();
      if (recorder?.state === "recording") recorder.stop();
    },
  };
}
