import { cleanDictation, hasOrderText } from "../../shared/order-input.js";
import OrderReview, { FieldError, fieldFeedback } from "./OrderReview.jsx";
import { orderReviewErrors, focusReviewError } from "./reviewValidation.js";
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
    [savedMedicines, setSavedMedicines] = useState([]),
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
    setSavedMedicines([]);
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
      if (next === "unavailable") {
        const [shortages, references] = await Promise.all([
          api("/unavailable"), api("/unavailable/references"),
        ]);
        setShortages(shortages);
        setSavedMedicines(references);
      }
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
          : view === "confirmed_orders" ? "Confirmed Orders" : t(view);
  useEffect(() => {
    document.title = `${pageTitle} | Oushad`;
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
              Speak. Order.
              <br />
              <em>Fulfil.</em>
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
    ...(!retailer ? ["confirmed_orders"] : []),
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
          {item === "confirmed_orders" ? "Confirmed Orders" : item === "ledger" ? "Ledger" : t(item)}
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
                          ["Pending medicines", null, "unavailable"],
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
              {["orders", "incoming", "confirmed_orders"].includes(view) && (
                <>
                  <h1>{view === "confirmed_orders" ? "Confirmed Orders" : t(view)}</h1>
                  <OrderList
                    orders={view === "confirmed_orders" ? orders.filter((order) => ["confirmed", "dispatched", "delivered"].includes(order.status)) : orders}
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
                      if (n.order_id) await openOrder(n.order_id);
                      else {
                        const [shortages, references] = await Promise.all([
                          api("/unavailable"), api("/unavailable/references"),
                        ]);
                        setShortages(shortages);
                        setSavedMedicines(references);
                        setView("unavailable");
                      }
                    })
                  }
                />
              )}
              {view === "unavailable" && (
                <>
                  <h1>Pending Medicines</h1>
                  <p>Medicines still needed from your orders.</p>
                  {!shortages.length && !savedMedicines.length && <p>{t("empty")}</p>}
                  {savedMedicines.length > 0 && <details className="workspace-details"><summary>Saved Medicines</summary>{savedMedicines.map((item) => (
                    <section className="panel" key={item.id}>
                      <h2>{item.name}</h2>
                      <button className="secondary" type="button" onClick={() => {
                        setPrefill({ transcript: item.name, supplierId: item.wholesaler_id });
                        setView("new_order");
                      }}>Find Supplier</button>
                      <button className="secondary" disabled={busy} type="button"
                        onClick={() => task(async () => {
                          await api("/unavailable/references/" + item.id, undefined, "DELETE");
                          setSavedMedicines((current) => current.filter((row) => row.id !== item.id));
                          await refresh();
                        }, "Saved medicine removed.")}>
                        Remove
                      </button>
                    </section>
                  ))}</details>}
                  {shortages.filter((item) => item.unresolved > 0 || item.pending > 0).map((item) => (
                    <section
                      className="panel"
                      key={`${item.source_order_id}-${item.product_id}`}
                    >
                      <h2>
                        {item.name} {item.strength}
                      </h2>
                      <p>Needed: {item.shortage - item.accepted} {item.unit}{item.shortage - item.accepted === 1 ? "" : "s"}</p>
                      <p>
                        Original distributor:{" "}
                        {
                          suppliers.find(
                            (s) => s.id === item.original_distributor,
                          )?.name
                        }{" "}
                      </p>
                      {item.pending > 0 && <p>Order pending</p>}
                      {item.alternatives.map((s) => (
                        <div key={s.id} className="alternative">
                          <p>
                            {s.name} · {money(s.price_paise)} per {item.unit} · {s.available} available
                          </p>
                          <button
                            className="secondary"
                            disabled={busy || !item.unresolved}
                            onClick={() => {
                              setAlternative({ ...item, supplier: s });
                              setView("new_order");
                            }}
                          >
                            {item.unresolved
                              ? `Order ${Math.min(item.unresolved, s.available)} ${item.unit}s`
                              : "Already covered"}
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
  const [stockState, setStockState] = useState("loading");
  const [stockRequest, setStockRequest] = useState(0);
  const [reviewAttempted, setReviewAttempted] = useState(false);
  const [confirmationAttempted, setConfirmationAttempted] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [textError, setTextError] = useState("");
  const key = useRef(requestKey());
  const manuallyEdited = useRef({ address: false, notes: false });
  const extractRequest = useRef(0);
  const reloadStock = () => setStockRequest((n) => n + 1);
  const invalidate = () => {
    setReviewed(false);
    setConfirming(false);
    setConfirmationAttempted(false);
    key.current = requestKey();
  };
  const resetDraft = () => {
    extractRequest.current++;
    setDraft(null);
    setRows([]);
    setReviewAttempted(false);
    invalidate();
  };
  useEffect(() => {
    let alive = true;
    setStockState("loading");
    setListings([]);
    api(`/inventory?wholesaler_id=${encodeURIComponent(supplier)}`)
      .then((data) => {
        if (alive) {
          setListings(data);
          setStockState("ready");
        }
      })
      .catch(() => {
        if (alive) setStockState("error");
      });
    return () => {
      alive = false;
    };
  }, [api, supplier, stockRequest]);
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
    invalidate();
  };
  const issues = draft?.issues ?? [];
  const validate = (requireConfirmation = false) =>
    orderReviewErrors({
      rows,
      issues,
      address,
      notes,
      text,
      supplier,
      listings,
      catalog,
      reviewed,
      stockState,
      requireConfirmation,
    });
  const errors = reviewAttempted
    ? validate(confirmationAttempted && confirming)
    : {};
  function continueOrder() {
    setReviewAttempted(true);
    const problems = validate();
    if (Object.keys(problems).length) return focusReviewError(problems);
    setConfirming(true);
    requestAnimationFrame(() =>
      document.getElementById("review-confirmed")?.focus(),
    );
  }
  function submitOrder() {
    setConfirmationAttempted(true);
    const problems = validate(true);
    if (Object.keys(problems).length) return focusReviewError(problems);
    task(async () => {
      let data;
      try {
        data = await api("/orders", {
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
          reviewed,
          ...(alternative
            ? { source_order_id: alternative.source_order_id }
            : {}),
        });
      } catch (error) {
        if (/Price changed|does not list/i.test(error.message)) {
          invalidate();
          reloadStock();
          throw Error(
            "The supplier’s listing changed. Check the refreshed medicines and prices, then continue again.",
          );
        }
        throw error;
      }
      await onSubmitted(data);
    });
  }

  function resolve(issue, kind, productId) {
    if (kind === "address") manuallyEdited.current.address = true;
    if (kind === "note") manuallyEdited.current.notes = true;
    if (kind === "address")
      setAddress((current) =>
        [current.trim(), issue.phrase].filter(Boolean).join(", "),
      );
    if (kind === "note")
      setNotes((current) =>
        [current.trim(), issue.phrase].filter(Boolean).join("\n"),
      );
    if (kind === "medicine") {
      const product = catalog.find((p) => p.id === productId);
      if (!product) return;
      setRows((current) => [
        ...current,
        {
          product_id: product.id,
          unit: product.unit,
          quantity: null,
          evidence: [issue.phrase],
        },
      ]);
    }
    setDraft((current) => ({
      ...current,
      issues: current.issues.filter((candidate) => candidate !== issue),
    }));
    invalidate();
  }
  return (
    <section className="voice-workspace">
      <h1>{t("new_order")}</h1>
      <section className="voice-setup">
        <div className="list-filters">
          <label>
            {t("supplier")}
            <select
              {...fieldFeedback(
                "order-supplier",
                errors["order-supplier"] ||
                  (textError === "supplier" && "Choose a supplier."),
              )}
              disabled={Boolean(alternative)}
              value={supplier}
              onChange={(e) => {
                setSupplier(e.target.value);
                resetDraft();
                setBase("");
                setTextError("");
              }}
            >
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <FieldError
              id="order-supplier"
              message={
                errors["order-supplier"] ||
                (textError === "supplier" ? "Choose a supplier." : "")
              }
            />
          </label>
          <LanguageSelect
            choices={speechChoices}
            value={mode}
            onChange={(value) => {
              if (!alternative) resetDraft();
              else invalidate();
              setMode(value);
            }}
            label={t("language")}
          />
        </div>
        <VoiceField
          prominent
          fieldId="order-transcript"
          validationError={
            errors["order-transcript"] ||
            (textError === "text" ? "Enter a medicine name, quantity and unit." : "")
          }
          label={t("transcript")}
          placeholder="Example: Dolo 650, 10 strips"
          examples={[
            ...demoOrders.filter((example) => example.language === mode).map((example) => ({ label: "Complete sample order", transcript: example.transcript })),
            { label: "Dolo 650, 10 strips", transcript: "Dolo 650, 10 strips" },
          ]}
          onUseExample={(sample) => {
            resetDraft();
            setText(sample);
            setSource("sample-phrase");
            setTextError("");
          }}
          speechApi={api}
          phraseHints={listings.map((p) => `${p.name} ${p.strength}`)}
          value={text}
          languageMode={mode}
          interfaceLanguage={language}
          disabled={busy}
          onRecordingChange={setRecording}
          onChange={(value, origin) => {
            if (!alternative) resetDraft();
            else invalidate();
            if (!value.trim()) {
              manuallyEdited.current = { address: false, notes: false };
              setAddress("");
              setNotes("");
              setBase("");
            }
            setText(value);
            setSource(origin);
            setTextError("");
          }}
        />
        <MedicineLookup
          api={api}
          text={text}
          language={mode}
          wholesalerId={supplier || undefined}
          recording={recording}
          busy={busy}
          onFindSupplier={async (candidate) => {
            const results = await Promise.all(suppliers.map(async (supplier) => ({
              supplier,
              listings: await api(`/inventory?wholesaler_id=${encodeURIComponent(supplier.id)}`),
            })));
            return results.flatMap(({ supplier, listings }) => listings
              .filter((listing) => candidate.toLowerCase().includes(`${listing.name} ${listing.strength}`.toLowerCase()))
              .map((listing) => ({ supplier: supplier.name, product: `${listing.name} ${listing.strength}`, pack: listing.pack_size })));
          }}
          onSaveUnavailable={(referenceId) => task(
            () => api("/unavailable/references", {
              wholesaler_id: supplier, reference_id: referenceId,
            }),
            "Medicine saved for later.",
          )}
        />
        {recording && <p role="status">Stop recording to review your order.</p>}
        {!hasOrderText(text) && (
          <p>Enter a medicine name, quantity and unit to extract your order.</p>
        )}
        {cleanDictation(text) !== text.trim() && (
          <p>Dictation commands are skipped during extraction. Use Clear transcript to start again.</p>
        )}
        <button
          disabled={busy || recording || !hasOrderText(text)}
          onClick={() => {
            if (!supplier || !hasOrderText(text)) {
              setTextError(!supplier ? "supplier" : "text");
              focusReviewError({
                [!supplier ? "order-supplier" : "order-transcript"]: true,
              });
              return;
            }
            setTextError("");
            const request = ++extractRequest.current;
            task(async () => {
              const data = await api("/extract", {
                transcript: text,
                language_mode: mode,
                wholesaler_id: supplier,
                ...(base ? { base_order_id: base } : {}),
              });
              if (request !== extractRequest.current) return;
              if (!manuallyEdited.current.address)
                setAddress(data.delivery_address ?? "");
              const deliveryNotes = [
                data.customer_name ? "Customer: " + data.customer_name : "",
                data.delivery_preference,
                ...(data.additional_instructions ?? []),
              ].filter(Boolean);
              if (!manuallyEdited.current.notes)
                setNotes([...new Set(deliveryNotes)].join("\n"));
              setDraft({
                ...data,
                issues: data.issues.map((issue, i) => ({
                  ...issue,
                  reviewId: i,
                })),
              });
              setReviewAttempted(false);
              focusReviewError({ "order-review-title": true });
              setRows(
                data.items
                  .filter((_, index) =>
                    !(data.removals ?? []).some((r) => r.index === index),
                  )
                  .map((row) => row.catalog_match === "needs-review"
                    ? { ...row, product_id: null }
                    : row),

              );
              invalidate();
            });
          }}
        >
          {t("extract")}
        </button>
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
              resetDraft();
            }}
          >
            Use this order as a starting point
          </button>
          {!base && (
            <p>Choose a previous order from this supplier to continue.</p>
          )}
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
        <button className="secondary" type="button" disabled={busy || recording}
          onClick={() => {
            resetDraft();
            setText("");
            setSource("typed");
            setTextError("");
            setAddress("");
            setNotes("");
            setBase("");
            manuallyEdited.current = { address: false, notes: false };
            focusReviewError({ "order-transcript": true });
          }}>
          Discard draft
        </button>
      )}
      {draft && (
        <OrderReview
          {...{
            rows,
            issues,
            catalog,
            listing,
            errors,
            change,
            resolve,
            stockState,
            reloadStock,
            address,
            notes,
            reviewed,
            confirming,
            continueOrder,
            submitOrder,
            busy,
            recording,
          }}
          add={() => {
            setRows((current) => [
              ...current,
              { product_id: null, quantity: null },
            ]);
            invalidate();
          }}
          remove={(index) => {
            setRows((current) => current.filter((_, i) => i !== index));
            invalidate();
          }}
          setAddress={(value) => {
            manuallyEdited.current.address = true;
            setAddress(value);
            invalidate();
          }}
          setNotes={(value) => {
            manuallyEdited.current.notes = true;
            setNotes(value);
            invalidate();
          }}
          setReviewed={setReviewed}
          back={() => {
            setConfirming(false);
            setReviewed(false);
            setConfirmationAttempted(false);
          }}
        />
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
  const [offerAttempted, setOfferAttempted] = useState(false);
  const [adjustmentError, setAdjustmentError] = useState("");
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
  const offerErrors = {};
  if (availability === null)
    offerErrors["offer-stock"] = availabilityError
      ? "Could not check stock. Try loading stock again."
      : "Wait while we check available stock.";
  proposal.forEach((line, index) => {
    const item = order.items.find((row) => row.product_id === line.product_id);
    const available =
      availability
        ?.filter((row) => row.product_id === line.product_id)
        .reduce((total, row) => total + row.available, 0) +
      (["awaiting_acceptance", "confirmed"].includes(order.status)
        ? item.proposed
        : 0);
    if (!Number.isInteger(line.quantity) || line.quantity < 0)
      offerErrors[`offer-quantity-${index}`] =
        "Enter a whole quantity of zero or more.";
    else if (line.quantity > item.requested)
      offerErrors[`offer-quantity-${index}`] =
        `Enter ${item.requested} or fewer. That’s what the retailer ordered.`;
    else if (availability !== null && line.quantity > available)
      offerErrors[`offer-quantity-${index}`] =
        `Enter ${available} or fewer. That’s what is available.`;
    if (
      !Number.isInteger(line.price_paise) ||
      line.price_paise < 0 ||
      line.price_paise > 100000000
    )
      offerErrors[`offer-price-${index}`] =
        "Enter a valid unit price up to ₹10,00,000 with up to two decimal places.";
  });
  if (
    proposal.length &&
    !proposal.some((line) => line.quantity > 0) &&
    !Object.keys(offerErrors).some((id) => id.startsWith("offer-quantity-"))
  )
    offerErrors["offer-quantity-0"] =
      "Offer at least one item, or reject the order.";
  if (!totals && !Object.keys(offerErrors).length)
    offerErrors["offer-stock"] =
      "Check the quantities and prices before sending your offer.";
  if (!reviewed)
    offerErrors["offer-confirmed"] = "Confirm that you checked the offer.";
  const visibleErrors = offerAttempted ? offerErrors : {};
  const retryAvailability = () => {
    setAvailabilityError("");
    setAvailability(null);
    api("/inventory")
      .then(setAvailability)
      .catch((error) => setAvailabilityError(error.message));
  };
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
      {editable && availability === null && (
        <div id="offer-stock" tabIndex={-1}>
          {availabilityError ? (
            <>
              <p role="alert">Could not check available stock.</p>
              <button
                type="button"
                className="secondary"
                onClick={retryAvailability}
              >
                Try loading stock again
              </button>
            </>
          ) : (
            <p role="status">Checking available stock…</p>
          )}
          <FieldError id="offer-stock" message={visibleErrors["offer-stock"]} />
        </div>
      )}
      <PurchaseOrderLedger
        simplified
        validationErrors={visibleErrors}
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
              fieldId="offer-voice-text"
              validationError={adjustmentError}
              label={t("adjustment_transcript")}
              speechApi={api}
              phraseHints={order.items.map((p) => `${p.name} ${p.strength}`)}
              value={text}
              onChange={(value, origin) => {
                setText(value);
                setSource(origin);
                setReviewed(false);
                setAdjustment(null);
                setAdjustmentError("");
              }}
              languageMode={mode}
              interfaceLanguage={language}
              onRecordingChange={setRecording}
              disabled={busy}
            />
            <button
              className="secondary"
              disabled={busy || recording}
              onClick={() => {
                if (!text.trim()) {
                  setAdjustmentError(
                    "Enter or say the change you want to make.",
                  );
                  focusReviewError({ "offer-voice-text": true });
                  return;
                }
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
                });
              }}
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
          <label className="review-check">
            <input
              {...fieldFeedback(
                "offer-confirmed",
                visibleErrors["offer-confirmed"],
              )}
              type="checkbox"
              checked={reviewed}
              onChange={(event) => setReviewed(event.target.checked)}
            />
            {t("intended")}
          </label>
          <FieldError
            id="offer-confirmed"
            message={visibleErrors["offer-confirmed"]}
          />
          {offerAttempted && Object.keys(offerErrors).length > 0 && (
            <p role="status">
              Check the highlighted fields before sending your offer.
            </p>
          )}
          {recording && (
            <p role="status">Stop recording before sending your offer.</p>
          )}
          <div className="actions">
            <button
              disabled={busy || recording}
              onClick={() => {
                setOfferAttempted(true);
                if (Object.keys(offerErrors).length)
                  return focusReviewError(offerErrors);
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
                });
              }}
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
