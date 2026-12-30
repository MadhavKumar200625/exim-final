"use client";

import { useState, useRef, useEffect, useTransition } from "react";
import Script from "next/script";
import { ChevronDown, LoaderCircle, Search, X, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { countries } from "@/lib/data";
import { buildSearchUrl } from "@/lib/searchUrl";
import UnlockDataForm from "@/app/Components/UnlockDataForm";

const AI_SEARCH_COUNT_KEY = "exim:completed-ai-searches";
const AI_SEARCH_UNLOCK_PENDING_KEY = "exim:ai-search-unlock-pending";
const AI_SEARCH_UNLOCK_SHOWN_KEY = "exim:ai-search-unlock-shown";
const MANUAL_SEARCH_COUNT_KEY = "exim:completed-manual-searches";
const MANUAL_SEARCH_UNLOCK_PENDING_KEY = "exim:manual-search-unlock-pending-v2";
const MANUAL_SEARCH_UNLOCK_SHOWN_KEY = "exim:manual-search-unlock-shown-v2";
const MANUAL_SEARCH_UNLOCK_LIMIT = 10;
const AI_SEARCH_UNLOCK_LIMIT = 5;
const EXCLUDED_COUNTING_ORIGIN = "http://192.168.1.20:30000";

export default function SearchComponent({ heading, subHeading ,defaults = {} }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const isBot =
    typeof navigator !== "undefined" &&
    (navigator.webdriver ||
      /bot|crawler|spider|headless/i.test(navigator.userAgent));

const [showDropdown, setShowDropdown] = useState(false);

const [selectedCountry, setSelectedCountry] = useState(
  defaults.country || ""
);
const [searchTerm, setSearchTerm] = useState("");

const [product, setProduct] = useState(
  defaults.product || ""
);

const [hsCode, setHsCode] = useState(
  defaults.hscode || ""
);

const [selectedType, setSelectedType] = useState(
  defaults.type || ""
);
const [countryIn, setCountryIn] = useState(defaults.countryin || "");
const [port, setPort] = useState(defaults.port || "");
const [naturalQuery, setNaturalQuery] = useState("");
const [isInterpreting, setIsInterpreting] = useState(false);
const [turnstileReady, setTurnstileReady] = useState(false);
const [turnstileConfigLoading, setTurnstileConfigLoading] = useState(true);
const [turnstileSiteKey, setTurnstileSiteKey] = useState("");
const [showReview, setShowReview] = useState(false);
const [reviewFilters, setReviewFilters] = useState({});
const [reviewConfidence, setReviewConfidence] = useState(0);
const turnstileContainerRef = useRef(null);
const turnstileWidgetRef = useRef(null);
const turnstileResolverRef = useRef(null);

const [error, setError] = useState("");
const [isSearching, setIsSearching] = useState(false);
const [showNoDataPopup, setShowNoDataPopup] = useState(false);
const [showUnlockForm, setShowUnlockForm] = useState(false);
const [unlockFormType, setUnlockFormType] = useState("ai");

  const dropdownRef = useRef(null);

  // ✅ Only compute countries when dropdown is open
  const filteredCountries = showDropdown
    ? Object.entries(countries).filter(([country]) =>
        country.toLowerCase().includes(searchTerm.toLowerCase())
      )
    : [];

  // ✅ Scoped click handler (NO document listener storm)
  useEffect(() => {
    if (!showDropdown) return;

    function handleClickOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    }

    window.addEventListener("pointerdown", handleClickOutside);
    return () => window.removeEventListener("pointerdown", handleClickOutside);
  }, [showDropdown]);

  useEffect(() => {
    if (window.location.origin === EXCLUDED_COUNTING_ORIGIN) return;
    try {
      if (window.localStorage.getItem(AI_SEARCH_UNLOCK_PENDING_KEY) === "1") {
        setUnlockFormType("ai");
        setShowUnlockForm(true);
      }
      if (window.localStorage.getItem(MANUAL_SEARCH_UNLOCK_PENDING_KEY) === "1") {
        setUnlockFormType("manual");
        setShowUnlockForm(true);
      }
    } catch {
      // Storage may be disabled; the current page can still show the form.
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/search/turnstile-config", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Turnstile configuration could not be loaded.");
        const config = await response.json();
        if (active) setTurnstileSiteKey(typeof config.siteKey === "string" ? config.siteKey : "");
      })
      .catch(() => {
        if (active) setTurnstileSiteKey("");
      })
      .finally(() => {
        if (active) setTurnstileConfigLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  if (isBot) {
    return (
      <section
        className={`w-full px-6 pt-8 ${
          heading && subHeading
            ? "pb-8"
            : heading
            ? "pb-16 bg-linear-to-br from-sky-200 via-sky-50 to-sky-200"
            : "pb-8"
        }`}
      >
        {heading && (
          <h2 className="text-3xl font-black text-center mb-8 text-black">
            {heading}
          </h2>
        )}
        {subHeading && (
          <p className="md:text-xl text-center mb-8 text-black md:px-40">
            {subHeading}
          </p>
        )}
        <div className="max-w-7xl mx-auto bg-white shadow-xl p-8 text-center">
          <p className="text-lg text-black">
            Search global import export trade data by country, product, HS code,
            importers, exporters, and shipment records.
          </p>
        </div>
      </section>
    );
  }

  function initializeTurnstile() {
    if (!turnstileSiteKey || !turnstileContainerRef.current || !window.turnstile) return;
    if (turnstileWidgetRef.current !== null) return;

    turnstileWidgetRef.current = window.turnstile.render(turnstileContainerRef.current, {
      sitekey: turnstileSiteKey,
      action: "trade_search",
      execution: "execute",
      appearance: "interaction-only",
      callback: (token) => {
        const pending = turnstileResolverRef.current;
        turnstileResolverRef.current = null;
        pending?.resolve(token);
      },
      "error-callback": () => {
        const pending = turnstileResolverRef.current;
        turnstileResolverRef.current = null;
        pending?.reject(new Error("Security verification failed. Please try again."));
      },
      "expired-callback": () => {
        const pending = turnstileResolverRef.current;
        turnstileResolverRef.current = null;
        pending?.reject(new Error("Security verification expired. Please try again."));
      },
    });
    setTurnstileReady(true);
  }

  function requestTurnstileToken() {
    if (!window.turnstile || turnstileWidgetRef.current === null) {
      return Promise.reject(new Error("Security check is still loading. Please try again."));
    }
    if (turnstileResolverRef.current) {
      return Promise.reject(new Error("A security check is already running."));
    }

    return new Promise((resolve, reject) => {
      turnstileResolverRef.current = { resolve, reject };
      window.turnstile.execute(turnstileWidgetRef.current);
    });
  }

  function getReachedSearchLimit() {
    try {
      const aiSearchCount = Number(window.localStorage.getItem(AI_SEARCH_COUNT_KEY) || 0);
      if (
        aiSearchCount >= AI_SEARCH_UNLOCK_LIMIT ||
        window.localStorage.getItem(AI_SEARCH_UNLOCK_SHOWN_KEY) === "1"
      ) {
        return "ai";
      }

      const manualSearchCount = Number(window.localStorage.getItem(MANUAL_SEARCH_COUNT_KEY) || 0);
      if (manualSearchCount >= MANUAL_SEARCH_UNLOCK_LIMIT) return "manual";
    } catch {
      // Let searches continue if browser storage is unavailable.
    }
    return null;
  }

  function openUnlockFormForLimit(searchType) {
    setUnlockFormType(searchType);
    setShowUnlockForm(true);
  }

  async function handleSearch(filtersOverride, { countAsAiSearch = false } = {}) {
    const reachedLimit = getReachedSearchLimit();
    if (reachedLimit) {
      openUnlockFormForLimit(reachedLimit);
      return;
    }

    const filters = filtersOverride || {
      country: selectedCountry,
      type: selectedType,
      product,
      hscode: hsCode,
      countryin: countryIn,
      port,
    };
    const country = filters.country || "";
    const type = String(filters.type || "").toLowerCase();
    const searchProduct = filters.product || "";
    const searchHsCode = filters.hscode || "";
    const searchCountryIn = filters.countryin || "";
    const searchPort = filters.port || "";

    if (!country || !type) {
      setError("Country and Type are required!");
      return;
    }

    setError("");
    setShowNoDataPopup(false);

    const searchFilters = [
      { label: "country", value: country },
      { label: "type", value: type },
    ];
    if (searchProduct) searchFilters.push({ label: "product", value: searchProduct });
    if (searchHsCode) searchFilters.push({ label: "hscode", value: searchHsCode });
    if (searchCountryIn) searchFilters.push({ label: "countryin", value: searchCountryIn });
    if (searchPort) searchFilters.push({ label: "port", value: searchPort });
    const url = buildSearchUrl(searchFilters);

    setIsSearching(true);

    try {
      const response = await fetch("/api/search/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          country: country.toLowerCase().replace(/-/g, " "),
          product: searchProduct.toLowerCase().replace(/-/g, " "),
          hscode: searchHsCode.toLowerCase().replace(/-/g, " "),
          countryin: searchCountryIn.toLowerCase().replace(/-/g, " "),
          port: searchPort.toLowerCase().replace(/-/g, " "),
        }),
      });

      if (!response.ok) throw new Error("Search availability could not be checked");

      const result = await response.json();
      if (!result.available) {
        setShowNoDataPopup(true);
        return;
      }

      if (countAsAiSearch) {
        if (window.location.origin !== EXCLUDED_COUNTING_ORIGIN) {
          let localCount = 0;
          try {
            const previousCount = Number(window.localStorage.getItem(AI_SEARCH_COUNT_KEY) || 0);
            localCount = (Number.isFinite(previousCount) ? previousCount : 0) + 1;
            window.localStorage.setItem(AI_SEARCH_COUNT_KEY, String(localCount));
          } catch {
            // Continue with the server-side IP count when storage is unavailable.
          }

          let ipCount = 0;
          try {
            const countResponse = await fetch("/api/search/completion", {
              method: "POST",
              credentials: "same-origin",
              headers: { "Content-Type": "application/json" },
              body: "{}",
            });
            if (countResponse.ok) {
              const countResult = await countResponse.json();
              ipCount = Number(countResult.count) || 0;
            }
          } catch {
            // The local counter still works if the IP counter is unavailable.
          }

          if (Math.max(localCount, ipCount) >= AI_SEARCH_UNLOCK_LIMIT) {
            let alreadyShown = false;
            try {
              alreadyShown = window.localStorage.getItem(AI_SEARCH_UNLOCK_SHOWN_KEY) === "1";
              if (!alreadyShown) {
                window.localStorage.setItem(AI_SEARCH_UNLOCK_SHOWN_KEY, "1");
                window.localStorage.setItem(AI_SEARCH_UNLOCK_PENDING_KEY, "1");
              }
            } catch {
              // Show now even if the browser cannot persist the prompt state.
            }
            if (!alreadyShown) {
              setUnlockFormType("ai");
              setShowUnlockForm(true);
            }
          }
        }
      } else if (window.location.origin !== EXCLUDED_COUNTING_ORIGIN) {
        let manualSearchCount = 0;
        try {
          const previousCount = Number(window.localStorage.getItem(MANUAL_SEARCH_COUNT_KEY) || 0);
          manualSearchCount = (Number.isFinite(previousCount) ? previousCount : 0) + 1;
          window.localStorage.setItem(MANUAL_SEARCH_COUNT_KEY, String(manualSearchCount));
        } catch {
          // Continue with this search if browser storage is unavailable.
        }

        if (manualSearchCount >= MANUAL_SEARCH_UNLOCK_LIMIT) {
          let alreadyShown = false;
          try {
            alreadyShown = window.localStorage.getItem(MANUAL_SEARCH_UNLOCK_SHOWN_KEY) === "1";
            if (!alreadyShown) {
              window.localStorage.setItem(MANUAL_SEARCH_UNLOCK_SHOWN_KEY, "1");
              window.localStorage.setItem(MANUAL_SEARCH_UNLOCK_PENDING_KEY, "1");
            }
          } catch {
            // Show the form now if browser storage is unavailable.
          }
          if (!alreadyShown) {
            setUnlockFormType("manual");
            setShowUnlockForm(true);
          }
        }
      }

      startTransition(() => router.push(`${url}#trade-data-results`));
    } catch {
      setError("We're experiencing heavy traffic. Please refresh or try again in a moment.");
    } finally {
      setIsSearching(false);
    }
  }

  async function handleNaturalSearch(event) {
    event.preventDefault();
    const reachedLimit = getReachedSearchLimit();
    if (reachedLimit) {
      openUnlockFormForLimit(reachedLimit);
      return;
    }
    if (!naturalQuery.trim()) {
      setError("Enter a search in your language first.");
      return;
    }
    if (!turnstileSiteKey) {
      setError("AI search security is not configured. Please use the filters above.");
      return;
    }

    setError("");
    setShowNoDataPopup(false);
    setIsInterpreting(true);
    try {
      const turnstileToken = await requestTurnstileToken();
      const response = await fetch("/api/search/interpret", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: naturalQuery.trim(), turnstileToken }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "AI search failed. Please try again.");

      if (result.needsConfirmation) {
        setReviewFilters(result.filters || {});
        setReviewConfidence(result.confidence || 0);
        setShowReview(true);
        return;
      }
      await handleSearch(result.filters, { countAsAiSearch: true });
    } catch (searchError) {
      setError(searchError.message || "Could not understand the search right now. Please try again.");
    } finally {
      setIsInterpreting(false);
      if (window.turnstile && turnstileWidgetRef.current !== null) {
        window.turnstile.reset(turnstileWidgetRef.current);
      }
    }
  }

  async function confirmReviewSearch(event) {
    event.preventDefault();
    setShowReview(false);
    await handleSearch(reviewFilters, { countAsAiSearch: true });
  }

  return (
     <section
      className={`w-full px-4 pt-8 sm:px-6 ${
        heading && subHeading
          ? "pb-8"
          : heading
          ? "pb-16 bg-linear-to-br from-sky-200 via-sky-50 to-sky-200"
          : "pb-8"
      }`}>
      {heading && (
        <h2 className="text-3xl font-black text-center mb-8 text-black">
          {heading}
        </h2>
      )}

      {subHeading && (
        <p className="md:text-xl text-center mb-8 text-black md:px-40">
          {subHeading}
        </p>
      )}

      <div className="mx-auto max-w-7xl rounded-3xl border border-slate-200 bg-white shadow-xl shadow-slate-200/60">
        <section className="relative isolate overflow-hidden border-b border-slate-200 bg-white px-5 py-7 sm:px-8 sm:py-9" aria-labelledby="ai-trade-search-title">
          <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-28 -z-10 h-72 w-72 rounded-full bg-blue-100/80 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 left-1/3 -z-10 h-64 w-64 rounded-full bg-indigo-50 blur-3xl" />
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-blue-100 bg-blue-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-blue-700">
                <Sparkles size={13} aria-hidden="true" /> AI powered discovery
              </div>
              <h3 id="ai-trade-search-title" className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">AI Trade Intelligence Platform</h3>
              <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-600">Search import-export data in your preferred language, with AI-powered automatic filtering by product, HS code, origin, and destination</p>
            </div>
            <span className="hidden shrink-0 rounded-lg border border-slate-200 bg-white/80 px-3 py-2 font-mono text-xs text-slate-500 sm:inline-flex">TRADE DATA · AI SEARCH</span>
          </div>
          <form onSubmit={handleNaturalSearch}>
            <label htmlFor="natural-trade-search" className="sr-only">Describe the trade data you want to find</label>
            <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg shadow-slate-200/60 transition focus-within:border-blue-400 focus-within:ring-4 focus-within:ring-blue-100 sm:flex-row sm:items-end">
              <textarea
                id="natural-trade-search"
                value={naturalQuery}
                onChange={(event) => setNaturalQuery(event.target.value)}
                maxLength={1000}
                rows={2}
                placeholder="For example: Show rice imports to India from Vietnam"
                className="min-h-20 flex-1 resize-y border-0 bg-transparent px-3 py-3 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:ring-0"
              />
              <button
                type="submit"
                disabled={isInterpreting || isSearching || isPending || !turnstileReady}
                aria-busy={isInterpreting}
                className="min-h-12 min-w-48 rounded-xl bg-blue-600 px-6 py-3 font-semibold text-white shadow-md shadow-blue-200 transition hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60 sm:mb-1"
              >
                {isInterpreting ? <LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="mr-2 inline h-4 w-4" aria-hidden="true" />}
                {isInterpreting
                  ? "Understanding search..."
                  : turnstileReady
                    ? "Interpret and search"
                    : turnstileConfigLoading || turnstileSiteKey
                      ? "Loading security check..."
                      : "Security check unavailable"}
              </button>
            </div>
            {turnstileSiteKey && <div ref={turnstileContainerRef} className="mt-2 min-h-0" aria-live="polite" />}
            {!turnstileConfigLoading && !turnstileSiteKey && <p className="mt-3 text-sm text-amber-700">AI search security could not be loaded. Please refresh or contact support.</p>}
            {turnstileSiteKey && (
              <Script
                src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
                strategy="afterInteractive"
                onReady={initializeTurnstile}
              />
            )}
          </form>
          {error && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        </section>

        <details className="group border-t border-slate-100">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-6 py-5 outline-none transition hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 sm:px-8 [&::-webkit-details-marker]:hidden">
            <span>
              <span id="manual-trade-search-title" className="block text-lg font-bold text-slate-900">Manual Trade Data Search</span>
            </span>
            <ChevronDown aria-hidden="true" size={20} className="shrink-0 text-slate-500 transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-6 pb-6 sm:px-8 sm:pb-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3">
          <input
            type="text"
            placeholder="Enter Products"
            value={product}
            onChange={(e) => setProduct(e.target.value)}
            className="border rounded-xl px-4 py-3"
          />

          <input
            type="text"
            placeholder="HS Code"
            value={hsCode}
            onChange={(e) => setHsCode(e.target.value)}
            className="border rounded-xl px-4 py-3"
          />

          <div ref={dropdownRef} className="relative z-30 md:col-span-2 lg:col-span-2">
            <button
              type="button"
              onClick={() => setShowDropdown((v) => !v)}
              className="w-full border rounded-xl px-4 py-3 flex justify-between"
            >
              {selectedCountry || "Select Country"}
              <ChevronDown size={18} />
            </button>

            {showDropdown && (
              <div className="absolute left-0 right-0 top-full z-50 mt-2 grid max-h-80 grid-cols-1 gap-2 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-xl sm:grid-cols-2 xl:grid-cols-3">
                <input
                  type="text"
                  placeholder="Search countries..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="col-span-full border px-3 py-2 rounded-md"
                />

                {filteredCountries.map(([country, flag]) => (
                  <div
                    key={country}
                    className="flex items-center gap-2 p-2 rounded-lg cursor-pointer hover:bg-indigo-100"
                    onClick={() => {
                      setSelectedCountry(country);
                      setShowDropdown(false);
                    }}
                  >
                    <img
                      src={flag}
                      alt=""
                      width={20}
                      height={20}
                      loading="lazy"
                      decoding="async"
                    />
                    <span className="text-sm">{country}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <select
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value)}
            className="border rounded-xl px-4 py-3"
          >
            <option value="">Select Type</option>
            <option value="import">Import</option>
            <option value="export">Export</option>
          </select>

          <button
            type="button"
            onClick={() => handleSearch()}
            disabled={isSearching || isPending}
            aria-busy={isSearching || isPending}
            className="min-w-40 px-10 py-3 rounded-full bg-blue-600 text-white font-semibold flex items-center justify-center gap-2 hover:scale-105 disabled:cursor-wait disabled:opacity-80"
          >
            {isSearching || isPending ? (
              <>
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>{isSearching ? "Checking data..." : "Loading results..."}</span>
              </>
            ) : (
              <>
                <Search className="h-4 w-4" aria-hidden="true" />
                <span>Search</span>
              </>
            )}
          </button>
        </div>

          </div>
        </details>
      </div>

      {showNoDataPopup && (
        <div
          role="alert"
          aria-live="assertive"
          className="fixed right-4 top-24 z-[60] flex max-w-[calc(100vw-2rem)] items-center gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 text-slate-900 shadow-xl sm:right-6 sm:max-w-sm"
        >
          <p className="font-semibold">Data Not Found</p>
          <button
            type="button"
            onClick={() => setShowNoDataPopup(false)}
            aria-label="Dismiss notification"
            className="ml-auto rounded-md p-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </div>
      )}

      {showReview && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={confirmReviewSearch} role="dialog" aria-modal="true" aria-labelledby="review-search-title" className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <h3 id="review-search-title" className="text-xl font-bold text-slate-900">Check the generated search</h3>
            <p className="mt-1 text-sm text-slate-600">Interpretation confidence: {Math.round(reviewConfidence * 100)}%. Review or correct the filters before searching.</p>
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                ["country", "Main country"],
                ["type", "Trade type"],
                ["product", "Product"],
                ["hscode", "HS code"],
                ["countryin", "Partner country"],
                ["port", "Port"],
              ].map(([field, label]) => (
                <label key={field} className="text-sm font-medium text-slate-700">
                  {label}
                  {field === "type" ? (
                    <select value={reviewFilters[field] || ""} onChange={(event) => setReviewFilters((current) => ({ ...current, [field]: event.target.value }))} className="mt-1 w-full rounded-lg border px-3 py-2">
                      <option value="">Choose import or export</option><option value="import">Import</option><option value="export">Export</option>
                    </select>
                  ) : field === "country" || field === "countryin" ? (
                    <select value={reviewFilters[field] || ""} onChange={(event) => setReviewFilters((current) => ({ ...current, [field]: event.target.value }))} className="mt-1 w-full rounded-lg border px-3 py-2">
                      <option value="">{field === "country" ? "Choose main country" : "No partner country"}</option>
                      {Object.keys(countries).map((country) => <option key={country} value={country}>{country}</option>)}
                    </select>
                  ) : (
                    <input value={reviewFilters[field] || ""} onChange={(event) => setReviewFilters((current) => ({ ...current, [field]: event.target.value }))} className="mt-1 w-full rounded-lg border px-3 py-2" />
                  )}
                </label>
              ))}
            </div>
            <div className="mt-6 flex flex-col-reverse justify-end gap-3 sm:flex-row">
              <button type="button" onClick={() => setShowReview(false)} className="rounded-full border px-5 py-2.5 font-medium text-slate-700">Cancel</button>
              <button type="submit" disabled={isSearching} className="rounded-full bg-blue-600 px-5 py-2.5 font-semibold text-white disabled:opacity-60">Confirm and search</button>
            </div>
          </form>
        </div>
      )}

      <UnlockDataForm
        isOpen={showUnlockForm}
        onClose={() => {
          setShowUnlockForm(false);
          try {
            window.localStorage.removeItem(AI_SEARCH_UNLOCK_PENDING_KEY);
            window.localStorage.removeItem(MANUAL_SEARCH_UNLOCK_PENDING_KEY);
          } catch {
            // No persisted prompt state to clear.
          }
        }}
        country={selectedCountry || defaults.country || ""}
        apiEndpoint={unlockFormType === "manual" ? "/api/unlock-all-data" : "/api/unlock-data"}
        formTitle={unlockFormType === "manual" ? "Unlock All Data" : "Unlock Full Data"}
      />
    </section>
  );
}
