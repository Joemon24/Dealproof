import { test } from "node:test";
import assert from "node:assert/strict";
import React, { act, useState } from "react";
import { JSDOM } from "jsdom";
import { loadComponent } from "./ui-loader.js";
import { createSpeechSession } from "../web/src/speechSession.js";
const { default: VoiceField } = await loadComponent("VoiceField");

test("native transcript input: typing, repeated desktop insertion, multiline paste, IME and stable focus across rerenders", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost" });
  const old = {
    window: globalThis.window,
    document: globalThis.document,
    act: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(dom.window, "isSecureContext", { value: true });
  let renderAgain, replaceValue;
  const changes = [];
  function Harness() {
    const [value, setValue] = useState("Existing typed text.\n"),
      [tick, setTick] = useState(0);
    renderAgain = () => setTick(tick + 1);
    replaceValue = setValue;
    return React.createElement(VoiceField, {
      label: "Transcript",
      value,
      onChange: (text, source) => {
        changes.push({ text, source });
        setValue(text);
      },
    });
  }
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => root.render(React.createElement(Harness)));
    const textarea = document.querySelector("textarea");
    const nativeSet = Object.getOwnPropertyDescriptor(
      dom.window.HTMLTextAreaElement.prototype,
      "value",
    ).set;
    const input = async (text, type = "insertText") =>
      act(async () => {
        nativeSet.call(textarea, text);
        textarea.dispatchEvent(
          new dom.window.InputEvent("input", {
            bubbles: true,
            inputType: type,
            data: text.split(" ").at(-1),
          }),
        );
      });
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    await input("Existing typed text.\nOrdinary typing.");
    assert.equal(changes.at(-1).text, textarea.value);
    const wispr = [...document.querySelectorAll("button")].find((b) =>
      b.textContent.includes("Wispr"),
    );
    await act(async () => wispr.click());
    assert.equal(document.activeElement, textarea);
    await input("Existing typed text.\nOrdinary typing. First");
    // External dictation changes DOM before it emits an event. Polling rerenders
    // must not reset this text or replace/remount the focused textarea.
    nativeSet.call(
      textarea,
      textarea.value + " sentence in full. दूसरी पंक्ति. ಕನ್ನಡ ಮಾತು.",
    );
    const inProgress = textarea.value;
    await act(async () => renderAgain());
    assert.equal(document.querySelector("textarea"), textarea);
    assert.equal(textarea.value, inProgress);
    assert.equal(document.activeElement, textarea);
    await input(inProgress);
    assert.equal(
      textarea.defaultValue,
      "Existing typed text.\n",
      "React must not rewrite the textarea default during native dictation",
    );
    assert.equal(changes.at(-1).source, "wispr-desktop");
    assert.equal(changes.at(-1).text, inProgress);
    await input(inProgress + " Another complete sentence.");
    assert.ok(changes.at(-1).text.endsWith("Another complete sentence."));
    const count = changes.length;
    await act(async () =>
      textarea.dispatchEvent(new dom.window.Event("change", { bubbles: true })),
    );
    assert.equal(changes.length, count);
    await act(async () => {
      textarea.blur();
      textarea.dispatchEvent(new dom.window.Event("paste", { bubbles: true }));
    });
    await input("Line one\nLine two\nಕನ್ನಡ ಮತ್ತು हिन्दी", "insertFromPaste");
    assert.equal(changes.at(-1).source, "pasted");
    assert.equal(changes.at(-1).text, "Line one\nLine two\nಕನ್ನಡ ಮತ್ತು हिन्दी");
    await act(async () => {
      textarea.value = "Programmatic native update. Full second sentence.";
      textarea.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    assert.equal(
      changes.at(-1).text,
      "Programmatic native update. Full second sentence.",
    );
    await act(async () => {
      textarea.dispatchEvent(
        new dom.window.InputEvent("beforeinput", {
          bubbles: true,
          inputType: "insertFromPaste",
        }),
      );
      textarea.value =
        "Native paste without React value tracking.\nTwo complete lines.";
      textarea.dispatchEvent(
        new dom.window.InputEvent("input", {
          bubbles: true,
          inputType: "insertFromPaste",
        }),
      );
    });
    assert.equal(changes.at(-1).source, "pasted");
    assert.equal(
      changes.at(-1).text,
      "Native paste without React value tracking.\nTwo complete lines.",
    );
    const beforeComposition = changes.length;
    await act(async () =>
      textarea.dispatchEvent(
        new dom.window.CompositionEvent("compositionstart", { bubbles: true }),
      ),
    );
    await input("ಅಪೂರ್ಣ");
    assert.equal(changes.length, beforeComposition);
    await act(async () => renderAgain());
    assert.equal(textarea.value, "ಅಪೂರ್ಣ");
    await act(async () => {
      nativeSet.call(textarea, "ಪೂರ್ಣ ವಾಕ್ಯ. दूसरा वाक्य।");
      textarea.dispatchEvent(
        new dom.window.CompositionEvent("compositionend", { bubbles: true }),
      );
    });
    assert.equal(changes.at(-1).text, "ಪೂರ್ಣ ವಾಕ್ಯ. दूसरा वाक्य।");
    await act(async () => replaceValue("Explicit sample replacement."));
    assert.equal(textarea.value, "Explicit sample replacement.");
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    globalThis.window = old.window;
    globalThis.document = old.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = old.act;
  }
});

function fixture({
  autoStart = true,
  startError,
  constructorError,
  ...options
} = {}) {
  let now = 0,
    next = 0;
  const timers = new Map(),
    instances = [],
    texts = [],
    interims = [],
    phases = [],
    errors = [],
    trace = [];
  const defer = (fn, ms) => {
    const key = ++next;
    timers.set(key, { fn, at: now + ms });
    return key;
  };
  const advance = (ms) => {
    const target = now + ms;
    while (true) {
      const due = [...timers]
        .filter(([, t]) => t.at <= target)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      now = due[1].at;
      due[1].fn();
    }
    now = target;
  };
  class Recognition {
    constructor() {
      if (constructorError) throw constructorError;
      instances.push(this);
    }
    start() {
      if (startError) throw startError;
      if (autoStart) this.onstart?.();
    }
    stop() {
      this.stopCalled = true;
    }
    abort() {
      this.aborted = true;
      this.onend?.();
    }
  }
  const run = createSpeechSession({
    Recognition,
    locale: "kn-IN",
    initialText: "Typed line.\n",
    onText: (text) => texts.push(text),
    onInterim: (text) => interims.push(text),
    onPhase: (phase) => phases.push(phase),
    onError: (code) => errors.push(code),
    debug: (event, detail) => trace.push({ event, ...detail }),
    defer,
    cancelDefer: (key) => timers.delete(key),
    ...options,
  });
  const result = (instance, results, index = 0) =>
    instance.onresult({
      resultIndex: index,
      results: results.map(([text, isFinal]) =>
        Object.assign([{ transcript: text }], { isFinal }),
      ),
    });
  return {
    run,
    instances,
    texts,
    interims,
    phases,
    errors,
    trace,
    advance,
    result,
    timers,
  };
}
test("microphone: final segments while continuous capture is live remain in Listening", () => {
  const f = fixture();
  f.run.start();
  const mic = f.instances[0];
  mic.onspeechend();
  f.result(mic, [["Dolo 650", true]]);
  assert.equal(f.phases.at(-1), "listening");
  f.run.stop();
  f.advance(3000);
  assert.equal(f.phases.at(-1), "stopped");
  assert.equal(f.texts.at(-1), "Typed line.\nDolo 650");
});

test("microphone: late final result after Stop is retained; interim never duplicates final text", () => {
  const f = fixture();
  f.run.start();
  const mic = f.instances[0];
  f.result(mic, [
    ["Dolo 650", true],
    ["eight", false],
  ]);
  assert.equal(f.texts.at(-1), "Typed line.\nDolo 650");
  f.result(
    mic,
    [
      ["Dolo 650", true],
      ["eight strips", true],
      ["next", false],
    ],
    1,
  );
  f.run.stop();
  assert.equal(f.phases.at(-1), "processing");
  f.result(
    mic,
    [
      ["Dolo 650", true],
      ["eight strips", true],
      ["next sentence complete", true],
    ],
    2,
  );
  mic.onend();
  assert.equal(
    f.texts.at(-1),
    "Typed line.\nDolo 650 eight strips next sentence complete",
  );
  assert.equal(f.phases.at(-1), "stopped");
  f.advance(1000);
  assert.equal(f.instances.length, 1);
  assert.equal(f.timers.size, 0);
});
test("microphone: diagnostic events distinguish detected audio from missing results; no silent waiting", () => {
  const f = fixture();
  f.run.start();
  const mic = f.instances[0];
  mic.onaudiostart();
  mic.onsoundstart();
  mic.onspeechstart();
  mic.onspeechend();
  f.advance(15000);
  assert.ok(f.errors.includes("no-results"));
  assert.ok(f.trace.some((e) => e.event === "audiostart"));
  assert.ok(f.trace.some((e) => e.event === "soundstart"));
  assert.ok(!f.trace.some((e) => e.event === "result"));
  mic.onnomatch();
  assert.equal(f.errors.at(-1), "no-match");
  f.result(mic, [["recognized sentence", true]]);
  assert.ok(f.trace.some((e) => e.event === "result"));
  f.run.stop();
  mic.onend();
  assert.equal(f.texts.at(-1), "Typed line.\nrecognized sentence");
});
test("microphone: permission/start exceptions, startup timeout and no-end stop timeout are visible and bounded", () => {
  for (const settings of [
    { startError: Object.assign(new Error(), { name: "NotAllowedError" }) },
    { constructorError: new TypeError() },
    { autoStart: false },
  ]) {
    const f = fixture(settings);
    f.run.start();
    if (settings.autoStart === false) f.advance(12000);
    assert.ok(f.errors.length);
    assert.ok(
      ["permission_denied", "recognition_error"].includes(f.phases.at(-1)),
    );
    f.advance(120000);
    assert.ok(f.instances.length <= 1);
    f.run.dispose();
    assert.equal(f.timers.size, 0);
  }
  const f = fixture();
  f.run.start();
  f.run.stop();
  f.advance(3000);
  assert.equal(f.phases.at(-1), "stopped");
  assert.ok(f.instances[0].aborted);
  assert.equal(f.instances.length, 1);
});
test("microphone: one instance, bounded end/no-speech restarts, permission denial and disposal never restart", () => {
  const f = fixture();
  f.run.start();
  f.run.start();
  assert.equal(f.instances.length, 1);
  for (let i = 0; i < 3; i++) {
    f.instances.at(-1).onerror({ error: "no-speech" });
    f.instances.at(-1).onend();
    f.advance(250);
  }
  assert.equal(f.instances.length, 3);
  assert.equal(f.phases.at(-1), "stopped");
  assert.ok(f.errors.includes("no-speech"));
  for (const code of [
    "not-allowed",
    "service-not-allowed",
    "network",
    "audio-capture",
  ]) {
    const e = fixture();
    e.run.start();
    e.instances[0].onerror({ error: code });
    e.advance(120000);
    assert.equal(e.instances.length, 1);
    assert.equal(e.errors[0], code);
  }
  const d = fixture();
  d.run.start();
  d.run.dispose();
  d.instances[0].onend();
  d.advance(120000);
  assert.equal(d.instances.length, 1);
  assert.equal(d.timers.size, 0);
});

test("controlled-input isolation: programmatic insertion is lost by the former onChange-only bridge", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost" });
  const old = {
    window: globalThis.window,
    document: globalThis.document,
    act: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = await import("react-dom/client");
  let bump;
  function FormerBridge() {
    const [value, setValue] = useState("First"),
      [tick, setTick] = useState(0);
    bump = () => setTick(tick + 1);
    return React.createElement("textarea", {
      value,
      onChange: (event) => setValue(event.target.value),
      "data-poll": tick,
    });
  }
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => root.render(React.createElement(FormerBridge)));
    const field = document.querySelector("textarea");
    await act(async () => {
      field.value = "First complete sentence. Another sentence.";
      field.dispatchEvent(
        new dom.window.InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
        }),
      );
      bump();
    });
    assert.equal(field.value, "First");
    console.log(
      "CONTROLLED INPUT REPRO: first word survives; later programmatic insertion is reset by a rerender. Current native/uncontrolled bridge retains full text in the regression above.",
    );
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    globalThis.window = old.window;
    globalThis.document = old.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = old.act;
  }
});

test("Kannada Start Listening uses kn-IN and reports native permission/language failures without backend calls or English fallback", async () => {
  const { voiceLocale } = await import("../web/src/voiceLocale.js");
  assert.equal(voiceLocale("kn").browserTag, "kn-IN");
  assert.equal(voiceLocale("kanglish").browserTag, "kn-IN");
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    fetch: globalThis.fetch,
    act: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(window, "isSecureContext", { value: true });
  let calls = 0;
  globalThis.fetch = () => {
    calls++;
    throw Error("Speech start must not call backend");
  };
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root"));
  try {
    for (const [name, code] of [
      ["NotAllowedError", "not-allowed"],
      ["NotSupportedError", "language-not-supported"],
    ]) {
      let instance;
      window.SpeechRecognition = class {
        constructor() {
          instance = this;
        }
        start() {
          throw Object.assign(new Error("Access denied"), { name });
        }
        abort() {}
      };
      await act(async () =>
        root.render(
          React.createElement(VoiceField, {
            key: name,
            label: "Transcript",
            value: "",
            onChange: () => {},
            languageMode: "kn",
            interfaceLanguage: "kn",
          }),
        ),
      );
      await act(async () => document.querySelectorAll("button")[1].click());
      assert.equal(instance.lang, "kn-IN");
      assert.ok(
        document.querySelector('[role="alert"]').textContent.includes(code),
      );
      assert.ok(
        document.querySelector('[role="alert"]').textContent.includes("kn-IN"),
      );
      assert.equal(calls, 0);
    }
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, {
      window: previous.window,
      document: previous.document,
      fetch: previous.fetch,
      IS_REACT_ACT_ENVIRONMENT: previous.act,
    });
  }
});
test("catalog phrase hints and ASR alternatives are optional and never silently replace the raw first hypothesis", () => {
  let instance;
  const spoken = [],
    alternatives = [];
  class Recognition {
    constructor() {
      instance = this;
      this.phrases = [];
    }
    start() {
      this.onstart();
    }
    stop() {
      this.onend();
    }
    abort() {}
  }
  class Phrase {
    constructor(phrase, boost) {
      this.phrase = phrase;
      this.boost = boost;
    }
  }
  const run = createSpeechSession({
    Recognition,
    Phrase,
    phraseHints: ["Dolo 650 mg"],
    locale: "hi-IN",
    initialText: "",
    onText: (t) => spoken.push(t),
    onInterim: () => {},
    onPhase: () => {},
    onError: () => {},
    onAlternatives: (a) => alternatives.push(a),
  });
  run.start();
  assert.equal(instance.maxAlternatives, 5);
  assert.equal(instance.phrases[0].phrase, "Dolo 650 mg");
  instance.onresult({
    resultIndex: 0,
    results: [
      Object.assign([{ transcript: "12650" }, { transcript: "Dolo 650" }], {
        isFinal: true,
      }),
    ],
  });
  assert.equal(spoken.at(-1), "12650");
  assert.deepEqual(alternatives.at(-1), ["Dolo 650"]);
  run.stop();
  run.dispose();
});

test("unsupported phrase hints retry once without hints, retaining Kannada locale", async () => {
  const instances = [];
  class Recognition {
    constructor() {
      instances.push(this);
      this.phrases = [];
    }
    start() {
      this.onstart();
    }
    abort() {
      this.onend();
    }
    stop() {
      this.onend();
    }
  }
  class Phrase {
    constructor(text) {
      this.phrase = text;
    }
  }
  const errors = [];
  const run = createSpeechSession({
    Recognition,
    Phrase,
    phraseHints: ["Dolo 650"],
    locale: "kn-IN",
    initialText: "",
    onText: () => {},
    onInterim: () => {},
    onPhase: () => {},
    onError: (e) => errors.push(e),
  });
  run.start();
  instances[0].onerror({ error: "phrases-not-supported" });
  await new Promise((resolve) => setTimeout(resolve, 270));
  assert.equal(instances.length, 2);
  assert.equal(instances[1].lang, "kn-IN");
  assert.deepEqual(instances[1].phrases, []);
  assert.deepEqual(errors, []);
  run.stop();
  run.dispose();
});

test("browser draft appears inside the editable field, updates in place and cannot overwrite edits after cancel", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost" });
  const old = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  Object.defineProperty(window, "isSecureContext", { value: true });
  let instance;
  window.webkitSpeechRecognition = class {
    constructor() {
      instance = this;
    }
    start() {
      this.onstart();
    }
    stop() {}
    abort() {
      this.aborted = true;
    }
  };
  const values = [];
  function Harness() {
    const [value, setValue] = useState("Start");
    return React.createElement(VoiceField, {
      label: "Transcript",
      value,
      onChange: (text) => {
        values.push(text);
        setValue(text);
      },
    });
  }
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root"));
  const result = (entries) =>
    act(async () =>
      instance.onresult({
        resultIndex: 0,
        results: entries.map(([text, isFinal]) =>
          Object.assign([{ transcript: text }], { isFinal }),
        ),
      }),
    );
  try {
    await act(async () => root.render(React.createElement(Harness)));
    await act(async () => document.querySelectorAll("button")[1].click());
    const field = document.querySelector("textarea");
    assert.equal(field.readOnly, false);
    assert.equal(instance.interimResults && instance.continuous, true);
    await result([["Do", false]]);
    assert.equal(field.value, "Start Do");
    assert.deepEqual(values, []);
    await result([["Dolo 650", false]]);
    assert.equal(field.value, "Start Dolo 650");
    await result([
      ["Dolo 650", true],
      ["two", false],
    ]);
    await result([
      ["Dolo 650", true],
      ["two strips", false],
    ]);
    assert.equal(field.value, "Start Dolo 650 two strips");
    assert.deepEqual(values, ["Start Dolo 650"]);
    await act(async () => {
      field.value = "User corrected the transcript";
      field.dispatchEvent(
        new dom.window.InputEvent("input", { bubbles: true }),
      );
    });
    assert.ok(instance.aborted);
    await result([["old result", true]]);
    assert.equal(field.value, "User corrected the transcript");
    await act(async () => document.querySelectorAll("button")[1].click());
    await result([["another draft", false]]);
    await act(async () =>
      [...document.querySelectorAll("button")]
        .find((b) => b.textContent === "Cancel dictation")
        .click(),
    );
    assert.equal(field.value, "User corrected the transcript");
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, old);
  }
});
