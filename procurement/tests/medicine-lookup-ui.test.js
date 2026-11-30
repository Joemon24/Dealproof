import test from "node:test";
import assert from "node:assert/strict";
import React, { act } from "react";
import { JSDOM } from "jsdom";
import { loadComponent } from "./ui-loader.js";

const { default: MedicineLookup } = await loadComponent("MedicineLookup");

test("supplier changes abort a pending lookup and stale responses never replace the new catalog", async () => {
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
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root"));
  const pending = [];
  const api = (_, body, _method, signal) =>
    new Promise((resolve) => pending.push({ body, signal, resolve }));
  const render = (wholesalerId) =>
    act(async () =>
      root.render(
        React.createElement(MedicineLookup, {
          text: "Dolo",
          language: "hi",
          wholesalerId,
          api,
        }),
      ),
    );
  const waitForDebounce = () =>
    act(async () => new Promise((resolve) => setTimeout(resolve, 500)));
  const answer = (name) => ({
    original_transcript: "Dolo",
    mentions: [
      {
        start: 0,
        spoken_text: "Dolo",
        selected_medicine_id: null,
        candidates: [{ medicine_id: "p1", name, source: "DealProof" }],
      },
    ],
  });
  try {
    await render("w1");
    await waitForDebounce();
    await render("w2");
    assert.ok(pending[0].signal.aborted);
    await waitForDebounce();
    assert.equal(pending[1].body.wholesaler_id, "w2");
    await act(async () => pending[1].resolve(answer("Current result")));
    await act(async () => pending[0].resolve(answer("Old result")));
    assert.match(document.body.textContent, /Current result/);
    assert.doesNotMatch(document.body.textContent, /Old result/);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, old);
  }
});
