import express from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { ensure } from "./service.js";
import { speechModes, speechBase } from "../shared/speech-languages.js";
export function registerLocalSpeech(
  app,
  route,
  { url = process.env.LOCAL_ASR_URL, fetcher = fetch } = {},
) {
  let busy = false;
  app.get(
    "/api/speech/status",
    route(async () => {
      if (!url)
        return {
          available: false,
          engine: "whisper.cpp",
          reason: "Local speech service not configured",
        };
      try {
        const response = await fetcher(url + "/health", {
          signal: AbortSignal.timeout(2000),
        });
        return {
          available: response.ok,
          engine: "whisper.cpp",
          languages: [...new Set(speechModes.map(speechBase))],
        };
      } catch {
        return {
          available: false,
          engine: "whisper.cpp",
          reason: "Local model is loading or service is unavailable",
        };
      }
    }),
  );
  app.post(
    "/api/speech/transcribe",
    rateLimit({
      windowMs: 60000,
      limit: 6,
      keyGenerator: (req) => req.actor.id,
    }),
    express.raw({
      type: ["audio/wav", "audio/webm", "audio/ogg", "audio/mp4"],
      limit: "8mb",
    }),
    route(async (req, res) => {
      ensure(
        url,
        "Local speech service is not configured. Start the speech Compose overlay.",
        503,
      );
      const mode = z
        .enum(speechModes)
        .parse(req.query.language_mode);
      const audio = req.body,
        type = req.get("content-type")?.split(";")[0];
      ensure(
        Buffer.isBuffer(audio) && audio.length >= 44,
        "Provide a supported nonempty audio recording",
      );
      const signature =
        type === "audio/wav"
          ? audio.toString("ascii", 0, 4) === "RIFF" &&
            audio.toString("ascii", 8, 12) === "WAVE"
          : type === "audio/webm"
            ? audio.subarray(0, 4).toString("hex") === "1a45dfa3"
            : type === "audio/ogg"
              ? audio.toString("ascii", 0, 4) === "OggS"
              : type === "audio/mp4" &&
                audio.toString("ascii", 4, 8) === "ftyp";
      ensure(signature, "Audio content does not match its declared format");
      ensure(!busy, "Local speech engine is busy. Retry shortly.", 429);
      busy = true;
      const abort = new AbortController();
      const closed = () => abort.abort();
      res.on("close", closed);
      try {
        const form = new FormData();
        form.set(
          "file",
          new Blob([audio], { type }),
          "recording." +
            {
              "audio/wav": "wav",
              "audio/webm": "webm",
              "audio/ogg": "ogg",
              "audio/mp4": "mp4",
            }[type],
        );
        form.set("language", speechBase(mode));
        form.set("translate", "false");
        form.set("response_format", "json");
        form.set("temperature", "0");
        form.set("temperature_inc", "0");
        const engineStarted = performance.now();
        const response = await fetcher(url + "/inference", {
          method: "POST",
          body: form,
          signal: AbortSignal.any([AbortSignal.timeout(180000), abort.signal]),
        });
        ensure(
          response.ok,
          "Local speech engine could not decode this recording. Try a shorter recording.",
          502,
        );
        const data = await response.json(),
          transcript = data.text?.replace(/\[(?:blank_audio|silence|no_speech)\]/gi, "").trim();
        ensure(
          transcript &&
            !/^\[(?:blank_audio|silence|no_speech)\]$/i.test(transcript),
          "No speech was recognized. Check input device and try again.",
        );
        ensure(
          transcript.length <= 10000,
          "Transcript exceeds the input limit",
        );
        res.set("Server-Timing", `asr;dur=${Math.round(performance.now() - engineStarted)}`);
        return {
          transcript,
          language_mode: mode,
          recognition_language: speechBase(mode),
          engine: "whisper.cpp",
          source: "local-mic",
          requires_review: true,
        };
      } catch (error) {
        if (error.status) throw error;
        const failure = new Error(
          "Local transcription unavailable or timed out. Check the speech container and retry.",
        );
        failure.status = 503;
        throw failure;
      } finally {
        busy = false;
        res.off("close", closed);
      }
    }),
  );
}
