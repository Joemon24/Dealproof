import {
  Inventory,
  NotificationPage,
  OrderList,
  isAccepted,
  lowStock,
} from "./WorkLists.jsx";
import { Brand, NotFound, SiteFooter, ThemeToggle } from "./SiteChrome.jsx";
import { speechChoices } from "../../shared/speech-languages.js";
import MedicineLookup from "./MedicineLookup.jsx";
import { demoOrders } from "../../shared/demo-orders.js";
import PurchaseOrderLedger, {
  orderReference,
  istDate,
  proposalTotals,
} from "./PurchaseOrderLedger.jsx";
import { formatMoney } from "../../shared/money.js";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import VoiceField from "./VoiceField.jsx";
import {
  languageChoices,
  translate,
  notificationText,
} from "../../shared/localization.js";
import { voiceLocale } from "./voiceLocale.js";
import "./style.css";
import "./procurement.css";
import "./theme.css";
const money = formatMoney;
const requestKey = () => crypto.randomUUID();
const storage = {
  get() {
    try {
      return JSON.parse(sessionStorage.getItem("dealproof-session"));
    } catch {
      return null;
    }
  },
  set(value) {
    try {
      value
        ? sessionStorage.setItem("dealproof-session", JSON.stringify(value))
        : sessionStorage.removeItem("dealproof-session");
    } catch {}
  },
};
function LanguageSelect({ value, onChange, label, choices = languageChoices }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {choices.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}
function ReadBack({ text, language }) {
  const [notice, setNotice] = useState(""),
    [playing, setPlaying] = useState(false);
  const utterance = useRef(null),
    t = (key) => translate(language, key);
  useEffect(() => {
    setPlaying(false);
    return () => {
      utterance.current = null;
      window.speechSynthesis?.cancel();
    };
  }, [text, language]);
  return (
    <div className="actions">
      <button
        className="secondary"
        onClick={() => {
          const synth = window.speechSynthesis;
          if (playing) {
            synth?.cancel();
            utterance.current = null;
            setPlaying(false);
            return;
          }
          if (!synth) return setNotice(t("no_voice"));
          const locale = voiceLocale(language).browserTag;
          const voice = synth
            .getVoices()
            .find((value) =>
              value.lang.toLowerCase().startsWith(locale.slice(0, 2)),
            );
          if (!voice) return setNotice(t("no_voice"));
          synth.cancel();
          const next = new SpeechSynthesisUtterance(text);
          utterance.current = next;
          next.lang = locale;
          next.voice = voice;
          next.onend = () => {
            if (utterance.current === next) {
              setPlaying(false);
              utterance.current = null;
            }
          };
          next.onerror = () => {
            if (utterance.current === next) {
              setPlaying(false);
              utterance.current = null;
              setNotice(t("no_voice"));
            }
          };
          try {
            synth.speak(next);
            setPlaying(true);
            setNotice("");
          } catch {
            setPlaying(false);
            setNotice(t("no_voice"));
          }
        }}
      >
        {t(playing ? "stop_audio" : "read_back")}
      </button>
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

function App() {
  const [session, setSession] = useState(storage.get),
    [validated, setValidated] = useState(false);
  const [demo, setDemo] = useState({ enabled: false }),
    [view, setView] = useState("overview"),
    [menu, setMenu] = useState(false);
  const [orders, setOrders] = useState([]),
    [notifications, setNotifications] = useState([]),
    [suppliers, setSuppliers] = useState([]),
    [catalog, setCatalog] = useState([]),
    [packs, setPacks] = useState([]);
  const [order, setOrder] = useState(null),
    [shortages, setShortages] = useState([]),
    [stock, setStock] = useState([]),
    [ledger, setLedger] = useState(null),
    [alternative, setAlternative] = useState(null),
    [prefill, setPrefill] = useState(null),
    [voiceStats, setVoiceStats] = useState(null),
    [reorderPlan, setReorderPlan] = useState(null),
    [expiryAlerts, setExpiryAlerts] = useState(null),
    [supplierScores, setSupplierScores] = useState(null);
  const [homeDetails, setHomeDetails] = useState({});
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [onboarding, setOnboarding] = useState("en");
  const language = session?.user.preferred_language ?? "en",
    t = (key) => translate(language, key),
    retailer = session?.user.role === "retailer";
  const token = session?.token;
  const activeToken = useRef(token);
  activeToken.current = token;
  const resetWorkspace = useCallback(() => {
    setValidated(false);
    setNotice("");
    setMenu(false);
    setOrders([]);
    setHomeDetails({});
    setNotifications([]);
    setOrder(null);
    setShortages([]);
    setStock([]);
    setLedger(null);
    setAlternative(null);
    setPrefill(null);
    setVoiceStats(null);
    setReorderPlan(null);
    setExpiryAlerts(null);
    setSupplierScores(null);
    setView("overview");
  }, []);
  const api = useCallback(
    async (path, body, method, signal) => {
      const res = await fetch(`/api${path}`, {
        signal,
        method: method || (body === undefined ? "GET" : "POST"),
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body === undefined
            ? {}
            : {
                "Content-Type":
                  body instanceof Blob ? body.type : "application/json",
              }),
        },
        body:
          body === undefined
            ? undefined
            : body instanceof Blob
              ? body
              : JSON.stringify(body),
      });
      const data = await res.json();
      if (
        path !== "/login" &&
        path !== "/demo-config" &&
        token !== activeToken.current
      ) {
        throw Error("Session changed; retry in the current account");
      }
      if (!res.ok) {
        if (res.status === 401 && path !== "/login") {
          storage.set(null);
          setSession(null);
          resetWorkspace();
        }
        throw Error(data.error || "Request failed");
      }
      return data;
    },
    [token],
  );
  useEffect(() => {
    api("/demo-config")
      .then(setDemo)
      .catch((e) => setError(e.message));
  }, [api]);
  const refresh = useCallback(async () => {
    if (!token) return;
    const isRetailer = session?.user?.role === "retailer";
    const [o, n, vs, ss, roleInsight, inventory] = await Promise.all([
      api("/orders"),
      api("/notifications"),
      api("/voice-stats").catch(() => null),
      api("/supplier-scores").catch(() => null),
      (isRetailer ? api("/reorder-suggestions") : api("/expiry-alerts")).catch(
        () => null,
      ),
      isRetailer ? null : api("/inventory").catch(() => null),
    ]);
    if (activeToken.current !== token) return;
    setOrders(o);
    setNotifications(n);
    setVoiceStats(vs);
    setSupplierScores(ss);
    if (isRetailer) {
      setReorderPlan(roleInsight);
      setExpiryAlerts(null);
    } else {
      setExpiryAlerts(roleInsight);
      if (inventory) setStock(inventory);
      setReorderPlan(null);
    }
  }, [api, token, session?.user?.role]);
  useEffect(() => {
    if (!token) return;
    let alive = true;
    (async () => {
      try {
        const user = await api("/me");
        if (!alive) return;
        setSession((current) => {
          if (!current) return current;
          const next = { ...current, user };
          storage.set(next);
          return next;
        });
        const [s, c, p] = await Promise.all([
          api("/wholesalers"),
          api("/catalog"),
          api("/languages"),
        ]);
        if (!alive) return;
        setSuppliers(s);
        setCatalog(c);
        setPacks(p);
        await refresh();
        if (alive && activeToken.current === token) setValidated(true);
      } catch (e) {
        if (alive) setError(e.message);
      }
    })();
    const timer = setInterval(
      () => refresh().catch((e) => setError(e.message)),
      10000,
    );
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [token, api, refresh]);
  async function task(fn, success) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      if (success) setNotice(success);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function login(email, password) {
    const next = await api("/login", { email, password });
    storage.set(next);
    resetWorkspace();
    setSession(next);
  }
  async function chooseLanguage(value) {
    const user = await api("/me/language", { language_mode: value }, "PUT");
    const next = { ...session, user };
    storage.set(next);
    setSession(next);
    await refresh();
    setNotice("Language preference saved.");
  }
  async function openOrder(id) {
    const data = await api(`/orders/${id}`);
    setOrder(data);
    setView("detail");
    setMenu(false);
  }
  async function navigate(next) {
    setMenu(false);
    setError("");
    await task(async () => {
      if (next === "unavailable") setShortages(await api("/unavailable"));
      if (next === "inventory") {
        const [inv, exp] = await Promise.all([
          api("/inventory"),
          api("/expiry-alerts").catch(() => null),
        ]);
        setStock(inv);
        setExpiryAlerts(exp);
      }
      if (next === "ledger") setLedger(await api("/ledger"));
      if (next === "notifications")
        setNotifications(await api("/notifications"));
      if (next === "new_order") {
        setAlternative(null);
        setPrefill(null);
      }
      setView(next);
    });
  }
  async function markRead(ids) {
    if (ids.length) {
      const capturedIds = [...new Set(ids)];
      for (let start = 0; start < capturedIds.length; start += 200) {
        await api("/notifications/read", {
          ids: capturedIds.slice(start, start + 200),
        });
      }
      await refresh();
    }
  }
  const recentOrders = (
    retailer ? orders : orders.filter((order) => order.status === "delivered")
  ).slice(0, 5);
  const recentKey = JSON.stringify(
    recentOrders.map((order) => [
      order.id,
      order.version,
      order.updated_at,
      order.status,
    ]),
  );
  useEffect(() => {
    if (!validated || view !== "overview") return;
    const abort = new AbortController();
    Promise.allSettled(
      JSON.parse(recentKey).map(([id]) =>
        api(`/orders/${id}`, undefined, "GET", abort.signal),
      ),
    ).then((results) => {
      if (!abort.signal.aborted)
        setHomeDetails(
          Object.fromEntries(
            results
              .filter((r) => r.status === "fulfilled")
              .map((r) => [r.value.id, r.value]),
          ),
        );
    });
    return () => abort.abort();
  }, [api, recentKey, validated, view]);
  const openFromList = (id) => task(() => openOrder(id));
  const pageTitle = !session
    ? "Sign in"
    : !validated
      ? "Loading workspace"
      : !session.user.preferred_language
        ? t("choose_language")
        : view === "detail"
          ? order
            ? orderReference(
                order.id,
                orders.map((item) => item.id),
              )
            : "Order detail"
          : t(view);
  useEffect(() => {
    document.title = `${pageTitle} | DealProof`;
    document.documentElement.lang =
      { hinglish: "en", kanglish: "en" }[language] ?? language;
  }, [pageTitle, language]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);
  const goHome = (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    window.scrollTo(0, 0);
    navigate("overview");
  };
  if (!session)
    return (
      <div className="public-shell">
        <header className="public-header">
          <Brand />
          <ThemeToggle />
        </header>
        <main className="login">
          <section className="login-story">
            <p className="eyebrow">PHARMACY PROCUREMENT</p>
            <h1>
              Speak your order.
              <br />
              <em>Verify every line.</em>
            </h1>
            <p>
              Dictate in your language, review the exact medicines, and share
              one order record with your distributor.
            </p>
            <div className="login-features">
              <span>Voice ordering</span>
              <span>Medicine review</span>
              <span>Shared ledger</span>
            </div>
          </section>
          <section className="login-form">
            <h2>Sign in</h2>
            <p>Open your retailer or distributor workspace.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                task(() => login(data.get("email"), data.get("password")));
              }}
            >
              <label>
                Email
                <input
                  type="email"
                  name="email"
                  required
                  placeholder="you@pharmacy.example"
                  autoComplete="username"
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  name="password"
                  required
                  placeholder="Enter your password"
                  autoComplete="current-password"
                />
              </label>
              <button disabled={busy}>
                {busy ? "Signing in…" : "Sign in"}
              </button>
            </form>
            {demo.enabled && (
              <details>
                <summary>Demo access · illustrative data</summary>
                {demo.accounts.map((account) => (
                  <button
                    className="secondary"
                    disabled={busy}
                    key={account.role}
                    onClick={() =>
                      task(() => login(account.email, account.password))
                    }
                  >
                    Try {account.role} demo
                  </button>
                ))}
                <p>Demo password: {demo.accounts[0]?.password}</p>
              </details>
            )}
            {error && (
              <p className="alert error" role="alert">
                {error}
              </p>
            )}
          </section>
        </main>
        <SiteFooter contact={demo.contact} />
      </div>
    );
  if (!validated)
    return (
      <main className="public-shell session-loading">
        <header className="public-header">
          <Brand />
          <ThemeToggle />
        </header>
        <p role="status">Checking session and loading workspace…</p>
        {error && <p role="alert">{error}</p>}
        <button
          onClick={() => {
            storage.set(null);
            setSession(null);
          }}
        >
          Return to sign in
        </button>
      </main>
    );
  const nav = [
    "overview",
    ...(retailer ? ["new_order"] : ["inventory"]),
    retailer ? "orders" : "incoming",
    ...(retailer ? ["unavailable"] : []),
    "notifications",
    "ledger",
  ];
  const workspaceNav = (
    <nav aria-label="Workspace">
      {nav.map((item) => (
        <button
          key={item}
          onClick={() => navigate(item)}
          aria-current={view === item ? "page" : undefined}
          className={view === item ? "active" : ""}
        >
          {t(item)}
          {item === "notifications" && notifications.some((n) => n.unread) && (
            <span>{notifications.filter((n) => n.unread).length}</span>
          )}
        </button>
      ))}
    </nav>
  );
  return (
    <div className="commercial-app">
      <aside className="sidebar">
        <Brand onHome={goHome} />
        <div className="workspace">
          <small>{t(session.user.role)}</small>
          <strong>{session.user.email}</strong>
        </div>
        {workspaceNav}
      </aside>
      <div className="main-shell">
        <header
          className="topbar"
          onKeyDown={(event) => {
            if (event.key === "Escape" && menu) {
              setMenu(false);
              document.getElementById("workspace-menu-toggle")?.focus();
            }
          }}
        >
          <div className="mobile-brand">
            <Brand onHome={goHome} />
          </div>
          <button
            type="button"
            className="secondary mobile-menu"
            id="workspace-menu-toggle"
            aria-expanded={menu}
            aria-controls="mobile-workspace-nav"
            onClick={() => setMenu(!menu)}
          >
            {menu ? "Close menu" : "Menu"}
          </button>
          <div className="topbar-settings">
            <ThemeToggle />
            <LanguageSelect
              value={language}
              onChange={(value) => task(() => chooseLanguage(value))}
              label={t("interface_language")}
            />
            <button
              className="secondary"
              onClick={() => {
                window.speechSynthesis?.cancel();
                storage.set(null);
                setSession(null);
                resetWorkspace();
              }}
            >
              {t("signout")}
            </button>
          </div>
          <div
            className="mobile-navigation"
            id="mobile-workspace-nav"
            hidden={!menu}
          >
            {workspaceNav}
          </div>
        </header>
        {demo.enabled && session && (
          <div className="demo-role-bar">
            <span>Demo workspace</span>
            {demo.accounts?.map((acc) => (
              <button
                key={acc.email}
                className={
                  session.user.email === acc.email ? "primary" : "secondary"
                }
                disabled={busy || session.user.email === acc.email}
                onClick={() => task(() => login(acc.email, acc.password))}
              >
                {acc.role === "retailer" ? "Retailer" : "Distributor"}
                {session.user.email === acc.email && " ✓"}
              </button>
            ))}
          </div>
        )}
        <main className="content">
          {busy && <p role="status">{t("processing")}</p>}
          {notice && (
            <p className="alert success" role="status">
              {notice}
            </p>
          )}
          {error && (
            <div className="alert error" role="alert">
              {t("error")}
              <br />
              <span>{error}</span>
            </div>
          )}
          {!session.user.preferred_language ? (
            <section className="panel">
              <h1>{t("choose_language")}</h1>
              <LanguageSelect
                value={onboarding}
                onChange={setOnboarding}
                label="Choose your interface language"
              />
              <button
                disabled={busy}
                onClick={() => task(() => chooseLanguage(onboarding))}
              >
                {t("save")}
              </button>
            </section>
          ) : (
            <>
              {view === "overview" && (
                <section className="overview-grid">
                  <header className="overview-heading">
                    <div>
                      <h1>{t("overview")}</h1>
                      <p>
                        {retailer
                          ? "Order medicines and follow deliveries."
                          : "Review incoming orders and manage stock."}
                      </p>
                    </div>
                    <button
                      onClick={() =>
                        navigate(retailer ? "new_order" : "incoming")
                      }
                    >
                      {t(retailer ? "new_order" : "incoming")}
                    </button>
                  </header>
                  <div className="home-summary">
                    {(retailer
                      ? [
                          [
                            "Waiting for confirmation",
                            orders.filter((o) =>
                              [
                                "awaiting_distributor",
                                "awaiting_acceptance",
                              ].includes(o.status),
                            ).length,
                            "orders",
                          ],
                          [
                            "Confirmed orders",
                            orders.filter(isAccepted).length,
                            "orders",
                          ],
                          ["Out of stock", null, "unavailable"],
                        ]
                      : [
                          [
                            "New orders",
                            orders.filter(
                              (o) => o.status === "awaiting_distributor",
                            ).length,
                            "incoming",
                          ],
                          [
                            "Need your action",
                            orders.filter((o) =>
                              ["awaiting_distributor", "confirmed"].includes(
                                o.status,
                              ),
                            ).length,
                            "incoming",
                          ],
                          [
                            "Low-stock batches",
                            stock.filter(lowStock).length,
                            "inventory",
                          ],
                          [
                            "Expiring batches",
                            expiryAlerts?.alerts?.filter((row) => !row.expired)
                              .length ?? null,
                            "inventory",
                          ],
                        ]
                    ).map(([label, count, target]) => (
                      <button
                        type="button"
                        className="secondary"
                        key={label}
                        onClick={() => navigate(target)}
                      >
                        <span>{label}</span>
                        {count !== null && <strong>{count}</strong>}
                      </button>
                    ))}
                  </div>
                  {retailer && reorderPlan?.suggestions?.length > 0 && (
                    <section className="home-section">
                      <h2>Order again</h2>
                      {reorderPlan.suggestions.slice(0, 3).map((item) => (
                        <div key={item.product_id} className="draft-line">
                          <strong>
                            {item.name} {item.strength}
                          </strong>{" "}
                          · Avg {item.avg_quantity} {item.unit} ({item.urgency})
                          <br />
                          <small>
                            {item.last_wholesaler}:{" "}
                            {item.last_wholesaler_available} {item.unit} in
                            stock
                            {item.best_alternative
                              ? ` · Alt: ${item.best_alternative.wholesaler_name} (${item.best_alternative.available} ${item.unit})`
                              : ""}
                          </small>
                          <div>
                            <button
                              className="secondary"
                              disabled={busy}
                              onClick={() => {
                                setAlternative(null);
                                setPrefill({
                                  supplierId:
                                    item.best_alternative?.wholesaler_id ??
                                    item.last_wholesaler_id,
                                  transcript: item.suggested_text,
                                });
                                setView("new_order");
                              }}
                            >
                              Start reorder
                            </button>
                          </div>
                        </div>
                      ))}
                    </section>
                  )}
                  {!retailer && expiryAlerts?.alerts?.length > 0 && (
                    <section className="home-section">
                      <h2>Expiry alerts</h2>
                      <ul className="compact-list">
                        {expiryAlerts.alerts.slice(0, 3).map((row) => (
                          <li key={row.inventory_id}>
                            <strong>
                              {row.name} {row.strength}
                            </strong>
                            <span>
                              {row.expired
                                ? "Expired"
                                : `Expires in ${row.days_until_expiry} days`}{" "}
                              · {row.expiry}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <button
                        className="secondary"
                        onClick={() => navigate("inventory")}
                      >
                        View inventory
                      </button>
                    </section>
                  )}
                  <section className="overview-recent">
                    <h2>{retailer ? "Recent orders" : "Recently delivered"}</h2>
                    <OrderList
                      orders={recentOrders}
                      detailById={homeDetails}
                      {...{ t, suppliers, retailer }}
                      open={openFromList}
                    />
                  </section>
                  {(voiceStats || supplierScores?.wholesalers?.length) && (
                    <details className="workspace-details">
                      <summary>More about your workspace</summary>
                      {voiceStats && (
                        <p>
                          Voice orders: {voiceStats.voice_orders} · Verified
                          records: {voiceStats.hash_chained_orders}
                        </p>
                      )}
                      {supplierScores?.wholesalers?.length > 0 && (
                        <>
                          <h2>Stock availability</h2>
                          {supplierScores.wholesalers.map((row) => (
                            <p key={row.wholesaler_id}>
                              {row.name} · {row.in_stock_skus} of{" "}
                              {row.listed_skus} medicines in stock
                            </p>
                          ))}
                        </>
                      )}
                    </details>
                  )}
                </section>
              )}
              {["orders", "incoming"].includes(view) && (
                <>
                  <h1>{t(view)}</h1>
                  <OrderList
                    orders={orders}
                    {...{ t, suppliers, retailer }}
                    detailById={homeDetails}
                    filters
                    open={openFromList}
                  />
                </>
              )}
              {view === "new_order" && (
                <NewOrder
                  key={
                    alternative
                      ? `${alternative.source_order_id}-${alternative.product_id}`
                      : prefill
                        ? `${prefill.supplierId}-${prefill.transcript}`
                        : "new"
                  }
                  {...{
                    api,
                    catalog,
                    suppliers,
                    packs,
                    language,
                    t,
                    busy,
                    task,
                    alternative,
                    prefill,
                    orders,
                  }}
                  onSubmitted={async (data) => {
                    setOrder(data);
                    setView("detail");
                    await refresh();
                    setNotice("Order submitted for distributor review.");
                  }}
                />
              )}
              {view === "detail" && order && (
                <OrderDetail
                  key={`${order.id}-${order.version}`}
                  {...{ order, api, language, t, retailer, busy, task }}
                  knownOrderIds={orders.map((item) => item.id)}
                  onUpdate={async (data) => {
                    setOrder(data);
                    await refresh();
                  }}
                />
              )}
              {view === "notifications" && (
                <NotificationPage
                  {...{ notifications, t, busy }}
                  mark={(ids) =>
                    task(() => markRead(ids), "Notifications marked as read.")
                  }
                  open={(n) =>
                    task(async () => {
                      if (n.unread) await markRead([n.id]);
                      await openOrder(n.order_id);
                    })
                  }
                />
              )}
              {view === "unavailable" && (
                <>
                  <h1>{t("unavailable")}</h1>
                  <p>
                    Find another supplier for medicines that were out of stock.
                  </p>
                  {!shortages.length && <p>{t("empty")}</p>}
                  {shortages.map((item) => (
                    <section
                      className="panel"
                      key={`${item.source_order_id}-${item.product_id}`}
                    >
                      <h2>
                        {item.name} {item.strength}
                      </h2>
                      <p>
                        {item.pack_size} · {item.unit}
                      </p>
                      <p>
                        {t("requested")}: {item.requested} ·{" "}
                        {t("confirmed_quantity")}: {item.proposed} ·{" "}
                        {t("shortage")}: {item.shortage}
                      </p>
                      <p>
                        Original distributor:{" "}
                        {
                          suppliers.find(
                            (s) => s.id === item.original_distributor,
                          )?.name
                        }{" "}
                        · {orderReference(item.source_order_id)}
                      </p>
                      <p>
                        Pending alternative orders: {item.pending} · Accepted
                        coverage: {item.accepted} · Unresolved:{" "}
                        {item.unresolved}
                      </p>
                      {item.alternatives.map((s) => (
                        <div key={s.id} className="alternative">
                          <p>
                            {s.name} · {t("available")}: {s.available} ·{" "}
                            {money(s.price_paise)} / {item.unit}
                          </p>
                          <button
                            className="secondary"
                            disabled={busy || !item.unresolved}
                            onClick={() => {
                              setAlternative({ ...item, supplier: s });
                              setView("new_order");
                            }}
                          >
                            Review separate order for{" "}
                            {Math.min(item.unresolved, s.available)} {item.unit}
                          </button>
                        </div>
                      ))}
                    </section>
                  ))}
                </>
              )}
              {view === "inventory" && (
                <Inventory
                  {...{ stock, api, t, task, busy, expiryAlerts }}
                  onUpdate={async (nextStock) => {
                    setStock(nextStock);
                    setExpiryAlerts(
                      await api("/expiry-alerts").catch(() => null),
                    );
                  }}
                />
              )}
              {view === "ledger" && ledger && (
                <section>
                  <h1>{t("ledger")}</h1>
                  <OrderList
                    orders={ledger.entries}
                    {...{ t, suppliers, retailer }}
                    filters
                    ledger
                    open={openFromList}
                  />
                </section>
              )}
            </>
          )}
        </main>
        <SiteFooter contact={demo.contact} onHome={goHome} />
      </div>
    </div>
  );
}
function NewOrder({
  api,
  catalog,
  suppliers,
  packs,
  language,
  t,
  busy,
  task,
  alternative,
  prefill,
  orders = [],
  onSubmitted,
}) {
  const [supplier, setSupplier] = useState(
    alternative?.supplier.id ?? prefill?.supplierId ?? suppliers[0]?.id ?? "",
  );
  const [mode, setMode] = useState(language),
    [text, setText] = useState(prefill?.transcript ?? ""),
    [source, setSource] = useState("typed"),
    [recording, setRecording] = useState(false);
  const [draft, setDraft] = useState(null),
    [rows, setRows] = useState([]),
    [listings, setListings] = useState([]),
    [address, setAddress] = useState(""),
    [notes, setNotes] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [base, setBase] = useState("");
  const key = useRef(requestKey());
  useEffect(() => {
    let alive = true;
    api(`/inventory?wholesaler_id=${encodeURIComponent(supplier)}`)
      .then((data) => {
        if (alive) setListings(data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api, supplier]);
  useEffect(() => {
    if (alternative) {
      const product = catalog.find((p) => p.id === alternative.product_id);
      setRows([
        {
          ...product,
          product_id: product.id,
          product_name: product.name,
          quantity: Math.min(
            alternative.unresolved,
            alternative.supplier.available,
          ),
          unit: product.unit,
        },
      ]);
      setText(`Shortage order for ${alternative.name} ${alternative.strength}`);
      setDraft({ issues: [] });
    }
  }, [alternative, catalog]);
  const listing = (product) => listings.find((l) => l.product_id === product);
  const change = (index, patch) => {
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
    setReviewed(false);
    key.current = requestKey();
  };
  const valid =
    rows.length > 0 &&
    rows.every(
      (row) =>
        row.product_id &&
        Number.isInteger(row.quantity) &&
        row.quantity > 0 &&
        row.unit === catalog.find((p) => p.id === row.product_id)?.unit &&
        listing(row.product_id),
    );
  return (
    <section className="voice-workspace">
      <h1>{t("new_order")}</h1>
      <section className="voice-setup">
        <div className="list-filters">
          <label>
            {t("supplier")}
            <select
              disabled={Boolean(alternative)}
              value={supplier}
              onChange={(e) => {
                setSupplier(e.target.value);
                setDraft(null);
                setRows([]);
                setBase("");
                setReviewed(false);
                key.current = requestKey();
              }}
            >
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <LanguageSelect
            choices={speechChoices}
            value={mode}
            onChange={(value) => {
              if (!alternative) {
                setDraft(null);
                setRows([]);
              }
              setReviewed(false);
              setMode(value);
            }}
            label={t("language")}
          />
        </div>
        <VoiceField
          prominent
          label={t("transcript")}
          placeholder="For example: Dolo 650, two strips"
          speechApi={api}
          phraseHints={listings.map((p) => `${p.name} ${p.strength}`)}
          value={text}
          languageMode={mode}
          interfaceLanguage={language}
          disabled={busy}
          onRecordingChange={setRecording}
          onChange={(value, origin) => {
            if (!alternative) {
              setDraft(null);
              setRows([]);
            }
            setText(value);
            setSource(origin);
            setReviewed(false);
          }}
        />
        <MedicineLookup
          api={api}
          text={text}
          language={mode}
          wholesalerId={supplier || undefined}
          recording={recording}
          onUseSku={(id, evidence) => {
            const product = catalog.find((p) => p.id === id);
            if (!product) return;
            setDraft((current) => current ?? { issues: [] });
            setRows((current) =>
              current.some((row) => row.product_id === id)
                ? current
                : [
                    ...current,
                    {
                      ...product,
                      product_id: id,
                      product_name: product.name,
                      quantity: null,
                      evidence: [evidence],
                    },
                  ],
            );
            setReviewed(false);
            key.current = requestKey();
          }}
        />
        <p className="voice-example">
          Try saying “Send me 10 strips of Dolo 650 and 5 strips of Allegra
          120.”
        </p>
        <button
          disabled={busy || recording || !text.trim()}
          onClick={() =>
            task(async () => {
              const data = await api("/extract", {
                transcript: text,
                language_mode: mode,
                wholesaler_id: supplier,
                ...(base ? { base_order_id: base } : {}),
              });
              if (data.delivery_address)
                setAddress((current) => current || data.delivery_address);
              if (data.customer_name || data.additional_instructions?.length)
                setNotes(
                  (current) =>
                    current ||
                    [
                      data.customer_name
                        ? "Customer: " + data.customer_name
                        : "",
                      ...data.additional_instructions,
                    ]
                      .filter(Boolean)
                      .join("\n"),
                );
              setDraft(data);
              setRows(
                data.items.filter(
                  (_, index) =>
                    !(data.removals ?? []).some((r) => r.index === index),
                ),
              );
              setReviewed(false);
              key.current = requestKey();
            })
          }
        >
          {t("extract")}
        </button>
        <details>
          <summary>Try an example</summary>
          <button
            className="secondary"
            onClick={() => {
              setText(
                demoOrders.find((example) => example.language === mode)
                  ?.transcript ??
                  packs.find((p) => p.id === mode)?.exampleTranscript ??
                  "Dolo 650, twenty strips",
              );
              setSource("sample-phrase");
              setReviewed(false);
            }}
          >
            Use example
          </button>
        </details>
        <details>
          <summary>Reorder from history</summary>
          <label>
            Previous confirmed order
            <select value={base} onChange={(e) => setBase(e.target.value)}>
              <option value="">Choose an order</option>
              {orders
                .filter(
                  (order) =>
                    isAccepted(order) && order.wholesaler_id === supplier,
                )
                .map((order) => (
                  <option key={order.id} value={order.id}>
                    {orderReference(order.id)} · {istDate(order.created_at)}
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            className="secondary"
            disabled={!base || busy || recording}
            onClick={() => {
              setText("Same as last time");
              setSource("typed");
              setDraft(null);
              setReviewed(false);
            }}
          >
            Use this order as a starting point
          </button>
        </details>
        <details className="workspace-details">
          <summary>Language information</summary>
          <p>
            {packs.find((p) => p.id === mode)?.readiness ?? "Experimental"} ·
            Speech accuracy varies by device.
          </p>
        </details>
      </section>
      {draft && (
        <section className="panel">
          <h2>Check your medicines</h2>
          {draft.issues?.length > 0 && (
            <div role="alert">
              <p>{t("clarify")}</p>
              {draft.issues.map((issue, i) => (
                <p key={i}>
                  Could not match “{issue.phrase}”
                  <br />
                  {issue.question}
                  {issue.candidates?.length > 0 && (
                    <label>
                      {t("exact_medicine")}
                      <select
                        defaultValue=""
                        onChange={(event) => {
                          const product = catalog.find(
                            (p) => p.id === event.target.value,
                          );
                          if (!product) return;
                          setRows((current) => [
                            ...current,
                            {
                              ...product,
                              product_id: product.id,
                              product_name: product.name,
                              quantity: null,
                              unit: product.unit,
                              evidence: [issue.phrase],
                            },
                          ]);
                          setDraft((current) => ({
                            ...current,
                            issues: current.issues.filter(
                              (_, index) => index !== i,
                            ),
                          }));
                          setReviewed(false);
                          key.current = requestKey();
                        }}
                      >
                        <option value="">{t("choose_sku")}</option>
                        {issue.candidates.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} {p.strength} · {p.pack_size}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </p>
              ))}
              <p>
                Unparsed fragments do not create lines. Correct the transcript
                and extract again.
              </p>
            </div>
          )}
          {rows.map((row, index) => (
            <div className="draft-line" key={index}>
              <label>
                {t("exact_medicine")}
                <select
                  value={row.product_id ?? ""}
                  onChange={(e) => {
                    const p = catalog.find((p) => p.id === e.target.value);
                    change(index, {
                      ...p,
                      product_id: p?.id,
                      product_name: p?.name,
                      unit: p?.unit,
                      clarification_required: false,
                    });
                  }}
                >
                  <option value="">{t("choose_sku")}</option>
                  {catalog.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.strength} · {p.pack_size}
                    </option>
                  ))}
                </select>
              </label>
              {row.why_asked && (
                <p role="alert">
                  {t("clarify")} {row.why_asked}
                </p>
              )}
              {row.clarification_required && (
                <p>
                  {t("clarify")} {row.clarification_question}
                </p>
              )}
              <label>
                {t("requested")}
                <input
                  type="number"
                  min="1"
                  max="1000000"
                  value={row.quantity ?? ""}
                  onChange={(e) =>
                    change(index, {
                      quantity:
                        e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                />
              </label>
              <p>
                {row.unit} · {row.strength} · {row.pack_size}
              </p>
              {row.product_id &&
                row.unit !==
                  catalog.find((p) => p.id === row.product_id)?.unit && (
                  <label>
                    Confirm catalog sale unit (no conversion)
                    <select
                      value={row.unit}
                      onChange={(event) =>
                        change(index, {
                          unit: event.target.value,
                          quantity: null,
                        })
                      }
                    >
                      <option value={row.unit}>
                        {row.unit || "Unspecified"} (spoken)
                      </option>
                      <option
                        value={
                          catalog.find((p) => p.id === row.product_id).unit
                        }
                      >
                        {catalog.find((p) => p.id === row.product_id).unit} ·{" "}
                        {row.pack_size}
                      </option>
                    </select>
                  </label>
                )}

              <p>
                {t("available")}: {listing(row.product_id)?.available ?? 0} ·{" "}
                {money(listing(row.product_id)?.price_paise ?? 0)} / {row.unit}
              </p>
              {row.corrections?.length > 0 && (
                <p>
                  Corrections applied:{" "}
                  {row.corrections
                    .map((c) => `${c.before} → ${c.after}`)
                    .join(", ")}
                </p>
              )}
              {row.evidence?.length > 0 && (
                <details>
                  <summary>Words heard</summary>
                  <p>{row.evidence.join("; ")}</p>
                </details>
              )}
              <button
                className="secondary"
                onClick={() => {
                  setRows(rows.filter((_, i) => i !== index));
                  setReviewed(false);
                }}
              >
                {t("remove_line")}
              </button>
            </div>
          ))}
          <p>
            {t("estimated")}:{" "}
            {money(
              rows.reduce(
                (n, row) =>
                  n +
                  (row.quantity || 0) *
                    (listing(row.product_id)?.price_paise || 0),
                0,
              ),
            )}
            . {t("stock_recheck")}
          </p>
          <label>
            {t("delivery_address")}
            <input
              maxLength={600}
              placeholder="Pharmacy name, street, city and PIN code"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setReviewed(false);
              }}
            />
          </label>
          <label>
            {t("notes")}
            <textarea
              maxLength={2000}
              placeholder="Optional delivery instructions"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
            />
            {t("intended")}
          </label>
          <button
            disabled={
              busy ||
              recording ||
              !valid ||
              !reviewed ||
              !address.trim() ||
              Boolean(draft.issues?.length)
            }
            onClick={() =>
              task(async () => {
                const data = await api("/orders", {
                  wholesaler_id: supplier,
                  transcript: text,
                  language_mode: mode,
                  source,
                  items: rows.map((row) => ({
                    product_id: row.product_id,
                    quantity: row.quantity,
                    unit: row.unit,
                    price_paise: listing(row.product_id).price_paise,
                  })),
                  idempotency_key: key.current,
                  delivery_address: address,
                  notes,
                  reviewed: true,
                  ...(alternative
                    ? { source_order_id: alternative.source_order_id }
                    : {}),
                });
                await onSubmitted(data);
              })
            }
          >
            {t("submit")}
          </button>
        </section>
      )}
    </section>
  );
}
function OrderDetail({
  order,
  api,
  language,
  t,
  retailer,
  busy,
  task,
  onUpdate,
  knownOrderIds = [],
}) {
  const [proposal, setProposal] = useState(
    order.items.map((i) => ({
      product_id: i.product_id,
      quantity: i.proposed,
      price_paise: Number(i.price_paise),
    })),
  );
  const [availability, setAvailability] = useState(null),
    [text, setText] = useState(""),
    [source, setSource] = useState("typed"),
    [mode, setMode] = useState(language),
    [recording, setRecording] = useState(false),
    [reviewed, setReviewed] = useState(false),
    [adjustment, setAdjustment] = useState(null),
    [shareSlip, setShareSlip] = useState(null),
    [copiedSlip, setCopiedSlip] = useState(false),
    [slipError, setSlipError] = useState(""),
    [availabilityError, setAvailabilityError] = useState("");
  const actionKeys = useRef({});
  useEffect(() => {
    if (!retailer)
      api("/inventory")
        .then(setAvailability)
        .catch((error) => setAvailabilityError(error.message));
  }, [api, retailer]);
  const action = (name) =>
    task(async () => {
      actionKeys.current[name] ??= requestKey();
      const data = await api(`/orders/${order.id}/${name}`, {
        version: order.version,
        idempotency_key: actionKeys.current[name],
      });
      await onUpdate(data);
    }, "Order status updated.");
  if (order.historical)
    return (
      <section className="panel">
        <h1>{order.id}</h1>
        <p>
          Historical order · {order.status}. Preserved as read-only; no packing
          workflow is required for new orders.
        </p>
        <pre>{JSON.stringify(order.items, null, 2)}</pre>
      </section>
    );
  const summary = notificationText(
    language,
    {
      awaiting_distributor: "order_submitted",
      awaiting_acceptance: "revised_order",
      confirmed: "order_confirmed",
      dispatched: "order_dispatched",
      delivered: "order_delivered",
      cancelled: "order_cancelled",
      rejected: "order_rejected",
    }[order.status],
    { items: order.items, total_paise: order.total_paise },
  );
  const active = [
    "awaiting_distributor",
    "awaiting_acceptance",
    "confirmed",
  ].includes(order.status);
  const editable = !retailer && active;
  const totals = proposalTotals(order, proposal);
  const invalid =
    !totals ||
    !proposal.some((line) => line.quantity > 0) ||
    proposal.some(
      (line) =>
        line.quantity >
          order.items.find((item) => item.product_id === line.product_id)
            .requested ||
        (editable &&
          availability &&
          line.quantity >
            availability
              .filter((row) => row.product_id === line.product_id)
              .reduce((n, row) => n + row.available, 0) +
              (["awaiting_acceptance", "confirmed"].includes(order.status)
                ? order.items.find(
                    (item) => item.product_id === line.product_id,
                  ).proposed
                : 0)),
    );
  const changeLine = (productId, patch) => {
    setProposal((current) =>
      current.map((line) =>
        line.product_id === productId ? { ...line, ...patch } : line,
      ),
    );
    setReviewed(false);
    actionKeys.current.propose = requestKey();
  };
  return (
    <section className="purchase-order">
      <header className="purchase-order-heading">
        <div>
          <h1 title={order.id}>{orderReference(order.id, knownOrderIds)}</h1>
          <p>{t(order.status)}</p>
        </div>
        <p className="muted">{istDate(order.created_at)}</p>
      </header>
      <div className="purchase-parties">
        {order.parties.map((p) => (
          <div key={p.id}>
            <small>
              {t(p.id === order.retailer_id ? "retailer" : "distributor")}
            </small>
            <strong>{p.name}</strong>
          </div>
        ))}
      </div>
      {availabilityError && (
        <p role="alert">
          {t("stock_load_error")} {availabilityError}
        </p>
      )}
      <PurchaseOrderLedger
        simplified
        order={order}
        proposal={proposal}
        availability={availability}
        onChange={changeLine}
        t={t}
        editable={editable}
        disabled={busy || recording}
      />
      {editable && (
        <>
          <section className="panel compact-adjustment">
            <h2>{t("voice_adjustment")}</h2>
            <LanguageSelect
              choices={speechChoices}
              value={mode}
              onChange={setMode}
              label={t("language")}
            />
            <VoiceField
              label={t("adjustment_transcript")}
              speechApi={api}
              phraseHints={order.items.map((p) => `${p.name} ${p.strength}`)}
              value={text}
              onChange={(value, origin) => {
                setText(value);
                setSource(origin);
                setReviewed(false);
                setAdjustment(null);
              }}
              languageMode={mode}
              interfaceLanguage={language}
              onRecordingChange={setRecording}
              disabled={busy}
            />
            <button
              className="secondary"
              disabled={busy || recording || !text.trim()}
              onClick={() =>
                task(async () => {
                  const result = await api(
                    `/orders/${order.id}/voice-adjustment`,
                    { transcript: text, language_mode: mode },
                  );
                  const item = order.items.find(
                    (item) => item.product_id === result.product_id,
                  );
                  const before = proposal.find(
                    (line) => line.product_id === result.product_id,
                  ).quantity;
                  changeLine(result.product_id, { quantity: result.quantity });
                  setAdjustment({
                    name: item.name,
                    strength: item.strength,
                    unit: item.unit,
                    before,
                    after: result.quantity,
                  });
                })
              }
            >
              {t("preview_adjustment")}
            </button>
            <p className="muted">{t("adjustment_example")}</p>
            {adjustment && (
              <div className="adjustment-preview" role="status">
                <strong>
                  {adjustment.name} {adjustment.strength}
                </strong>
                <p>
                  {t("previous_quantity")}: {adjustment.before}{" "}
                  {adjustment.unit} → {t("proposed")}: {adjustment.after}{" "}
                  {adjustment.unit}
                </p>
                <p>
                  {t("proposed_payable")}: {totals ? money(totals.total) : "—"}
                </p>
                <p>{t("preview_only")}</p>
              </div>
            )}
          </section>
          <p>{t("acceptance_required")}</p>
          <label className="check-label">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(event) => setReviewed(event.target.checked)}
            />
            {t("intended")}
          </label>
          <div className="actions">
            <button
              disabled={
                busy ||
                recording ||
                !reviewed ||
                invalid ||
                availability === null
              }
              onClick={() =>
                task(async () => {
                  actionKeys.current.propose ??= requestKey();
                  await onUpdate(
                    await api(`/orders/${order.id}/propose`, {
                      version: order.version,
                      idempotency_key: actionKeys.current.propose,
                      items: proposal,
                      transcript: text,
                      language_mode: mode,
                      source,
                    }),
                  );
                })
              }
            >
              {t("confirm_available")}
            </button>
            <button
              className="secondary"
              disabled={busy || recording}
              onClick={() => action("reject")}
            >
              {t("reject_order")}
            </button>
          </div>
        </>
      )}
      <details className="purchase-summary">
        <summary>{t("summary_readback")}</summary>
        <pre className="summary-text">{summary}</pre>
        <ReadBack text={summary} language={language} />
      </details>
      <details>
        <summary>{t("original_transcript_notes")}</summary>
        <p>{order.transcript}</p>
        <p>
          {t("notes")}: {order.instructions?.join("; ")}
        </p>
      </details>
      <div className="actions">
        {retailer && order.status === "awaiting_acceptance" && (
          <button disabled={busy} onClick={() => action("accept")}>
            {t("accept")}
          </button>
        )}
        {retailer && active && (
          <button
            className="secondary"
            disabled={busy}
            onClick={() => action("cancel")}
          >
            {order.status === "awaiting_acceptance" ? t("reject") : t("cancel")}
          </button>
        )}
        {!retailer && order.status === "confirmed" && (
          <button disabled={busy} onClick={() => action("dispatch")}>
            {t("dispatch")}
          </button>
        )}
        {retailer && order.status === "dispatched" && (
          <button disabled={busy} onClick={() => action("deliver")}>
            {t("deliver")}
          </button>
        )}
        {["confirmed", "dispatched", "delivered"].includes(order.status) && (
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              task(async () => {
                const res = await fetch(`/api/orders/${order.id}/summary.pdf`, {
                  headers: { Authorization: `Bearer ${storage.get()?.token}` },
                });
                if (!res.ok)
                  throw Error(
                    "Could not download summary; sign in again if session expired",
                  );
                const url = URL.createObjectURL(await res.blob());
                const link = document.createElement("a");
                link.href = url;
                link.download = `${order.id}-v${order.version}.pdf`;
                link.click();
                URL.revokeObjectURL(url);
              })
            }
          >
            {t("download_summary")}
          </button>
        )}
      </div>
      <details
        onToggle={(e) => {
          if (e.currentTarget.open && !shareSlip) {
            setSlipError("");
            api(`/orders/${order.id}/whatsapp-summary`)
              .then(setShareSlip)
              .catch(() =>
                setSlipError(
                  "Could not load the share slip. Close and reopen this section to retry.",
                ),
              );
          }
        }}
      >
        <summary>WhatsApp / SMS Share Slip (bilingual)</summary>
        {slipError && (
          <p className="alert error" role="alert">
            {slipError}
          </p>
        )}
        {shareSlip ? (
          <>
            <pre className="summary-text">{shareSlip.text}</pre>
            <button
              className="secondary"
              type="button"
              onClick={async () => {
                setSlipError("");
                setCopiedSlip(false);
                try {
                  await navigator.clipboard.writeText(shareSlip.text);
                  setCopiedSlip(true);
                } catch {
                  setSlipError(
                    "Clipboard access is unavailable. Select and copy the slip text above.",
                  );
                }
              }}
            >
              {copiedSlip ? "Copied to clipboard" : "Copy WhatsApp / SMS Slip"}
            </button>
          </>
        ) : (
          !slipError && <p>Loading formatted commercial slip…</p>
        )}
      </details>
      <details>
        <summary>{t("order_history")}</summary>
        <ol className="compact-list history-list">
          {(order.history ?? []).map((entry, index) => (
            <li key={entry.version}>
              <strong>{index === 0 ? "Order placed" : "Order updated"}</strong>
              <time dateTime={entry.at}>{istDate(entry.at)}</time>
            </li>
          ))}
        </ol>
        <details>
          <summary>Technical details</summary>
          <p>
            {t("order_reference")}: {order.id}
          </p>
          <pre>{JSON.stringify(order.history, null, 2)}</pre>
        </details>
      </details>
    </section>
  );
}
createRoot(document.getElementById("root")).render(
  window.location.pathname === "/" ? <App /> : <NotFound />,
);
