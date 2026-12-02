(function() {
	var TTL_SUFFIX = "ttl";
	/** Default `maxAge`: 10 minutes. */
	var DEFAULT_MAX_AGE = 6e5;
	/**
	* Parses `wfl-cache-max-age="<minutes>"` into milliseconds. `0` means "always revalidate".
	* Missing, empty, negative or non-numeric values give the default.
	*/
	function parseMaxAge(attr) {
		const value = attr === null || attr === void 0 ? void 0 : attr.trim();
		if (!value) return DEFAULT_MAX_AGE;
		const minutes = Number(value);
		return Number.isFinite(minutes) && minutes >= 0 ? minutes * 60 * 1e3 : DEFAULT_MAX_AGE;
	}
	function cachePrefix(feedUrl) {
		return `wfl:v1:${feedUrl}:`;
	}
	function cacheKey(feedUrl, publishDate) {
		return cachePrefix(feedUrl) + (publishDate !== null && publishDate !== void 0 ? publishDate : TTL_SUFFIX);
	}
	function isEntry(value) {
		const v = value;
		return !!v && Array.isArray(v.items) && typeof v.savedAt === "number";
	}
	function localStore(storage) {
		return {
			get: async (key) => {
				const raw = storage.getItem(key);
				if (raw === null) return void 0;
				const parsed = JSON.parse(raw);
				return isEntry(parsed) ? parsed : void 0;
			},
			set: async (key, entry) => storage.setItem(key, JSON.stringify(entry)),
			delete: async (key) => storage.removeItem(key),
			keys: async () => {
				const out = [];
				for (let i = 0; i < storage.length; i++) {
					const k = storage.key(i);
					if (k !== null) out.push(k);
				}
				return out;
			}
		};
	}
	var IDB_NAME = "wfl";
	var IDB_STORE = "cache";
	function request(req) {
		return new Promise((resolve, reject) => {
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error);
		});
	}
	function idbStore(factory) {
		let db = null;
		const open = () => {
			if (!db) {
				const req = factory.open(IDB_NAME, 1);
				req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
				db = request(req);
				db.catch(() => db = null);
			}
			return db;
		};
		const run = async (mode, fn) => request(fn((await open()).transaction(IDB_STORE, mode).objectStore(IDB_STORE)));
		return {
			get: async (key) => {
				const value = await run("readonly", (s) => s.get(key));
				return isEntry(value) ? value : void 0;
			},
			set: async (key, entry) => {
				await run("readwrite", (s) => s.put(entry, key));
			},
			delete: async (key) => {
				await run("readwrite", (s) => s.delete(key));
			},
			keys: async () => (await run("readonly", (s) => s.getAllKeys())).map(String)
		};
	}
	/** Runs a storage call; any exception becomes `fallback`. */
	async function safe(fn, fallback) {
		try {
			return await fn();
		} catch {
			return fallback;
		}
	}
	function defaultLocal() {
		try {
			return typeof localStorage === "undefined" ? null : localStorage;
		} catch {
			return null;
		}
	}
	function defaultIdb() {
		try {
			return typeof indexedDB === "undefined" ? null : indexedDB;
		} catch {
			return null;
		}
	}
	function createFeedCache(options = {}) {
		var _options$maxLocalByte, _options$maxAge, _options$now;
		const local = options.local === void 0 ? defaultLocal() : options.local;
		const idb = options.idb === void 0 ? defaultIdb() : options.idb;
		const stores = [];
		const localKv = local ? localStore(local) : null;
		const idbKv = idb ? idbStore(idb) : null;
		if (localKv) stores.push(localKv);
		if (idbKv) stores.push(idbKv);
		const maxLocalBytes = (_options$maxLocalByte = options.maxLocalBytes) !== null && _options$maxLocalByte !== void 0 ? _options$maxLocalByte : 2097152;
		const maxAge = (_options$maxAge = options.maxAge) !== null && _options$maxAge !== void 0 ? _options$maxAge : DEFAULT_MAX_AGE;
		const now = (_options$now = options.now) !== null && _options$now !== void 0 ? _options$now : Date.now;
		/** All keys of this feed across both stores, with the store that holds each. */
		const feedKeys = async (feedUrl) => {
			const prefix = cachePrefix(feedUrl);
			const found = [];
			for (const store of stores) for (const key of await safe(() => store.keys(), [])) if (key.startsWith(prefix)) found.push({
				key,
				store
			});
			return found;
		};
		return {
			async read(feedUrl, publishDate) {
				const wanted = cacheKey(feedUrl, publishDate);
				let best = null;
				for (const { key, store } of await feedKeys(feedUrl)) {
					const entry = await safe(() => store.get(key), void 0);
					if (!entry) continue;
					const exact = key === wanted;
					if (exact || !best || !best.exact && entry.savedAt > best.entry.savedAt) best = {
						entry,
						exact
					};
					if (exact) break;
				}
				if (!best) return null;
				const age = now() - best.entry.savedAt;
				return {
					entry: best.entry,
					fresh: best.exact && age >= 0 && age < maxAge
				};
			},
			async write(feedUrl, publishDate, items) {
				const key = cacheKey(feedUrl, publishDate);
				const entry = {
					items,
					savedAt: now()
				};
				const targets = JSON.stringify(entry).length * 2 < maxLocalBytes ? [localKv, idbKv] : [idbKv];
				let saved = null;
				for (const store of targets) {
					if (!store) continue;
					if (await safe(() => store.set(key, entry).then(() => true), false)) {
						saved = store;
						break;
					}
				}
				for (const old of await feedKeys(feedUrl)) {
					if (old.key === key && old.store === saved) continue;
					await safe(() => old.store.delete(old.key), void 0);
				}
			},
			async clear(feedUrl) {
				for (const { key, store } of await feedKeys(feedUrl)) await safe(() => store.delete(key), void 0);
			}
		};
	}
	/** Cache-first loading with stale-while-revalidate (library-spec §3.3). */
	async function loadWithCache(options) {
		const { source, cache, feedUrl, publishDate, signal } = options;
		const fetchAndStore = async () => {
			const items = await source.load(signal);
			if (cache) await cache.write(feedUrl, publishDate, items);
			return items;
		};
		const hit = cache ? await cache.read(feedUrl, publishDate) : null;
		if (hit === null || hit === void 0 ? void 0 : hit.fresh) return {
			items: hit.entry.items,
			from: "cache",
			revalidate: null
		};
		if (hit) {
			const cached = hit.entry.items;
			const before = JSON.stringify(cached);
			const revalidate = async () => {
				const items = await fetchAndStore();
				return {
					items,
					changed: JSON.stringify(items) !== before
				};
			};
			return {
				items: cached,
				from: "cache",
				revalidate
			};
		}
		return {
			items: await fetchAndStore(),
			from: "network",
			revalidate: null
		};
	}
	// src/data/source.ts
	/** `main-image` -> `mainImage` (same rule as `HTMLElement.dataset`), so both spellings work. */
	function camelCase(name) {
		return name.trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase());
	}
	var FIELD_TYPES = [
		"text",
		"number",
		"date",
		"list",
		"boolean"
	];
	/** Parses `wfl-types="price:number,date:date,tags:list"`. Unknown types are ignored. */
	function parseTypeHints(attr) {
		const hints = {};
		if (!attr) return hints;
		for (const pair of attr.split(",")) {
			const [rawField, rawType] = pair.split(":");
			const field = camelCase(rawField !== null && rawField !== void 0 ? rawField : "");
			const type = rawType === null || rawType === void 0 ? void 0 : rawType.trim().toLowerCase();
			if (field && type && FIELD_TYPES.includes(type)) hints[field] = type;
		}
		return hints;
	}
	// src/engine/sort.ts
	/** Parses `price:asc` or `featured:desc,date:desc`. Invalid parts are ignored. */
	function parseSort(spec) {
		const keys = [];
		for (const part of (spec !== null && spec !== void 0 ? spec : "").split(",")) {
			const [name = "", rawDir = "asc"] = part.split(":");
			const field = camelCase(name);
			const dir = rawDir.trim().toLowerCase();
			if (field && (dir === "asc" || dir === "desc")) keys.push({
				field,
				dir
			});
		}
		return keys;
	}
	/** Canonical form of a sort spec, e.g. ` Price ` -> `Price:asc`. Empty when nothing is valid. */
	function normalizeSort(spec) {
		return parseSort(spec).map(({ field, dir }) => `${field}:${dir}`).join(",");
	}
	/** Stable sort. Items without a value go last in both directions; ties keep the feed order. */
	function sortItems(fields, spec, locale) {
		const keys = parseSort(spec);
		const items = [...fields.items];
		if (!keys.length) return items;
		const collator = new Intl.Collator(locale, { numeric: true });
		const columns = keys.map(({ field, dir }) => {
			const values = fields.comparables(field);
			return {
				sign: dir === "desc" ? -1 : 1,
				get: (item) => {
					var _values$get;
					return (_values$get = values.get(item.id)) === null || _values$get === void 0 ? void 0 : _values$get[0];
				}
			};
		});
		return items.sort((a, b) => {
			for (const { sign, get } of columns) {
				const x = get(a);
				const y = get(b);
				if (x === y) continue;
				if (x === void 0) return 1;
				if (y === void 0) return -1;
				const order = typeof x === "number" && typeof y === "number" ? x - y : collator.compare(String(x), String(y));
				if (order) return order * sign;
			}
			return 0;
		});
	}
	// src/utils/dom.ts
	/** Small DOM helpers. No assumptions about tags, classes or layout. */
	var NATIVE_CONTROL = "input, select, textarea";
	/** Trimmed attribute value, `''` when missing. */
	function attr(el, name) {
		var _el$getAttribute$trim, _el$getAttribute;
		return (_el$getAttribute$trim = (_el$getAttribute = el.getAttribute(name)) === null || _el$getAttribute === void 0 ? void 0 : _el$getAttribute.trim()) !== null && _el$getAttribute$trim !== void 0 ? _el$getAttribute$trim : "";
	}
	/**
	* Like `attr`, for attributes whose value is an optional name. People often write `true` for an
	* attribute that needs no value, so it counts as empty here.
	*/
	function optionalName(el, name) {
		const value = attr(el, name);
		return value === "true" ? "" : value;
	}
	/** Attribute value from the element or its nearest ancestor that has it, `''` when missing. */
	function inherited(el, name) {
		const owner = el.closest(`[${name}]`);
		return owner ? attr(owner, name) : "";
	}
	/** `true` when the attribute is present and not `"false"`. Inherited from ancestors. */
	function flag(el, name) {
		return !!el.closest(`[${name}]`) && inherited(el, name) !== "false";
	}
	/** Like `querySelectorAll`, but `root` itself can match too. */
	function findAll(root, selector) {
		const found = Array.from(root.querySelectorAll(selector));
		if (root instanceof HTMLElement && root.matches(selector)) found.unshift(root);
		return found;
	}
	function isNative(el) {
		return el.matches(NATIVE_CONTROL);
	}
	/** The element itself or the native control inside it (Webflow wraps inputs in labels). */
	function nativeOf(el) {
		return isNative(el) ? el : el.querySelector(NATIVE_CONTROL);
	}
	var visibility = /* @__PURE__ */ new WeakMap();
	/**
	* Shows or hides an element whatever its CSS says. Designers usually hide "empty" or "loading"
	* elements with a class, so removing the inline style is not always enough to show them:
	* `wfl-display` (default `block`) is then used.
	*/
	function setVisible(el, visible) {
		const previous = visibility.get(el);
		if ((previous === null || previous === void 0 ? void 0 : previous.visible) === visible) return;
		const inline = el.style.getPropertyValue("display");
		const display = previous ? previous.display : inline === "none" ? "" : inline;
		visibility.set(el, {
			visible,
			display
		});
		if (!visible) {
			el.style.setProperty("display", "none", "important");
			return;
		}
		el.style.removeProperty("display");
		if (display) el.style.setProperty("display", display);
		el.hidden = false;
		if (getComputedStyle(el).display === "none") el.style.setProperty("display", attr(el, "wfl-display") || "block", "important");
	}
	function toggleClasses(el, classes, on) {
		for (const name of classes.split(/\s+/)) if (name) el.classList.toggle(name, on);
	}
	/** Disables native controls, and marks any other element as disabled. */
	function setDisabled(el, disabled) {
		if ("disabled" in el) el.disabled = disabled;
		else if (disabled) el.setAttribute("aria-disabled", "true");
		else el.removeAttribute("aria-disabled");
	}
	/** Makes any element (button, link, div...) act as a button, also from the keyboard. */
	function asButton(el, signal, onPress) {
		const options = signal ? { signal } : {};
		const press = (event) => {
			event.preventDefault();
			if (el.getAttribute("aria-disabled") !== "true") onPress(event);
		};
		el.addEventListener("click", press, options);
		if (el.matches("button, input, summary")) return;
		if (!el.hasAttribute("role")) el.setAttribute("role", "button");
		if (!el.matches("a[href]") && !el.hasAttribute("tabindex")) el.tabIndex = 0;
		el.addEventListener("keydown", (event) => {
			if (event.target !== el) return;
			if (event.key === " " || event.key === "Enter" && !el.matches("a[href]")) press(event);
		}, options);
	}
	/** Text of an element on one line, without facet counts and the brackets around them. */
	function textOf(el) {
		var _copy$textContent;
		const copy = el.cloneNode(true);
		const counts = Array.from(copy.querySelectorAll("[wfl-facet-count]"));
		for (const node of counts) node.remove();
		const text = ((_copy$textContent = copy.textContent) !== null && _copy$textContent !== void 0 ? _copy$textContent : "").replace(/\s+/g, " ");
		return (counts.length ? text.replace(/\(\s*\)|\[\s*\]/g, "") : text).trim();
	}
	/** Deepest first descendant: where the text usually lives in simple markup. */
	function leafOf(el) {
		let leaf = el;
		while (leaf.firstElementChild) leaf = leaf.firstElementChild;
		return leaf;
	}
	// src/config.ts
	/** Reads the attributes of a `[wfl-list]` element into a typed config. */
	var MODES = [
		"all",
		"more",
		"infinite",
		"pages"
	];
	function positiveInt(value) {
		const n = Number(value);
		return Number.isInteger(n) && n > 0 ? n : null;
	}
	/** A locale the browser accepts, or `undefined` (its default) so `Intl` never throws. */
	function safeLocale(value) {
		try {
			return value ? Intl.getCanonicalLocales(value)[0] : void 0;
		} catch {
			return;
		}
	}
	function readConfig(el) {
		const mode = attr(el, "wfl-mode").toLowerCase();
		const reinit = el.hasAttribute("wfl-reinit") ? attr(el, "wfl-reinit") : "ix2";
		const margin = Number(attr(el, "wfl-infinite-margin") || 300);
		return {
			name: optionalName(el, "wfl-list"),
			feeds: attr(el, "wfl-feed").split(",").map((url) => url.trim()).filter(Boolean),
			key: camelCase(attr(el, "wfl-key")) || "id",
			mode: MODES.includes(mode) ? mode : "all",
			pageSize: positiveInt(attr(el, "wfl-page-size")),
			sort: normalizeSort(attr(el, "wfl-sort")),
			types: parseTypeHints(attr(el, "wfl-types")),
			where: attr(el, "wfl-where"),
			url: attr(el, "wfl-url") !== "false",
			cache: attr(el, "wfl-cache") !== "false",
			maxAge: parseMaxAge(attr(el, "wfl-cache-max-age")),
			locale: safeLocale(attr(el, "wfl-locale") || attr(document.documentElement, "lang")),
			reinit: reinit.split(",").map((name) => name.trim()).filter((name) => name && name !== "none" && name !== "false"),
			scroll: attr(el, "wfl-scroll") !== "false",
			infiniteMargin: Number.isFinite(margin) ? margin : 300
		};
	}
	// src/data/concurrency.ts
	/**
	* Maps `input` through async `fn` with at most `limit` calls in flight.
	* Results keep input order. Rejects on the first failure and stops starting new calls.
	*/
	function pMap(input, fn, limit) {
		const results = new Array(input.length);
		if (input.length === 0) return Promise.resolve(results);
		const workers = Math.max(1, Math.min(Math.floor(limit) || 1, input.length));
		return new Promise((resolve, reject) => {
			let next = 0;
			let done = 0;
			let failed = false;
			const run = () => {
				if (failed || next >= input.length) return;
				const index = next++;
				fn(input[index], index).then((value) => {
					results[index] = value;
					done++;
					if (done === input.length) resolve(results);
					else run();
				}, (err) => {
					failed = true;
					reject(err);
				});
			};
			for (let i = 0; i < workers; i++) run();
		});
	}
	// src/data/fetch.ts
	/** Error raised by the data layer. `code` tells callers whether a retry could help. */
	var FeedError = class extends Error {
		constructor(code, url, message, status) {
			super(message);
			this.name = "FeedError";
			this.code = code;
			this.url = url;
			this.status = status;
		}
	};
	function abortError(url) {
		return new FeedError("abort", url, `Request aborted: ${url}`);
	}
	/** Resolves after `ms`, or rejects early when `signal` aborts. */
	function sleep(ms, signal, url = "") {
		return new Promise((resolve, reject) => {
			if (signal === null || signal === void 0 ? void 0 : signal.aborted) return reject(abortError(url));
			const onAbort = () => {
				clearTimeout(timer);
				reject(abortError(url));
			};
			const timer = setTimeout(() => {
				signal === null || signal === void 0 || signal.removeEventListener("abort", onAbort);
				resolve();
			}, ms);
			signal === null || signal === void 0 || signal.addEventListener("abort", onAbort, { once: true });
		});
	}
	async function attempt(url, timeout, fetchImpl, signal) {
		const controller = new AbortController();
		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			controller.abort();
		}, timeout);
		const onAbort = () => controller.abort();
		signal === null || signal === void 0 || signal.addEventListener("abort", onAbort, { once: true });
		try {
			const res = await fetchImpl(url, {
				signal: controller.signal,
				credentials: "same-origin",
				cache: "no-cache"
			});
			if (!res.ok) throw new FeedError("http", url, `HTTP ${res.status} for ${url}`, res.status);
			return await res.text();
		} catch (err) {
			if (err instanceof FeedError) throw err;
			if (signal === null || signal === void 0 ? void 0 : signal.aborted) throw abortError(url);
			if (timedOut) throw new FeedError("timeout", url, `Timed out after ${timeout} ms: ${url}`);
			throw new FeedError("network", url, `Network error for ${url}: ${String(err)}`);
		} finally {
			clearTimeout(timer);
			signal === null || signal === void 0 || signal.removeEventListener("abort", onAbort);
		}
	}
	/** Fetches a URL as text with a per-attempt timeout and retries with exponential backoff. */
	async function fetchText(url, options = {}) {
		var _options$fetch;
		const { timeout = 1e4, retries = 1, backoff = 500, signal } = options;
		const fetchImpl = (_options$fetch = options.fetch) !== null && _options$fetch !== void 0 ? _options$fetch : fetch;
		for (let i = 0;; i++) {
			if (signal === null || signal === void 0 ? void 0 : signal.aborted) throw abortError(url);
			try {
				return await attempt(url, timeout, fetchImpl, signal);
			} catch (err) {
				const e = err;
				if (e.code === "abort" || e.code === "http" && e.status !== void 0 && e.status < 500 && e.status !== 408 && e.status !== 429 || i >= retries) throw e;
				await sleep(backoff * 2 ** i, signal, url);
			}
		}
	}
	// src/data/pagination.ts
	/** Finds the query parameter whose name ends in `_page`. Never hardcode it: Webflow generates it. */
	function findPageParam(url) {
		try {
			for (const name of new URL(url).searchParams.keys()) if (name.endsWith("_page")) return name;
		} catch {}
		return null;
	}
	/** Parses page-count text such as `"1 / 5"` or `"1/5"`. */
	function parsePageCount(text) {
		var _parts$, _parts$2;
		if (!text) return null;
		const parts = text.split("/");
		if (parts.length !== 2) return null;
		const current = Number((_parts$ = parts[0]) === null || _parts$ === void 0 ? void 0 : _parts$.trim());
		const total = Number((_parts$2 = parts[1]) === null || _parts$2 === void 0 ? void 0 : _parts$2.trim());
		if (!Number.isInteger(current) || !Number.isInteger(total)) return null;
		if (current < 1 || total < 1 || current > total) return null;
		return {
			current,
			total
		};
	}
	/** Builds the URL of page `n`, keeping other query parameters of the feed URL. */
	function buildPageUrl(feedUrl, param, n) {
		const url = new URL(feedUrl);
		url.searchParams.set(param, String(n));
		return url.href;
	}
	/** Reads the pagination controls of a parsed feed page. `pageUrl` resolves relative links. */
	function readPagination(doc, pageUrl) {
		var _doc$querySelector;
		const next = doc.querySelector(".w-pagination-next");
		const href = next === null || next === void 0 ? void 0 : next.getAttribute("href");
		let nextUrl = null;
		if (href) try {
			nextUrl = new URL(href, pageUrl).href;
		} catch {
			nextUrl = null;
		}
		return {
			nextUrl,
			param: nextUrl ? findPageParam(nextUrl) : null,
			count: parsePageCount((_doc$querySelector = doc.querySelector(".w-page-count")) === null || _doc$querySelector === void 0 ? void 0 : _doc$querySelector.textContent)
		};
	}
	// src/data/parse.ts
	var TRUE_VALUES = /* @__PURE__ */ new Set([
		"true",
		"1",
		"yes",
		"on"
	]);
	/** `data-main-image` → `mainImage` (same rule as `HTMLElement.dataset`). */
	function toFieldName(attrName) {
		return camelCase(attrName.slice(5));
	}
	function splitList(raw) {
		return raw.split(",").map((s) => s.trim()).filter(Boolean);
	}
	/** Coerces a raw attribute value. Returns `undefined` when the value should be omitted. */
	function coerce(raw, type = "text") {
		const value = raw.trim();
		switch (type) {
			case "number": {
				if (!value) return void 0;
				const n = Number(value);
				return Number.isFinite(n) ? n : void 0;
			}
			case "date": {
				if (!value) return void 0;
				const t = Date.parse(value);
				return Number.isNaN(t) ? void 0 : t;
			}
			case "list": return splitList(value);
			case "boolean": return TRUE_VALUES.has(value.toLowerCase());
			default: return raw;
		}
	}
	/**
	* Reads the `data-*` attributes of `el` as raw strings, and `wfl-ref` spans under `refRoot`
	* (multi-reference values from nested lists) as arrays.
	*/
	function readRawItem(el, refRoot = el) {
		const raw = {};
		for (const attr of Array.from(el.attributes)) if (attr.name.startsWith("data-") && attr.name.length > 5) raw[toFieldName(attr.name)] = attr.value;
		for (const ref of Array.from(refRoot.querySelectorAll("[wfl-ref]"))) {
			var _ref$getAttribute, _ref, _ref$getAttribute2;
			const field = camelCase((_ref$getAttribute = ref.getAttribute("wfl-ref")) !== null && _ref$getAttribute !== void 0 ? _ref$getAttribute : "");
			const value = ((_ref = (_ref$getAttribute2 = ref.getAttribute("data-value")) !== null && _ref$getAttribute2 !== void 0 ? _ref$getAttribute2 : ref.textContent) !== null && _ref !== void 0 ? _ref : "").trim();
			if (!field || !value) continue;
			const current = raw[field];
			const list = Array.isArray(current) ? current : typeof current === "string" ? splitList(current) : [];
			if (!list.includes(value)) list.push(value);
			raw[field] = list;
		}
		return raw;
	}
	/** Applies the key field and type hints. Returns `null` when the key is missing or empty. */
	function toItem(raw, options = {}) {
		var _options$key, _options$types;
		const key = (_options$key = options.key) !== null && _options$key !== void 0 ? _options$key : "id";
		const types = (_options$types = options.types) !== null && _options$types !== void 0 ? _options$types : {};
		const rawKey = raw[key];
		const id = typeof rawKey === "string" || typeof rawKey === "number" ? String(rawKey).trim() : "";
		if (!id) return null;
		const item = { id };
		for (const [field, value] of Object.entries(raw)) {
			var _options$onWarning;
			if (field === "id") continue;
			if (typeof value !== "string") {
				item[field] = Array.isArray(value) ? [...value] : value;
				continue;
			}
			const type = types[field];
			const coerced = coerce(value, type);
			if (coerced !== void 0) item[field] = coerced;
			else if (type && value.trim()) (_options$onWarning = options.onWarning) === null || _options$onWarning === void 0 || _options$onWarning.call(options, {
				itemId: id,
				field,
				type,
				value
			});
		}
		return item;
	}
	/** Converts raw items, skipping those without a key and duplicate ids. Keeps order. */
	function toItems(raws, options = {}) {
		const items = [];
		for (const raw of raws) {
			const item = toItem(raw, options);
			if (item) items.push(item);
		}
		return dedupeById(items);
	}
	/** Reads every `[wfl-item]` under `root`, in document order. */
	function readRawItems(root) {
		return Array.from(root.querySelectorAll("[wfl-item]")).map((el) => readRawItem(el));
	}
	/** Keeps the first occurrence of each id, preserving order. */
	function dedupeById(items) {
		const seen = /* @__PURE__ */ new Set();
		const out = [];
		for (const item of items) {
			if (seen.has(item.id)) continue;
			seen.add(item.id);
			out.push(item);
		}
		return out;
	}
	// src/data/feedSource.ts
	/** Absolute feed URL, as used for requests and cache keys. */
	function resolveFeedUrl(url, baseUrl) {
		return new URL(url, baseUrl !== null && baseUrl !== void 0 ? baseUrl : location.href).href;
	}
	function parseHtml(html) {
		return new DOMParser().parseFromString(html, "text/html");
	}
	/**
	* Loads every item from a Webflow feed page with native pagination (library-spec §3.2):
	* page 1 → discover the `*_page` param and page count → pages 2..N in parallel,
	* or, without a usable page count, follow "Next" links one by one.
	* Items stay raw and may repeat across pages; `toItems()` types and de-duplicates them.
	* Any page failing (after its retry) fails the whole load: partial data would give wrong
	* filters and counts, so the caller keeps the native list instead.
	*/
	function createFeedSource(options) {
		var _options$concurrency;
		const concurrency = (_options$concurrency = options.concurrency) !== null && _options$concurrency !== void 0 ? _options$concurrency : 5;
		return { async load(signal) {
			const feedUrl = resolveFeedUrl(options.url, options.baseUrl);
			const get = (url) => fetchText(url, {
				...options.fetch,
				signal
			});
			const first = parseHtml(await get(feedUrl));
			const pages = [readRawItems(first)];
			const { nextUrl, param, count } = readPagination(first, feedUrl);
			if (nextUrl && param && count && count.total > 1) {
				const urls = [];
				for (let n = 2; n <= count.total; n++) urls.push(buildPageUrl(feedUrl, param, n));
				const rest = await pMap(urls, async (url) => readRawItems(parseHtml(await get(url))), concurrency);
				pages.push(...rest);
			} else if (nextUrl) {
				const visited = /* @__PURE__ */ new Set([feedUrl]);
				let url = nextUrl;
				while (url && !visited.has(url)) {
					visited.add(url);
					const doc = parseHtml(await get(url));
					pages.push(readRawItems(doc));
					url = readPagination(doc, url).nextUrl;
				}
			}
			if (signal === null || signal === void 0 ? void 0 : signal.aborted) throw new FeedError("abort", feedUrl, `Request aborted: ${feedUrl}`);
			return pages.flat();
		} };
	}
	// src/data/feedStore.ts
	/** Feed sources shared by every list on the page. */
	function createFeedStore(create = (url) => createFeedSource({ url })) {
		const sources = /* @__PURE__ */ new Map();
		return { source(feed) {
			const url = resolveFeedUrl(feed);
			let shared = sources.get(url);
			if (!shared) {
				const inner = create(url);
				let inFlight = null;
				shared = { load: () => {
					var _inFlight;
					(_inFlight = inFlight) !== null && _inFlight !== void 0 || (inFlight = inner.load().finally(() => inFlight = null));
					return inFlight;
				} };
				sources.set(url, shared);
			}
			return {
				url,
				source: shared
			};
		} };
	}
	// src/data/combine.ts
	/**
	* Keeps the order of the sources and of the items in each. Ids only have to be unique within
	* one source: when an id is already taken by an earlier source it becomes `id~2`, `id~3`, …
	* (the number starts at the source's position, counted from 1).
	*/
	function combine(lists) {
		const items = [];
		const sourceOf = /* @__PURE__ */ new Map();
		const renamed = lists.map(() => /* @__PURE__ */ new Map());
		lists.forEach((list, source) => {
			for (const item of list) {
				var _renamed$source;
				let id = item.id;
				for (let n = 1; sourceOf.has(id); n++) id = `${item.id}~${source + n}`;
				if (id !== item.id) (_renamed$source = renamed[source]) === null || _renamed$source === void 0 || _renamed$source.set(item.id, id);
				sourceOf.set(id, source);
				items.push(id === item.id ? item : {
					...item,
					id
				});
			}
		});
		return {
			items,
			sourceOf,
			idFor(source, id) {
				var _renamed$source2;
				const known = (_renamed$source2 = renamed[source]) === null || _renamed$source2 === void 0 ? void 0 : _renamed$source2.get(id);
				if (known) return known;
				return sourceOf.get(id) === source || source === 0 ? id : `${id}~${source + 1}`;
			}
		};
	}
	// src/engine/facets.ts
	/**
	* Filters the items and collects the facet bases in a single pass, by counting failed conditions:
	* - none failed: the item is a result and belongs to every base;
	* - exactly one failed, and it is an `any` filter's own selection: it belongs to that base only;
	* - otherwise it belongs to none.
	*
	* So an `any` option is counted as if it replaced the filter's current selection, while for
	* `all` filters (whose base is the results) it is counted as if added to the selection.
	*/
	function matchItems(items, conditions) {
		const results = [];
		const bases = /* @__PURE__ */ new Map();
		for (const { facet } of conditions) if (facet !== null) bases.set(facet, []);
		for (const item of items) {
			let failed = null;
			let failures = 0;
			for (const condition of conditions) {
				if (condition.test(item)) continue;
				failed = condition;
				if (++failures > 1) break;
			}
			if (failures === 0) {
				results.push(item);
				for (const base of bases.values()) base.push(item);
			} else if (failures === 1 && failed && failed.facet !== null) {
				var _bases$get;
				(_bases$get = bases.get(failed.facet)) === null || _bases$get === void 0 || _bases$get.push(item);
			}
		}
		return {
			results,
			base: (key) => {
				var _bases$get2;
				return (_bases$get2 = bases.get(key)) !== null && _bases$get2 !== void 0 ? _bases$get2 : results;
			}
		};
	}
	// src/engine/normalize.ts
	var ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
	var DAY_MS = 864e5;
	/** Lower-case, trimmed, without diacritics: "  Café " -> "cafe". */
	function normalizeText(value) {
		return String(value !== null && value !== void 0 ? value : "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
	}
	/** Field value as a flat array without empty entries. Commas split only `list` fields. */
	function toValues(value, type) {
		if (Array.isArray(value)) return value.filter((v) => v !== null && v !== void 0 && v !== "");
		if (value === null || value === void 0) return [];
		if (typeof value === "string") {
			if (!value.trim()) return [];
			return type === "list" ? splitList(value) : [value];
		}
		return [value];
	}
	/** Canonical key used to compare values for equality: `10` = `10.0`, `yes` = `true`. */
	function valueKey(value, type) {
		if (type === "number" || type === "date" || type === "boolean") {
			const typed = typeof value === "string" ? coerce(value, type) : value;
			if (typed !== void 0) return String(typed);
		}
		return normalizeText(value);
	}
	/** A value that can be ordered: a number for numeric fields, normalised text otherwise. */
	function toComparable(value, type) {
		if (typeof value === "number") return value;
		if (typeof value === "boolean") return value ? 1 : 0;
		if (type === "number" || type === "date" || type === "boolean") {
			const typed = coerce(String(value), type);
			return typed === void 0 ? null : Number(typed);
		}
		return normalizeText(value) || null;
	}
	/**
	* Infers a type from the data. Used only for sorting and range comparisons: `number` when every
	* non-empty value is a plain number, `date` when every one is an ISO date, otherwise text.
	*/
	function inferType(items, field) {
		var _type;
		let type = null;
		for (const item of items) {
			const value = item[field];
			if (Array.isArray(value)) return "list";
			for (const v of toValues(value, "text")) {
				const next = typeof v === "boolean" ? "boolean" : typeof v === "number" || Number.isFinite(Number(v)) ? "number" : typeof v === "string" && ISO_DATE.test(v.trim()) ? "date" : "text";
				if (next === "text" || type && type !== next) return "text";
				type = next;
			}
		}
		return (_type = type) !== null && _type !== void 0 ? _type : "text";
	}
	/**
	* Parses `10-200`, `10-`, `-200`, or the `..` form for dates and negative numbers
	* (`2026-01-01..2026-02-01`, `-10..5`). Returns `null` when there is no usable bound.
	*/
	function parseRange(text) {
		var _match$, _match$2;
		const value = text.trim();
		const match = value.includes("..") ? /^(.*?)\.\.(.*)$/.exec(value) : /^(\d+(?:\.\d+)?)?\s*-\s*(\d+(?:\.\d+)?)?$/.exec(value);
		const min = match === null || match === void 0 || (_match$ = match[1]) === null || _match$ === void 0 ? void 0 : _match$.trim();
		const max = match === null || match === void 0 || (_match$2 = match[2]) === null || _match$2 === void 0 ? void 0 : _match$2.trim();
		if (!min && !max) return null;
		return {
			...min ? { min } : {},
			...max ? { max } : {}
		};
	}
	/** Inverse of `parseRange`. */
	function formatRange({ min = "", max = "" }) {
		const plain = (v) => !v || /^\d+(\.\d+)?$/.test(v);
		return min + (plain(min) && plain(max) ? "-" : "..") + max;
	}
	/** Comparable bound. A date-only upper bound includes the whole day. */
	function toBound(text, type, upper = false) {
		if (!(text === null || text === void 0 ? void 0 : text.trim())) return null;
		const bound = toComparable(text, type);
		return upper && type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(text.trim()) && typeof bound === "number" ? bound + DAY_MS - 1 : bound;
	}
	/** `true` when `value` is within the inclusive bounds. Mixed types never match. */
	function inBounds(value, min, max) {
		if (min !== null && (typeof min !== typeof value || value < min)) return false;
		return max === null || typeof max === typeof value && value <= max;
	}
	// src/engine/fields.ts
	function memo(compute) {
		const cache = /* @__PURE__ */ new Map();
		return (key) => {
			let value = cache.get(key);
			if (value === void 0) {
				value = compute(key);
				cache.set(key, value);
			}
			return value;
		};
	}
	function createFields(items, types) {
		const typeOf = memo((field) => {
			var _types$field;
			return (_types$field = types[field]) !== null && _types$field !== void 0 ? _types$field : inferType(items, field);
		});
		const values = (item, field) => {
			var _types$field2;
			return toValues(item[field], (_types$field2 = types[field]) !== null && _types$field2 !== void 0 ? _types$field2 : "text");
		};
		return {
			items,
			typeOf,
			values,
			texts: memo((field) => new Map(items.map((item) => [item.id, values(item, field).map(normalizeText)]))),
			comparables: memo((field) => {
				const type = typeOf(field);
				return new Map(items.map((item) => [item.id, values(item, field).map((v) => toComparable(v, type)).filter((v) => v !== null)]));
			})
		};
	}
	// src/engine/search.ts
	var URL_LIKE = /^(https?:)?\//i;
	/** One normalised text per item. Values are joined by a newline so a word cannot span two. */
	function buildHaystacks(fields, searchFields) {
		const all = !searchFields.length || searchFields.includes("*");
		return new Map(fields.items.map((item) => {
			const names = all ? Object.keys(item).filter((name) => name !== "id") : searchFields;
			const texts = [];
			for (const name of names) for (const value of fields.values(item, name)) if (!all || typeof value === "string" && !URL_LIKE.test(value)) texts.push(normalizeText(value));
			return [item.id, texts.join("\n")];
		}));
	}
	/** Every word must appear somewhere (substring match). `null` for an empty query. */
	function createSearchTest(query, haystacks) {
		const words = normalizeText(query).split(/\s+/).filter(Boolean);
		if (!words.length) return null;
		const texts = haystacks();
		return (item) => {
			var _texts$get;
			const text = (_texts$get = texts.get(item.id)) !== null && _texts$get !== void 0 ? _texts$get : "";
			return words.every((word) => text.includes(word));
		};
	}
	// src/engine/filter.ts
	function buildIndex(fields, field, type = "text") {
		const index = /* @__PURE__ */ new Map();
		for (const item of fields.items) for (const value of fields.values(item, field)) {
			const key = valueKey(value, type);
			const ids = index.get(key);
			if (ids) ids.add(item.id);
			else index.set(key, /* @__PURE__ */ new Set([item.id]));
		}
		return index;
	}
	var never = () => false;
	function rangeTest(ctx, field, min, max) {
		const comparables = ctx.fields.comparables(field);
		return (item) => {
			var _comparables$get$some, _comparables$get;
			return (_comparables$get$some = (_comparables$get = comparables.get(item.id)) === null || _comparables$get === void 0 ? void 0 : _comparables$get.some((v) => inBounds(v, min, max))) !== null && _comparables$get$some !== void 0 ? _comparables$get$some : false;
		};
	}
	/** Test for one option of a filter. */
	function optionTest(ctx, def, value) {
		const { field, op } = def;
		if (op === "eq") {
			var _ctx$types$field;
			const ids = ctx.index(field).get(valueKey(value, (_ctx$types$field = ctx.types[field]) !== null && _ctx$types$field !== void 0 ? _ctx$types$field : "text"));
			return ids ? (item) => ids.has(item.id) : never;
		}
		if (op === "contains") {
			const needle = normalizeText(value);
			const texts = ctx.fields.texts(field);
			return (item) => {
				var _texts$get$some, _texts$get;
				return (_texts$get$some = (_texts$get = texts.get(item.id)) === null || _texts$get === void 0 ? void 0 : _texts$get.some((text) => text.includes(needle))) !== null && _texts$get$some !== void 0 ? _texts$get$some : false;
			};
		}
		const range = op === "range" ? parseRange(value) : op === "gte" ? { min: value } : { max: value };
		const type = ctx.fields.typeOf(field);
		const min = toBound(range === null || range === void 0 ? void 0 : range.min, type);
		const max = toBound(range === null || range === void 0 ? void 0 : range.max, type, true);
		return min === null && max === null ? never : rangeTest(ctx, field, min, max);
	}
	/** Turns the state into conditions. All of them must hold (fields combine with AND). */
	function buildConditions(ctx, state) {
		const conditions = [];
		for (const def of ctx.filters) {
			const selected = state.values[def.key];
			if (!(selected === null || selected === void 0 ? void 0 : selected.length)) continue;
			const tests = selected.map((value) => optionTest(ctx, def, value));
			const any = def.match === "any";
			conditions.push({
				facet: any ? def.key : null,
				test: any ? (item) => tests.some((t) => t(item)) : (item) => tests.every((t) => t(item))
			});
		}
		for (const [field, range] of Object.entries(state.ranges)) {
			const type = ctx.fields.typeOf(field);
			const min = toBound(range.min, type);
			const max = toBound(range.max, type, true);
			if (min === null && max === null) continue;
			conditions.push({
				facet: null,
				test: rangeTest(ctx, field, min, max)
			});
		}
		const search = createSearchTest(state.search, ctx.haystacks);
		if (search) conditions.push({
			facet: null,
			test: search
		});
		return conditions;
	}
	// src/engine/index.ts
	function createEngine(items, options = {}) {
		const { filters = [], searchFields = [], types = {}, locale } = options;
		const fields = createFields(items, types);
		const haystacks = memo(() => buildHaystacks(fields, searchFields));
		const sorted = memo((spec) => sortItems(fields, spec, locale));
		const ctx = {
			fields,
			filters,
			types,
			index: memo((field) => buildIndex(fields, field, types[field])),
			haystacks: () => haystacks(null)
		};
		for (const def of filters) if (def.op === "eq") ctx.index(def.field);
		return {
			query(state) {
				const { results, base } = matchItems(sorted(normalizeSort(state.sort)), buildConditions(ctx, state));
				return {
					results,
					count(filterKey, value) {
						const def = filters.find((f) => f.key === filterKey);
						if (!def) return 0;
						const test = optionTest(ctx, def, value);
						return base(filterKey).reduce((n, item) => test(item) ? n + 1 : n, 0);
					}
				};
			},
			extent(field) {
				let min = 1e400;
				let max = -1e400;
				for (const values of fields.comparables(field).values()) for (const value of values) {
					if (typeof value !== "number") return null;
					min = Math.min(min, value);
					max = Math.max(max, value);
				}
				return min <= max ? [min, max] : null;
			},
			distinct(field) {
				const seen = /* @__PURE__ */ new Map();
				for (const item of items) for (const value of fields.values(item, field)) {
					var _types$field;
					const key = valueKey(value, (_types$field = types[field]) !== null && _types$field !== void 0 ? _types$field : "text");
					if (!seen.has(key)) seen.set(key, String(value).trim());
				}
				return [...seen.values()].sort(new Intl.Collator(locale, { numeric: true }).compare);
			},
			typeOf: fields.typeOf
		};
	}
	// src/engine/types.ts
	function emptyState() {
		return {
			values: {},
			ranges: {},
			search: "",
			sort: "",
			page: 1
		};
	}
	// src/scope.ts
	/** Decides which list instance an element on the page belongs to. */
	var OWNER_ATTRS = [
		"wfl-for",
		"wfl-filters",
		"wfl-list"
	];
	/**
	* Owner of an element: the nearest non-empty `wfl-for`, `wfl-filters` or `wfl-list` on it or its
	* ancestors. Without one, the element belongs to the only list on the page (`solo`). This lets
	* designers place controls, counters and buttons anywhere, also several copies of them
	* (e.g. a desktop sidebar and a mobile drawer).
	*/
	function ownerOf(el) {
		for (let node = el; node; node = node.parentElement) for (const name of OWNER_ATTRS) {
			const value = optionalName(node, name);
			if (value) return value;
		}
		return null;
	}
	function createScope(name, solo, isInCard) {
		return {
			name,
			all: (selector) => findAll(document, selector).filter((el) => {
				const owner = ownerOf(el);
				return (owner === null ? solo : owner === name) && !isInCard(el);
			})
		};
	}
	// src/state/store.ts
	function createStore(initial) {
		let current = initial;
		const listeners = /* @__PURE__ */ new Set();
		return {
			get: () => current,
			set(value) {
				current = value;
				for (const listener of [...listeners]) listener(value);
			},
			subscribe(listener) {
				listeners.add(listener);
				return () => listeners.delete(listener);
			}
		};
	}
	// src/state/url.ts
	/** State <-> query string (library-spec §7). Pure: takes and returns strings. */
	var RESERVED = [
		"q",
		"sort",
		"page",
		"wfl-debug"
	];
	function decode(text) {
		try {
			return decodeURIComponent(text.replace(/\+/g, " "));
		} catch {
			return text;
		}
	}
	/** Encodes a value but keeps `,` and `:` readable. */
	function encode(text) {
		return encodeURIComponent(text).replace(/%2C/g, ",").replace(/%3A/g, ":");
	}
	function paramNames(schema) {
		const name = (base) => schema.prefix ? `${schema.prefix}.${base}` : base;
		const field = (key) => name(RESERVED.includes(key) ? `f:${key}` : key);
		return {
			filter: field,
			range: (key) => schema.filters.includes(key) ? `${field(key)}:range` : field(key),
			search: name("q"),
			sort: name("sort"),
			page: name("page")
		};
	}
	function pairsOf(search) {
		return search.replace(/^\?/, "").split("&").filter(Boolean).map((raw) => {
			const at = raw.indexOf("=");
			return {
				name: decode(at < 0 ? raw : raw.slice(0, at)),
				value: decode(at < 0 ? "" : raw.slice(at + 1)),
				raw
			};
		});
	}
	/** Joins values with commas; commas inside a value are escaped with a backslash. */
	function joinValues(values) {
		return values.map((v) => v.replace(/[\\,]/g, "\\$&")).join(",");
	}
	function splitValues(text) {
		var _text$match;
		return ((_text$match = text.match(/(?:\\.|[^,\\])+/g)) !== null && _text$match !== void 0 ? _text$match : []).map((v) => v.replace(/\\(.)/g, "$1").trim()).filter(Boolean);
	}
	/** Reads the state from a query string. Parameters that are absent keep their default. */
	function readUrlState(search, schema, defaults) {
		var _params$get, _positiveInt, _params$get2;
		const names = paramNames(schema);
		const params = new Map(pairsOf(search).map(({ name, value }) => [name, value]));
		const state = {
			...defaults,
			values: { ...defaults.values },
			ranges: { ...defaults.ranges },
			page: 1
		};
		for (const key of schema.filters) {
			const value = params.get(names.filter(key));
			if (value !== void 0) state.values[key] = splitValues(value);
		}
		for (const field of schema.ranges) {
			var _parseRange;
			const value = params.get(names.range(field));
			if (value !== void 0) state.ranges[field] = (_parseRange = parseRange(value)) !== null && _parseRange !== void 0 ? _parseRange : {};
		}
		state.search = (_params$get = params.get(names.search)) !== null && _params$get !== void 0 ? _params$get : defaults.search;
		const sort = params.get(names.sort);
		if (sort !== void 0) state.sort = normalizeSort(sort);
		state.page = (_positiveInt = positiveInt((_params$get2 = params.get(names.page)) !== null && _params$get2 !== void 0 ? _params$get2 : "")) !== null && _positiveInt !== void 0 ? _positiveInt : 1;
		return state;
	}
	/**
	* Returns the query string (with `?`, or empty) for the state. Only values that differ from the
	* defaults are written; parameters that are not ours (`utm_*`, other lists) are kept as they are.
	*/
	function buildSearch(search, schema, state, defaults) {
		const names = paramNames(schema);
		const own = /* @__PURE__ */ new Map();
		const put = (name, value, fallback) => own.set(name, value === fallback ? null : value);
		for (const key of schema.filters) {
			const text = (s) => {
				var _s$values$key;
				return joinValues((_s$values$key = s.values[key]) !== null && _s$values$key !== void 0 ? _s$values$key : []);
			};
			put(names.filter(key), text(state), text(defaults));
		}
		for (const field of schema.ranges) {
			const text = (s) => {
				const range = s.ranges[field];
				return (range === null || range === void 0 ? void 0 : range.min) || (range === null || range === void 0 ? void 0 : range.max) ? formatRange(range) : "";
			};
			put(names.range(field), text(state), text(defaults));
		}
		put(names.search, state.search.trim(), defaults.search.trim());
		put(names.sort, state.sort, defaults.sort);
		put(names.page, String(state.page), "1");
		const parts = pairsOf(search).filter(({ name }) => !own.has(name)).map(({ raw }) => raw);
		for (const [name, value] of own) if (value !== null) parts.push(`${encode(name)}=${encode(value)}`);
		return parts.length ? `?${parts.join("&")}` : "";
	}
	// src/ui/controls.ts
	var OPS = [
		"eq",
		"contains",
		"gte",
		"lte",
		"range"
	];
	var IGNORED_INPUTS = [
		"submit",
		"button",
		"reset",
		"hidden",
		"file",
		"image",
		"password"
	];
	/** Selecting this value (or an empty one) clears the filter: the "All" option. */
	var ALL = "*";
	var same = (a, b) => normalizeText(a) === normalizeText(b);
	var isCheckable = (el) => el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio");
	var isSlider = (el) => el instanceof HTMLInputElement && el.type === "range";
	/** The controls behind a `[wfl-filter]` element, which can wrap one option or a whole group. */
	function expand(holder) {
		if (isNative(holder)) return [holder];
		const own = (el) => el.closest("[wfl-filter]") === holder && !el.closest("[wfl-search], [wfl-range-min], [wfl-range-max], [wfl-sort-control]");
		const inside = Array.from(holder.querySelectorAll("input, select, textarea, [wfl-value]")).filter(own);
		const natives = inside.filter((el) => isNative(el) && !IGNORED_INPUTS.includes(el.type));
		const buttons = inside.filter((el) => !isNative(el) && el.tagName !== "OPTION" && !natives.some((n) => el.contains(n)));
		return natives.length || buttons.length ? [...natives, ...buttons] : [holder];
	}
	/** Value of an option: `wfl-value`, then the control's own value (unless "on"), then its label. */
	function valueFor(el, holder, label) {
		var _el$getAttribute;
		const owner = el.closest("[wfl-value]");
		const explicit = owner && holder.contains(owner) ? attr(owner, "wfl-value") : null;
		const native = isCheckable(el) ? ((_el$getAttribute = el.getAttribute("value")) !== null && _el$getAttribute !== void 0 ? _el$getAttribute : "on").trim() : "on";
		const value = explicit !== null && explicit !== void 0 ? explicit : native !== "on" ? native : label;
		return value === ALL ? "" : value;
	}
	function optionValue(option) {
		const value = option.hasAttribute("wfl-value") ? attr(option, "wfl-value") : option.value;
		return value === ALL ? "" : value;
	}
	/** Sets a property only when it differs, so the caret and custom widgets are left alone. */
	function assign(el, value) {
		if (el.value !== value) el.value = value;
	}
	/**
	* Webflow's custom checkboxes and radios show their state on a sibling div. Webflow toggles that
	* class on user events, so this must run after those handlers (it does: rendering is deferred to
	* the next frame), and it always sets the final state.
	*/
	function syncWebflowInput(el) {
		var _el$parentElement$chi, _el$parentElement;
		for (const sibling of Array.from((_el$parentElement$chi = (_el$parentElement = el.parentElement) === null || _el$parentElement === void 0 ? void 0 : _el$parentElement.children) !== null && _el$parentElement$chi !== void 0 ? _el$parentElement$chi : [])) if (sibling !== el && sibling.matches(".w-checkbox-input, .w-radio-input")) sibling.classList.toggle("w--redirected-checked", el.checked);
	}
	function setActive(el, active) {
		toggleClasses(el, inherited(el, "wfl-active-class") || "is-wfl-active", active);
	}
	function createControls(hooks) {
		const { scope, signal, update } = hooks;
		const known = /* @__PURE__ */ new WeakMap();
		const bound = /* @__PURE__ */ new WeakSet();
		const busy = /* @__PURE__ */ new Map();
		const pending = /* @__PURE__ */ new Map();
		const defs = /* @__PURE__ */ new Map();
		const ranges = /* @__PURE__ */ new Set();
		const searchFields = /* @__PURE__ */ new Set();
		const types = {};
		let filters = [];
		let rangeControls = [];
		let searches = [];
		let sortSelects = [];
		let sortOptions = [];
		let clears = [];
		let isBusy = false;
		const once = (el, bind) => {
			if (bound.has(el)) return;
			bound.add(el);
			bind();
		};
		const flush = () => {
			for (const { run } of [...pending.values()]) run();
		};
		/** Discrete change: first apply anything still being typed. */
		const commit = (change) => {
			flush();
			update(change);
		};
		/** Runs `apply` 200 ms (`wfl-debounce`) after the last keystroke, or right away on `change`. */
		const onTyping = (el, apply) => {
			const custom = inherited(el, "wfl-debounce");
			const delay = custom && Number(custom) >= 0 ? Number(custom) : 200;
			const run = () => {
				var _pending$get;
				clearTimeout((_pending$get = pending.get(el)) === null || _pending$get === void 0 ? void 0 : _pending$get.timer);
				pending.delete(el);
				update((state) => apply(el.value, state), true);
			};
			const schedule = () => {
				var _pending$get2;
				clearTimeout((_pending$get2 = pending.get(el)) === null || _pending$get2 === void 0 ? void 0 : _pending$get2.timer);
				pending.set(el, {
					timer: window.setTimeout(run, delay),
					run
				});
			};
			el.addEventListener("input", schedule, { signal });
			el.addEventListener("change", () => {
				var _pending$get3;
				return (_pending$get3 = pending.get(el)) === null || _pending$get3 === void 0 ? void 0 : _pending$get3.run();
			}, { signal });
			signal.addEventListener("abort", () => {
				var _pending$get4;
				return clearTimeout((_pending$get4 = pending.get(el)) === null || _pending$get4 === void 0 ? void 0 : _pending$get4.timer);
			});
		};
		const toggle = (values, value, on) => {
			const rest = values.filter((v) => !same(v, value));
			return on ? [...rest, value] : rest;
		};
		const has = (state, { key, value }) => {
			var _state$values$key;
			const selected = (_state$values$key = state.values[key]) !== null && _state$values$key !== void 0 ? _state$values$key : [];
			return value ? selected.some((v) => same(v, value)) : !selected.length;
		};
		function bindFilter(control) {
			const { el, kind, key, value, single } = control;
			const set = (next) => commit((state) => {
				var _state$values$key2;
				state.values[key] = value || kind === "select" ? next((_state$values$key2 = state.values[key]) !== null && _state$values$key2 !== void 0 ? _state$values$key2 : []) : [];
			});
			if (kind === "button") asButton(el, signal, () => {
				const on = !has(hooks.getState(), control);
				set((current) => single ? on ? [value] : [] : toggle(current, value, on));
			});
			else if (kind === "check") {
				const input = el;
				input.addEventListener("change", () => set((v) => toggle(v, value, input.checked)), { signal });
			} else if (kind === "radio") el.addEventListener("change", () => set(() => [value]), { signal });
			else if (kind === "select") {
				const select = el;
				select.addEventListener("change", () => set(() => Array.from(select.selectedOptions, optionValue).filter(Boolean)), { signal });
			} else onTyping(el, (text, state) => {
				state.values[key] = text.trim() ? [text.trim()] : [];
			});
		}
		function describe(el, holder, everyControl) {
			var _ref, _ref2, _ref3, _el$closest, _el$labels, _option$querySelector;
			const field = camelCase(attr(holder, "wfl-filter"));
			const rawOp = inherited(el, "wfl-op");
			const op = OPS.includes(rawOp) ? rawOp : "eq";
			const key = op === "gte" || op === "lte" ? `${field}:${op}` : field;
			const kind = isCheckable(el) ? el.type === "radio" ? "radio" : "check" : el instanceof HTMLSelectElement ? "select" : isNative(el) ? "input" : "button";
			const marked = el.closest("[wfl-hide-empty], [wfl-disable-empty]");
			const option = (_ref = (_ref2 = (_ref3 = (_el$closest = el.closest("[wfl-option]")) !== null && _el$closest !== void 0 ? _el$closest : marked && !everyControl.some((other) => other !== el && marked.contains(other)) ? marked : null) !== null && _ref3 !== void 0 ? _ref3 : el.closest("label")) !== null && _ref2 !== void 0 ? _ref2 : (_el$labels = el.labels) === null || _el$labels === void 0 ? void 0 : _el$labels[0]) !== null && _ref !== void 0 ? _ref : el;
			const label = attr(el, "wfl-label") || attr(option, "wfl-label") || (kind === "select" || kind === "input" ? "" : textOf((_option$querySelector = option.querySelector("[wfl-option-label], .w-form-label")) !== null && _option$querySelector !== void 0 ? _option$querySelector : option)) || attr(el, "aria-label");
			const single = kind === "button" ? flag(el, "wfl-single") : kind !== "check" && !el.multiple;
			const existing = defs.get(key);
			if (!existing) {
				const match = !single && inherited(el, "wfl-match") === "all" ? "all" : "any";
				defs.set(key, {
					key,
					field,
					op,
					match
				});
			} else if (existing.op !== op) hooks.warn(`filter "${key}" uses both wfl-op="${existing.op}" and "${op}"; using the first`);
			Object.assign(types, parseTypeHints(`${field}:${inherited(el, "wfl-type")}`));
			const value = kind === "select" || kind === "input" ? "" : valueFor(el, holder, label);
			return {
				el,
				kind,
				key,
				value,
				label: label || value,
				option,
				single
			};
		}
		function scanFilters() {
			const found = [];
			for (const holder of scope.all("[wfl-filter]")) {
				if (!attr(holder, "wfl-filter")) {
					hooks.warn("found an empty wfl-filter attribute; it needs a field name");
					continue;
				}
				const controls = expand(holder);
				if (controls[0] === holder && !isNative(holder) && (holder.hasAttribute("wfl-options") || holder.querySelector("[wfl-filter], [wfl-options]"))) continue;
				for (const el of controls) found.push({
					el,
					holder
				});
			}
			const elements = found.map(({ el }) => el);
			filters = found.map(({ el, holder }) => {
				var _known$get;
				const control = (_known$get = known.get(el)) !== null && _known$get !== void 0 ? _known$get : describe(el, holder, elements);
				known.set(el, control);
				return control;
			});
			for (const control of filters) once(control.el, () => bindFilter(control));
		}
		function scanRanges() {
			rangeControls = [];
			for (const holder of scope.all("[wfl-range-min], [wfl-range-max]")) {
				const el = nativeOf(holder);
				const field = camelCase(inherited(holder, "wfl-range"));
				if (!el || !field) {
					hooks.warn("wfl-range-min/max needs an input and a wfl-range=\"field\" on it or around it");
					continue;
				}
				const side = holder.hasAttribute("wfl-range-min") ? "min" : "max";
				ranges.add(field);
				Object.assign(types, parseTypeHints(`${field}:${inherited(holder, "wfl-type")}`));
				rangeControls.push({
					el,
					field,
					bound: side
				});
				once(el, () => onTyping(el, (text, state) => {
					const range = { ...state.ranges[field] };
					const value = atExtreme(el, side, text) ? "" : text.trim();
					if (value) range[side] = value;
					else Reflect.deleteProperty(range, side);
					state.ranges[field] = range;
				}));
			}
		}
		function scanSort() {
			sortSelects = [];
			for (const holder of scope.all("[wfl-sort-control]")) {
				const select = nativeOf(holder);
				if (!(select instanceof HTMLSelectElement)) continue;
				sortSelects.push(select);
				once(select, () => select.addEventListener("change", () => {
					const spec = sortSpecOf(select.selectedOptions[0]);
					commit((state) => state.sort = spec || hooks.defaultSort);
				}, { signal }));
			}
			sortOptions = [];
			for (const holder of scope.all("[wfl-sort-value]")) {
				if (holder.tagName === "OPTION") continue;
				const radio = nativeOf(holder);
				const el = radio && isCheckable(radio) ? radio : holder;
				const spec = attr(holder, "wfl-sort-value");
				sortOptions.push({
					el,
					spec
				});
				once(el, () => {
					if (isCheckable(el)) {
						el.addEventListener("change", () => commit((state) => state.sort = normalizeSort(spec) || hooks.defaultSort), { signal });
						return;
					}
					asButton(el, signal, () => commit((state) => {
						const asc = normalizeSort(spec);
						state.sort = spec && !spec.includes(":") && state.sort === asc ? asc.replace(/:asc$/, ":desc") : asc || hooks.defaultSort;
					}));
				});
			}
		}
		const sortSpecOf = (option) => option ? normalizeSort(option.hasAttribute("wfl-sort-value") ? attr(option, "wfl-sort-value") : option.value) : "";
		/** A slider at the end of its track means "no limit". */
		function atExtreme(el, side, value) {
			if (!isSlider(el)) return false;
			return side === "min" ? Number(value) <= Number(el.min || 0) : Number(value) >= Number(el.max || 100);
		}
		function scanForms() {
			const elements = [
				...filters.map((c) => c.el),
				...rangeControls.map((c) => c.el),
				...searches,
				...sortSelects
			];
			const forms = /* @__PURE__ */ new Set();
			for (const root of scope.all("[wfl-filters]")) {
				const around = root.closest("form");
				if (around) forms.add(around);
				for (const form of Array.from(root.querySelectorAll("form"))) forms.add(form);
			}
			for (const el of elements) {
				const form = el.closest("form");
				if (form) forms.add(form);
			}
			for (const form of forms) once(form, () => {
				form.addEventListener("submit", (event) => {
					event.preventDefault();
					event.stopImmediatePropagation();
					flush();
				}, {
					signal,
					capture: true
				});
				form.addEventListener("reset", (event) => {
					event.preventDefault();
					flush();
					hooks.clear();
				}, { signal });
			});
		}
		function scan() {
			scanFilters();
			scanRanges();
			searches = [];
			for (const holder of scope.all("[wfl-search]")) {
				const el = nativeOf(holder);
				if (!el) continue;
				searches.push(el);
				const names = optionalName(holder, "wfl-search").split(",").map(camelCase).filter(Boolean);
				for (const name of names.length ? names : ["*"]) searchFields.add(name);
				once(el, () => onTyping(el, (text, state) => state.search = text));
			}
			scanSort();
			clears = scope.all("[wfl-clear]");
			for (const el of clears) once(el, () => asButton(el, signal, () => {
				flush();
				hooks.clear(camelCase(optionalName(el, "wfl-clear")) || void 0);
			}));
			scanForms();
			if (isBusy) setBusy(true);
		}
		function setBusy(next) {
			isBusy = next;
			if (next) {
				const all = [
					...filters.map((c) => c.el),
					...rangeControls.map((c) => c.el),
					...searches,
					...sortSelects,
					...sortOptions.map((c) => c.el),
					...clears
				];
				for (const el of all) {
					if (busy.has(el) || el.matches("[disabled], [aria-disabled=\"true\"]")) continue;
					busy.set(el, true);
					setDisabled(el, true);
				}
			} else {
				for (const el of busy.keys()) setDisabled(el, false);
				busy.clear();
			}
			for (const root of scope.all("[wfl-filters]")) if (next) root.setAttribute("aria-busy", "true");
			else root.removeAttribute("aria-busy");
		}
		function addDefaults(state) {
			const add = (key, value) => {
				var _state$values$key3;
				const values = (_state$values$key3 = state.values[key]) !== null && _state$values$key3 !== void 0 ? _state$values$key3 : [];
				if (value) state.values[key] = toggle(values, value, true);
			};
			for (const { el, kind, key, value } of filters) if (kind === "select") {
				for (const option of Array.from(el.options)) if (option.defaultSelected) add(key, optionValue(option));
			} else if (kind === "input") {
				var _el$defaultValue;
				add(key, ((_el$defaultValue = el.defaultValue) !== null && _el$defaultValue !== void 0 ? _el$defaultValue : "").trim());
			} else if (isCheckable(el) && el.defaultChecked || el.closest("[wfl-default]") && flag(el, "wfl-default")) add(key, value);
			for (const { el, field, bound: side } of rangeControls) {
				var _el$defaultValue2;
				const value = ((_el$defaultValue2 = el.defaultValue) !== null && _el$defaultValue2 !== void 0 ? _el$defaultValue2 : "").trim();
				if (value && !isSlider(el)) state.ranges[field] = {
					...state.ranges[field],
					[side]: value
				};
			}
			for (const el of searches) {
				var _el$defaultValue3;
				state.search = state.search || ((_el$defaultValue3 = el.defaultValue) !== null && _el$defaultValue3 !== void 0 ? _el$defaultValue3 : "");
			}
		}
		function sync(state) {
			for (const control of filters) {
				const { el, kind, key } = control;
				if (kind === "select") {
					var _state$values$key4;
					const selected = (_state$values$key4 = state.values[key]) !== null && _state$values$key4 !== void 0 ? _state$values$key4 : [];
					const select = el;
					const options = Array.from(select.options);
					const isOn = (o) => {
						const value = optionValue(o);
						return value ? selected.some((v) => same(v, value)) : !selected.length;
					};
					if (select.multiple) for (const option of options) option.selected = isOn(option);
					else select.selectedIndex = options.findIndex(isOn);
					setActive(control.option, selected.length > 0);
					continue;
				}
				if (kind === "input") {
					var _state$values$key$, _state$values$key5;
					if (!pending.has(el)) assign(el, (_state$values$key$ = (_state$values$key5 = state.values[key]) === null || _state$values$key5 === void 0 ? void 0 : _state$values$key5[0]) !== null && _state$values$key$ !== void 0 ? _state$values$key$ : "");
					continue;
				}
				const active = has(state, control);
				if (isCheckable(el)) {
					el.checked = active;
					syncWebflowInput(el);
				} else el.setAttribute("aria-pressed", String(active));
				setActive(control.option, active);
			}
			for (const { el, field, bound: side } of rangeControls) {
				var _state$ranges$field$s, _state$ranges$field;
				if (pending.has(el)) continue;
				const value = (_state$ranges$field$s = (_state$ranges$field = state.ranges[field]) === null || _state$ranges$field === void 0 ? void 0 : _state$ranges$field[side]) !== null && _state$ranges$field$s !== void 0 ? _state$ranges$field$s : "";
				const input = el;
				const extreme = side === "min" ? input.min || "0" : input.max || "100";
				assign(el, value || (isSlider(el) ? extreme : ""));
			}
			for (const el of searches) if (!pending.has(el)) assign(el, state.search);
			for (const select of sortSelects) {
				const options = Array.from(select.options);
				const exact = options.findIndex((o) => sortSpecOf(o) === state.sort);
				select.selectedIndex = exact >= 0 ? exact : options.findIndex((o) => !sortSpecOf(o));
			}
			for (const { el, spec } of sortOptions) {
				var _el$closest2;
				const own = normalizeSort(spec);
				const current = parseSort(state.sort)[0];
				const directionless = !!spec && !spec.includes(":");
				const active = directionless ? (current === null || current === void 0 ? void 0 : current.field) === camelCase(spec) : (own || hooks.defaultSort) === state.sort;
				if (isCheckable(el)) {
					el.checked = active;
					syncWebflowInput(el);
				} else el.setAttribute("aria-pressed", String(active));
				setActive((_el$closest2 = el.closest("label")) !== null && _el$closest2 !== void 0 ? _el$closest2 : el, active);
				if (directionless && active && current) el.setAttribute("wfl-sort-dir", current.dir);
				else el.removeAttribute("wfl-sort-dir");
			}
		}
		return {
			get filters() {
				return filters;
			},
			defs,
			ranges,
			searchFields,
			types,
			scan,
			addDefaults,
			sync,
			setBusy,
			flush,
			setExtents(extent, typeOf) {
				for (const { el, field } of rangeControls) {
					if (!flag(el, "wfl-range-auto") || !(el instanceof HTMLInputElement)) continue;
					const bounds = extent(field);
					if (!bounds) continue;
					const [min, max] = typeOf(field) === "date" ? bounds.map((t) => new Date(t).toISOString().slice(0, 10)) : [Math.floor(bounds[0]), Math.ceil(bounds[1])];
					el.min = String(min);
					el.max = String(max);
				}
			},
			labelOf(key, value) {
				for (const control of filters) {
					if (control.key !== key) continue;
					if (control.kind === "select") {
						const option = Array.from(control.el.options).find((o) => same(optionValue(o), value));
						if (option) return option.text.trim();
					} else if (control.kind !== "input" && same(control.value, value)) return control.label;
				}
				return value;
			},
			sortLabel(spec) {
				for (const select of sortSelects) {
					const option = Array.from(select.options).find((o) => sortSpecOf(o) === spec);
					if (option) return option.text.trim();
				}
				for (const control of sortOptions) if (normalizeSort(control.spec) === spec) {
					var _control$el$closest;
					return attr(control.el, "wfl-label") || textOf((_control$el$closest = control.el.closest("label")) !== null && _control$el$closest !== void 0 ? _control$el$closest : control.el);
				}
				return "";
			}
		};
	}
	// src/ui/facets.ts
	function syncFacets(controls, count, total, isSelected) {
		for (const { el, kind, key, value, option } of controls) {
			const hide = flag(el, "wfl-hide-empty");
			const disable = flag(el, "wfl-disable-empty");
			if (kind === "select") {
				if (!hide && !disable) continue;
				for (const choice of Array.from(el.options)) {
					const raw = choice.hasAttribute("wfl-value") ? attr(choice, "wfl-value") : choice.value;
					if (!raw || raw === "*") continue;
					const empty = !count(key, raw) && !choice.selected;
					choice.disabled = empty;
					choice.hidden = hide && empty;
				}
				continue;
			}
			if (kind === "input") continue;
			const target = option.querySelector("[wfl-facet-count]");
			if (!target && !hide && !disable) continue;
			const n = value ? count(key, value) : total(key);
			if (target) target.textContent = String(n);
			if (!value) continue;
			const empty = n === 0 && !isSelected(key, value);
			if (hide) setVisible(option, !empty);
			if (disable) {
				setDisabled(el, empty);
				option.classList.toggle("is-wfl-disabled", empty);
			}
		}
	}
	/** Makes `wfl-options="size"` imply `wfl-filter="size"`. Call before the first control scan. */
	function prepareOptionLists(scope) {
		for (const host of scope.all("[wfl-options]")) if (!host.closest("[wfl-filter]") && !host.querySelector("[wfl-filter]")) host.setAttribute("wfl-filter", attr(host, "wfl-options"));
	}
	/**
	* `wfl-options="size"`: creates one option per distinct value. On a `<select>` it appends
	* `<option>`s; elsewhere it repeats `[wfl-option-template]` (or the first child).
	* Call after the first control scan: the template's controls define the filter.
	*/
	function createOptionLists(scope, warn) {
		const lists = [];
		for (const host of scope.all("[wfl-options]")) {
			const field = camelCase(attr(host, "wfl-options"));
			const list = {
				host,
				field,
				template: null,
				anchor: null,
				done: "",
				nodes: []
			};
			if (!(host instanceof HTMLSelectElement)) {
				var _host$querySelector, _list$template;
				list.template = (_host$querySelector = host.querySelector("[wfl-option-template]")) !== null && _host$querySelector !== void 0 ? _host$querySelector : host.firstElementChild;
				if (!((_list$template = list.template) === null || _list$template === void 0 ? void 0 : _list$template.parentElement)) {
					warn(`wfl-options="${field}" needs a child to use as the option template`);
					continue;
				}
				list.anchor = document.createComment("wfl-options");
				list.template.parentElement.insertBefore(list.anchor, list.template);
				list.template.remove();
			}
			lists.push(list);
		}
		return { sync(distinct) {
			let changed = false;
			for (const list of lists) {
				const values = distinct(list.field);
				const signature = JSON.stringify(values);
				if (signature === list.done) continue;
				list.done = signature;
				changed = true;
				for (const node of list.nodes) node.remove();
				list.nodes = values.map((value, i) => {
					var _ref, _node$querySelector, _list$anchor$parentNo;
					if (!list.template || !list.anchor) {
						const option = document.createElement("option");
						option.value = value;
						option.textContent = value;
						list.host.append(option);
						return option;
					}
					const node = list.template.cloneNode(true);
					node.hidden = false;
					makeIdsUnique(node, `-${list.field}-${i + 1}`);
					const label = (_ref = (_node$querySelector = node.querySelector("[wfl-option-label]")) !== null && _node$querySelector !== void 0 ? _node$querySelector : node.querySelector(".w-form-label")) !== null && _ref !== void 0 ? _ref : leafOf(node);
					label.textContent = value;
					const holder = node.matches("[wfl-filter]") ? node : node.querySelector("[wfl-filter]");
					(holder !== null && holder !== void 0 ? holder : node).setAttribute("wfl-value", value);
					(_list$anchor$parentNo = list.anchor.parentNode) === null || _list$anchor$parentNo === void 0 || _list$anchor$parentNo.insertBefore(node, list.anchor);
					return node;
				});
			}
			return changed;
		} };
	}
	/** Repeated ids would make every `<label for>` point at the first option. */
	function makeIdsUnique(root, suffix) {
		const nodes = [root, ...Array.from(root.querySelectorAll("*"))];
		for (const node of nodes) {
			if (node.id) node.id += suffix;
			if (node.hasAttribute("for")) node.setAttribute("for", attr(node, "for") + suffix);
		}
	}
	// src/ui/pagination.ts
	/** Pages to show around the current one. `null` marks a gap. Gaps of one page are filled in. */
	function pageWindow(page, pages, siblings = 1) {
		const shown = /* @__PURE__ */ new Set([1, pages]);
		for (let n = page - siblings; n <= page + siblings; n++) if (n >= 1 && n <= pages) shown.add(n);
		const out = [];
		let previous = 0;
		for (const n of [...shown].sort((a, b) => a - b)) {
			if (n - previous === 2) out.push(n - 1);
			else if (n - previous > 2) out.push(null);
			out.push(n);
			previous = n;
		}
		return out;
	}
	function createPagination(options) {
		const { scope, signal, mode } = options;
		const batches = mode === "more" || mode === "infinite";
		const moreButtons = scope.all("[wfl-more]");
		const wrappers = scope.all("[wfl-pagination]");
		const steps = [...scope.all("[wfl-page-prev]").map((el) => ({
			el,
			delta: -1
		})), ...scope.all("[wfl-page-next]").map((el) => ({
			el,
			delta: 1
		}))];
		for (const el of moreButtons) asButton(el, signal, () => options.more(true));
		for (const { el, delta } of steps) asButton(el, signal, () => options.goTo(options.getPage() + delta));
		const lists = scope.all("[wfl-page-numbers]").map((host) => {
			var _ref, _host$querySelector;
			const dots = host.querySelector("[wfl-page-dots]");
			const template = (_ref = (_host$querySelector = host.querySelector("[wfl-page-number]")) !== null && _host$querySelector !== void 0 ? _host$querySelector : Array.from(host.children).find((el) => el !== dots)) !== null && _ref !== void 0 ? _ref : document.createElement("button");
			for (const el of findAll(template, ".w--current")) {
				el.classList.remove("w--current");
				el.removeAttribute("aria-current");
			}
			host.replaceChildren();
			return {
				host,
				dots,
				template,
				done: ""
			};
		});
		function syncNumbers(page, pages) {
			for (const list of lists) {
				var _positiveInt;
				const siblings = attr(list.host, "wfl-page-siblings");
				const entries = pageWindow(page, pages, siblings === "0" ? 0 : (_positiveInt = positiveInt(siblings)) !== null && _positiveInt !== void 0 ? _positiveInt : 1);
				const signature = `${page}/${entries.join()}`;
				if (signature === list.done) continue;
				list.done = signature;
				const hadFocus = list.host.contains(document.activeElement);
				let currentEl = null;
				const nodes = entries.map((n) => {
					var _node$querySelector;
					if (n === null) {
						if (list.dots) return list.dots.cloneNode(true);
						const gap = document.createElement("span");
						gap.textContent = "…";
						return gap;
					}
					const node = list.template.cloneNode(true);
					if (node instanceof HTMLButtonElement) node.type = "button";
					((_node$querySelector = node.querySelector("[wfl-page-label]")) !== null && _node$querySelector !== void 0 ? _node$querySelector : leafOf(node)).textContent = String(n);
					asButton(node, null, () => options.goTo(n));
					if (n === page) {
						node.setAttribute("aria-current", "page");
						toggleClasses(node, inherited(list.host, "wfl-active-class") || "is-wfl-active", true);
						currentEl = node;
					}
					return node;
				});
				list.host.replaceChildren(...nodes);
				if (hadFocus) currentEl === null || currentEl === void 0 || currentEl.focus({ preventScroll: true });
			}
		}
		let observer = null;
		if (mode === "infinite" && typeof IntersectionObserver !== "undefined") {
			observer = new IntersectionObserver((entries) => {
				if (entries.some((entry) => entry.isIntersecting)) options.more(false);
			}, { rootMargin: `0px 0px ${options.margin}px 0px` });
			signal.addEventListener("abort", () => observer === null || observer === void 0 ? void 0 : observer.disconnect());
		}
		return { sync(page, pages) {
			const hasMore = page < pages;
			for (const el of moreButtons) setVisible(el, batches && hasMore);
			for (const el of wrappers) setVisible(el, mode === "pages" && pages > 1);
			for (const { el, delta } of steps) {
				const disabled = mode !== "pages" || page + delta < 1 || page + delta > pages;
				setDisabled(el, disabled);
				toggleClasses(el, inherited(el, "wfl-disabled-class") || "is-wfl-disabled", disabled);
			}
			if (mode === "pages") syncNumbers(page, pages);
			if (observer) {
				var _scope$all$;
				observer.disconnect();
				const target = (_scope$all$ = scope.all("[wfl-sentinel]")[0]) !== null && _scope$all$ !== void 0 ? _scope$all$ : options.lastCard();
				if (hasMore && target) observer.observe(target);
			}
		} };
	}
	// src/utils/condition.ts
	/** Falsy for designers: missing, empty, `false`, `0`, an empty list, or the text "false". */
	function isTruthy(value) {
		return Array.isArray(value) ? value.length > 0 : !!value && normalizeText(value) !== "false";
	}
	/**
	* Compiles `featured`, `!sold`, `category=shoes|bags`, `id!=current`. Comma-separated parts must
	* all hold; `|` separates alternatives. For lists, one matching value is enough.
	*/
	function parseCondition(spec) {
		const tests = spec.split(",").map((part) => part.trim()).filter(Boolean).map((part) => {
			var _match$, _match$2;
			const match = /^(.*?)(!?=)(.*)$/.exec(part);
			if (!match) {
				const negated = part.startsWith("!");
				const field = camelCase(negated ? part.slice(1) : part);
				return (item) => isTruthy(item[field]) !== negated;
			}
			const field = camelCase((_match$ = match[1]) !== null && _match$ !== void 0 ? _match$ : "");
			const wanted = new Set(((_match$2 = match[3]) !== null && _match$2 !== void 0 ? _match$2 : "").split("|").map(normalizeText));
			return (item) => {
				const values = toValues(item[field], "text").map(normalizeText);
				return (values.length ? values.some((v) => wanted.has(v)) : wanted.has("")) === (match[2] === "=");
			};
		});
		return (item) => tests.every((test) => test(item));
	}
	// src/utils/format.ts
	/** Turns field values into display text (`wfl-format`). */
	var DATE_STYLES = [
		"short",
		"medium",
		"long",
		"full"
	];
	function formatPattern(date, pattern, locale) {
		const part = (options) => new Intl.DateTimeFormat(locale, {
			...options,
			timeZone: "UTC"
		}).format(date);
		const pad = (n) => String(n).padStart(2, "0");
		const tokens = {
			YYYY: () => String(date.getUTCFullYear()),
			YY: () => pad(date.getUTCFullYear() % 100),
			MMMM: () => part({ month: "long" }),
			MMM: () => part({ month: "short" }),
			MM: () => pad(date.getUTCMonth() + 1),
			M: () => String(date.getUTCMonth() + 1),
			DD: () => pad(date.getUTCDate()),
			D: () => String(date.getUTCDate()),
			HH: () => pad(date.getUTCHours()),
			mm: () => pad(date.getUTCMinutes())
		};
		return pattern.replace(/YYYY|YY|MMMM|MMM|MM|M|DD|D|HH|mm/g, (t) => {
			var _tokens$t, _tokens$t2;
			return (_tokens$t = (_tokens$t2 = tokens[t]) === null || _tokens$t2 === void 0 ? void 0 : _tokens$t2.call(tokens)) !== null && _tokens$t !== void 0 ? _tokens$t : t;
		});
	}
	/**
	* `number`, `number:2` (fixed decimals), `currency:EUR`, `date:medium` (short, medium, long,
	* full), `date:D MMMM YYYY`, `join: / ` (lists). Dates are formatted in UTC, so a date without a
	* time never shifts by a day. Values that do not fit the format are shown as they are.
	*/
	function formatValue(value, format = "", locale) {
		if (value === null || value === void 0 || value === "") return "";
		const split = format.indexOf(":");
		const kind = (split < 0 ? format : format.slice(0, split)).trim();
		const option = split < 0 ? "" : format.slice(split + 1);
		if (Array.isArray(value)) return value.join(kind === "join" ? option : ", ");
		try {
			if (kind === "number" || kind === "currency") {
				const n = Number(value);
				if (!Number.isFinite(n)) return String(value);
				if (kind === "currency") {
					const currency = option.trim().toUpperCase();
					const digits = Number.isInteger(n) ? { minimumFractionDigits: 0 } : {};
					return new Intl.NumberFormat(locale, {
						style: "currency",
						currency,
						...digits
					}).format(n);
				}
				const digits = option.trim() ? Number(option) : void 0;
				return new Intl.NumberFormat(locale, digits === void 0 ? {} : {
					minimumFractionDigits: digits,
					maximumFractionDigits: digits
				}).format(n);
			}
			if (kind === "date") {
				const date = new Date(typeof value === "number" ? value : Date.parse(String(value)));
				if (Number.isNaN(date.getTime())) return String(value);
				const style = option.trim() || "medium";
				return DATE_STYLES.includes(style) ? new Intl.DateTimeFormat(locale, {
					dateStyle: style,
					timeZone: "UTC"
				}).format(date) : formatPattern(date, option.trim(), locale);
			}
		} catch {}
		return String(value);
	}
	// src/ui/bind.ts
	/** Writes item fields into a card (`wfl-field*`, `wfl-show-if`, `wfl-each`). */
	var BOUND = [
		"wfl-field",
		"wfl-field-src",
		"wfl-field-href",
		"wfl-field-attr",
		"wfl-field-bg",
		"wfl-field-class",
		"wfl-field-style",
		"wfl-field-html",
		"wfl-show-if"
	].map((name) => `[${name}]`).join(",");
	var URL_ATTRS = [
		"href",
		"src",
		"action",
		"formaction",
		"poster",
		"data",
		"xlink:href"
	];
	/** Webflow hides elements with these classes; a cloned card may carry them for another item. */
	var EMPTY_CLASS = "w-dyn-bind-empty";
	var HIDDEN_CLASS = "w-condition-invisible";
	var addedClasses = /* @__PURE__ */ new WeakMap();
	/** Returns `''` for URLs that could run code. */
	function safeUrl(url) {
		const compact = url.replace(/[\u0000- ]/g, "");
		return /^(javascript|vbscript|data:text\/html)/i.test(compact) ? "" : url.trim();
	}
	/**
	* Resolves `field`, or a template such as `/products/{slug}` or `{city}, {country}`.
	* A template whose placeholders are all empty gives an empty string.
	*/
	function resolve(spec, item, ctx, format = null) {
		const read = (name) => {
			const field = camelCase(name);
			const value = item[field];
			if (ctx.types[field] === "date" && typeof value === "number" && !format) return format === null ? new Date(value).toISOString().slice(0, 10) : formatValue(value, "date", ctx.locale);
			return formatValue(value, format !== null && format !== void 0 ? format : "", ctx.locale);
		};
		if (!spec.includes("{")) return read(spec);
		let filled = false;
		const text = spec.replace(/\{([^{}]+)\}/g, (_, name) => {
			const value = read(name);
			filled = filled || value !== "";
			return value;
		});
		return filled ? text : "";
	}
	/** Splits `name:field, other:field` pairs. Only the first colon separates. */
	function pairs(spec) {
		return spec.split(",").flatMap((part) => {
			const at = part.indexOf(":");
			return at > 0 ? [[part.slice(0, at).trim(), part.slice(at + 1).trim()]] : [];
		});
	}
	function fillElement(el, item, ctx) {
		const has = (name) => el.hasAttribute(name);
		const get = (name, format = null) => resolve(attr(el, name), item, ctx, format);
		if (has("wfl-field")) {
			const text = get("wfl-field", attr(el, "wfl-format"));
			el.textContent = text;
			el.classList.toggle(EMPTY_CLASS, !text);
		}
		if (has("wfl-field-html")) el.innerHTML = get("wfl-field-html");
		if (has("wfl-field-src")) {
			const src = safeUrl(get("wfl-field-src"));
			if (el.tagName === "IMG") {
				var _el$closest$querySele, _el$closest;
				el.setAttribute("loading", "lazy");
				el.setAttribute("decoding", "async");
				for (const source of Array.from((_el$closest$querySele = (_el$closest = el.closest("picture")) === null || _el$closest === void 0 ? void 0 : _el$closest.querySelectorAll("source")) !== null && _el$closest$querySele !== void 0 ? _el$closest$querySele : [])) source.remove();
			}
			el.removeAttribute("srcset");
			el.removeAttribute("sizes");
			if (src) el.setAttribute("src", src);
			else el.removeAttribute("src");
			el.classList.toggle(EMPTY_CLASS, !src);
		}
		if (has("wfl-field-href")) {
			const href = safeUrl(get("wfl-field-href"));
			if (href) el.setAttribute("href", href);
			else el.removeAttribute("href");
		}
		if (has("wfl-field-bg")) {
			const url = safeUrl(get("wfl-field-bg"));
			el.style.backgroundImage = url ? `url("${url.replace(/["\\\n]/g, encodeURIComponent)}")` : "";
		}
		if (has("wfl-field-attr")) for (const [name, spec] of pairs(attr(el, "wfl-field-attr"))) {
			if (/^(on|srcdoc$|style$)/i.test(name)) continue;
			const value = resolve(spec, item, ctx);
			const safe = URL_ATTRS.includes(name.toLowerCase()) ? safeUrl(value) : value;
			if (safe) el.setAttribute(name, safe);
			else el.removeAttribute(name);
		}
		if (has("wfl-field-style")) for (const [name, spec] of pairs(attr(el, "wfl-field-style"))) el.style.setProperty(name, resolve(spec, item, ctx));
		if (has("wfl-field-class")) {
			var _addedClasses$get;
			el.classList.remove(...(_addedClasses$get = addedClasses.get(el)) !== null && _addedClasses$get !== void 0 ? _addedClasses$get : []);
			const classes = get("wfl-field-class").split(/[\s,]+/).filter((name) => name && !el.classList.contains(name));
			el.classList.add(...classes);
			addedClasses.set(el, classes);
		}
		if (has("wfl-show-if")) {
			const visible = parseCondition(attr(el, "wfl-show-if"))(item);
			el.classList.remove(HIDDEN_CLASS);
			if (visible) el.style.removeProperty("display");
			else el.style.setProperty("display", "none", "important");
		}
	}
	/** Element whose children are the entries: Webflow's nested items wrapper, or the host itself. */
	function entriesOf(host) {
		var _host$querySelector;
		return host.matches(".w-dyn-items") ? host : (_host$querySelector = host.querySelector(".w-dyn-items")) !== null && _host$querySelector !== void 0 ? _host$querySelector : host;
	}
	/** Keeps the first non-empty version of every `wfl-each` host found in the cards. */
	function collectRepeaters(cards) {
		const repeaters = /* @__PURE__ */ new Map();
		for (const card of cards) for (const host of findAll(card, "[wfl-each]")) {
			const field = camelCase(attr(host, "wfl-each"));
			const first = entriesOf(host).firstElementChild;
			if (!repeaters.has(field) && first && !first.matches(".w-dyn-empty")) repeaters.set(field, host.cloneNode(true));
		}
		return repeaters;
	}
	function fillRepeater(host, item, ctx) {
		const field = camelCase(attr(host, "wfl-each"));
		const design = ctx.repeaters.get(field);
		const value = item[field];
		const values = Array.isArray(value) ? value : value ? [value] : [];
		host.style.removeProperty("display");
		if (!values.length) host.style.setProperty("display", "none", "important");
		if (!design) return;
		const copy = design.cloneNode(true);
		const entries = entriesOf(copy);
		const entry = entries.firstElementChild;
		entries.replaceChildren();
		if (entry) for (const each of values) {
			const node = entry.cloneNode(true);
			if (findAll(node, BOUND).length) for (const el of findAll(node, BOUND)) fillElement(el, {
				...item,
				value: each
			}, ctx);
			else leafOf(node).textContent = formatValue(each, attr(host, "wfl-format"), ctx.locale);
			entries.append(node);
		}
		host.replaceChildren(...Array.from(copy.childNodes));
	}
	function fillCard(card, item, ctx) {
		const hosts = findAll(card, "[wfl-each]");
		for (const host of hosts) host.replaceChildren();
		for (const el of findAll(card, BOUND)) fillElement(el, item, ctx);
		for (const host of hosts) fillRepeater(host, item, ctx);
	}
	// src/ui/render.ts
	/** External `<template wfl-template="name">` elements, in document order. */
	function externalTemplates(list, name) {
		return findAll(document, "[wfl-template]").filter((el) => attr(el, "wfl-template") === name && !list.contains(el));
	}
	function findTemplate(list, external) {
		var _list$querySelector, _list$querySelector2;
		const explicit = (_list$querySelector = list.querySelector("[wfl-template]")) !== null && _list$querySelector !== void 0 ? _list$querySelector : external;
		if (explicit) {
			const item = explicit.closest(".w-dyn-item");
			return item && item !== list && list.contains(item) ? item : explicit;
		}
		return (_list$querySelector2 = list.querySelector(".w-dyn-item")) !== null && _list$querySelector2 !== void 0 ? _list$querySelector2 : list.querySelector("[data-id]");
	}
	function createRenderer(options) {
		var _templates$find;
		const { list, name, key, locale } = options;
		const hasFeed = options.feeds > 0;
		const keyAttr = `data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
		const keyed = (card) => {
			for (const selector of [`[${keyAttr}]`, "[data-id]"]) {
				if (card.matches(selector)) return card;
				const inside = card.querySelector(selector);
				if (inside) return inside;
			}
			return null;
		};
		const idOf = (card) => {
			const el = keyed(card);
			return el ? attr(el, keyAttr) || attr(el, "data-id") : "";
		};
		/** One part of the list: a Collection List, or the whole list element. */
		function scan(root, external, explicit) {
			var _ref, _ref2;
			const source = hasFeed ? findTemplate(root, external) : root.querySelector(".w-dyn-item, [data-id]");
			const container = (_ref = (_ref2 = explicit !== null && explicit !== void 0 ? explicit : source && root.contains(source) && source !== root ? source.parentElement : null) !== null && _ref2 !== void 0 ? _ref2 : findAll(root, ".w-dyn-items")[0]) !== null && _ref !== void 0 ? _ref : root;
			const templateOnly = !!source && hasFeed && (source instanceof HTMLTemplateElement || !container.contains(source) || source.hasAttribute("wfl-template") && !source.matches(".w-dyn-item") && !idOf(source));
			const children = Array.from(container.children);
			const candidates = children.filter((el) => !(templateOnly && el === source) && !el.hasAttribute("wfl-static") && !el.matches("template, script, style"));
			const marked = candidates.filter((el) => el.matches(".w-dyn-item") || el === source || !!idOf(el));
			const cards = marked.length || hasFeed ? marked : candidates;
			if (templateOnly && source && source.parentElement === container) source.remove();
			return {
				root,
				source,
				container,
				templateOnly,
				children,
				cards
			};
		}
		const explicitContainer = findAll(list, "[wfl-items]")[0];
		const lists = explicitContainer ? [] : collectionLists(list);
		const externals = externalTemplates(list, name);
		const parts = lists.length > 1 ? lists.map((el) => {
			var _el$closest;
			return scan((_el$closest = el.closest(".w-dyn-list")) !== null && _el$closest !== void 0 ? _el$closest : el, void 0);
		}) : [scan(list, options.feeds > 1 ? void 0 : externals[0], explicitContainer)];
		const main = parts[0];
		const { container } = main;
		const sources = hasFeed ? options.feeds : parts.length;
		const sourceOfPart = (part) => Math.min(part, sources - 1);
		const statics = main.children.filter((el) => el !== main.source && !main.cards.includes(el) && !el.matches("template, script, style")).map((el) => ({
			el,
			index: main.children.indexOf(el)
		}));
		const cards = /* @__PURE__ */ new Map();
		const cardElements = /* @__PURE__ */ new WeakSet();
		const serverCards = [];
		const pageItems = parts.map(() => []);
		let unkeyed = 0;
		parts.forEach((part, p) => {
			for (const card of part.cards) {
				var _pageItems$p, _keyed;
				let id = idOf(card);
				if (!id) {
					unkeyed++;
					id = `wfl-card-${serverCards.length + 1}`;
				}
				serverCards.push({
					card,
					source: sourceOfPart(p),
					id
				});
				cardElements.add(card);
				if (!cards.has(id)) cards.set(id, card);
				(_pageItems$p = pageItems[p]) === null || _pageItems$p === void 0 || _pageItems$p.push({
					...readText(card),
					...readRawItem((_keyed = keyed(card)) !== null && _keyed !== void 0 ? _keyed : card, card),
					[key]: id
				});
			}
		});
		let keyedByData = parts.length < 2;
		const templates = [];
		const spare = [...externals];
		for (let i = 0; i < Math.max(sources, 1); i++) {
			var _spare$shift;
			const part = parts[i];
			const own = part && part.source ? part.source : (_spare$shift = spare.shift()) !== null && _spare$shift !== void 0 ? _spare$shift : null;
			templates.push(own ? prepareTemplate(own) : null);
		}
		const fallback = (_templates$find = templates.find(Boolean)) !== null && _templates$find !== void 0 ? _templates$find : null;
		const templateOnly = new Set(parts.filter((p) => p.templateOnly).map((p) => p.source));
		const allCards = serverCards.map((s) => s.card);
		const repeaters = collectRepeaters([...templates.filter((t) => !!t), ...allCards]);
		const snapshots = /* @__PURE__ */ new Map();
		let sourceOf = /* @__PURE__ */ new Map();
		let ctx = {
			types: {},
			locale,
			repeaters
		};
		function fill(card, item) {
			var _keyed2;
			const el = (_keyed2 = keyed(card)) !== null && _keyed2 !== void 0 ? _keyed2 : card;
			const raw = readRawItem(el);
			for (const field of Object.keys(raw)) {
				const value = item[field];
				if (field === key || value === void 0) continue;
				const attribute = `data-${field.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
				if (el.hasAttribute(attribute)) el.setAttribute(attribute, String(value));
			}
			setKey(card, item.id);
			fillCard(card, item, ctx);
		}
		function setKey(card, id) {
			var _keyed3;
			const el = (_keyed3 = keyed(card)) !== null && _keyed3 !== void 0 ? _keyed3 : card;
			el.setAttribute(el.hasAttribute("data-id") && !el.hasAttribute(keyAttr) ? "data-id" : keyAttr, id);
		}
		function cardFor(item) {
			var _templates, _sourceOf$get;
			const existing = cards.get(item.id);
			if (existing) return existing;
			const template = (_templates = templates[(_sourceOf$get = sourceOf.get(item.id)) !== null && _sourceOf$get !== void 0 ? _sourceOf$get : 0]) !== null && _templates !== void 0 ? _templates : fallback;
			if (!template) throw new Error(`list "${name}" has no card to clone: the Collection List is empty and there is no wfl-template element`);
			const card = document.importNode(template, true);
			fill(card, item);
			cards.set(item.id, card);
			cardElements.add(card);
			return card;
		}
		const current = () => Array.from(container.children).filter((el) => cardElements.has(el));
		return {
			container,
			roots: parts.map((p) => p.root),
			initialCount: main.cards.length,
			unkeyed,
			templateFields: [...new Set(templates.flatMap((template) => template ? findAll(template, "[wfl-field]").filter((el) => !el.closest("[wfl-each]")).map((el) => attr(el, "wfl-field")).filter((spec) => !spec.includes("{")).map(camelCase) : []))],
			isInCard(el) {
				for (let node = el; node && node !== list; node = node.parentElement) if (cardElements.has(node) || templateOnly.has(node)) return true;
				return false;
			},
			readPageItems: () => pageItems,
			setItems(items, types, combined) {
				ctx = {
					...ctx,
					types
				};
				if (combined) sourceOf = combined.sourceOf;
				if (!keyedByData && combined) {
					keyedByData = true;
					for (const [id, card] of [...cards]) if (allCards.includes(card)) cards.delete(id);
					for (const entry of serverCards) {
						const id = combined.idFor(entry.source, entry.id);
						if (cards.has(id)) continue;
						if (id !== entry.id) setKey(entry.card, id);
						entry.id = id;
						cards.set(id, entry.card);
					}
				}
				const ids = /* @__PURE__ */ new Set();
				for (const item of items) {
					ids.add(item.id);
					const snapshot = JSON.stringify(item);
					const previous = snapshots.get(item.id);
					const card = cards.get(item.id);
					if (card && previous !== void 0 && previous !== snapshot) fill(card, item);
					snapshots.set(item.id, snapshot);
				}
				for (const id of [...snapshots.keys()]) if (!ids.has(id)) snapshots.delete(id);
				for (const id of [...cards.keys()]) if (!ids.has(id)) cards.delete(id);
			},
			render(visible) {
				const before = /* @__PURE__ */ new Set([...current(), ...allCards.filter((el) => el.isConnected && el.parentElement !== container)]);
				const wanted = visible.map(cardFor);
				const after = new Set(wanted);
				const desired = [...wanted];
				if (wanted.length) for (const { el, index } of statics) desired.splice(Math.min(index, desired.length), 0, el);
				const keep = new Set(desired);
				const removed = [...before].filter((el) => !after.has(el));
				for (const el of removed) el.remove();
				for (const { el } of statics) if (!keep.has(el)) el.remove();
				let cursor = container.firstElementChild;
				for (const el of desired) if (el === cursor) cursor = cursor.nextElementSibling;
				else container.insertBefore(el, cursor);
				return {
					added: wanted.filter((el) => !before.has(el)),
					removed
				};
			},
			firstCard: () => {
				var _current$;
				return (_current$ = current()[0]) !== null && _current$ !== void 0 ? _current$ : null;
			},
			lastCard: () => {
				var _current$pop;
				return (_current$pop = current().pop()) !== null && _current$pop !== void 0 ? _current$pop : null;
			}
		};
	}
	/** Top-level Collection Lists inside `list` (not the nested lists inside cards). */
	function collectionLists(list) {
		if (list.matches(".w-dyn-items")) return [list];
		return findAll(list, ".w-dyn-items").filter((el) => {
			var _el$parentElement;
			const item = (_el$parentElement = el.parentElement) === null || _el$parentElement === void 0 ? void 0 : _el$parentElement.closest(".w-dyn-item");
			return !item || !list.contains(item);
		});
	}
	/** Field values shown in a card, as a fallback for lists without a feed and `data-*` values. */
	function readText(card) {
		const raw = {};
		for (const el of findAll(card, "[wfl-field]")) {
			var _el$textContent;
			const spec = attr(el, "wfl-field");
			const field = camelCase(spec);
			const text = ((_el$textContent = el.textContent) !== null && _el$textContent !== void 0 ? _el$textContent : "").replace(/\s+/g, " ").trim();
			if (field && !spec.includes("{") && raw[field] === void 0) raw[field] = text;
		}
		for (const host of findAll(card, "[wfl-each]")) {
			const entries = Array.from(host.querySelectorAll(".w-dyn-item"));
			raw[camelCase(attr(host, "wfl-each"))] = (entries.length ? entries : Array.from(host.children)).map((el) => {
				var _el$textContent2;
				return ((_el$textContent2 = el.textContent) !== null && _el$textContent2 !== void 0 ? _el$textContent2 : "").trim();
			}).filter(Boolean);
		}
		return raw;
	}
	function prepareTemplate(source) {
		const root = source instanceof HTMLTemplateElement ? source.content.firstElementChild : source;
		if (!root) return null;
		const template = root.cloneNode(true);
		template.hidden = false;
		template.removeAttribute("wfl-template");
		if (template.style.display === "none") template.style.removeProperty("display");
		for (const el of findAll(template, ".w--current")) {
			el.classList.remove("w--current");
			el.removeAttribute("aria-current");
		}
		return template;
	}
	// src/ui/states.ts
	/** `wfl-empty` is the same as `wfl-visible="empty"`, and so on. */
	var SHORTHANDS = [
		"loading",
		"empty",
		"error"
	];
	function syncVisibility(scope, statuses) {
		for (const status of SHORTHANDS) for (const el of scope.all(`[wfl-${status}]`)) setVisible(el, statuses.has(status));
		for (const el of scope.all("[wfl-visible]")) setVisible(el, attr(el, "wfl-visible").split(/[\s,|]+/).some((status) => statuses.has(status)));
	}
	function syncCounts(scope, counts, locale) {
		for (const el of scope.all("[wfl-count]")) {
			const name = optionalName(el, "wfl-count") || "results";
			if (!(name in counts)) continue;
			if (name === "results" && !el.closest("[aria-live]")) el.setAttribute("aria-live", "polite");
			const text = formatValue(counts[name], attr(el, "wfl-format"), locale);
			if (el.textContent !== text) el.textContent = text;
		}
	}
	function createTags(scope, warn) {
		const hosts = scope.all("[wfl-active-tags]").flatMap((host) => {
			const template = host.querySelector("[wfl-tag-template]");
			if (!(template === null || template === void 0 ? void 0 : template.parentElement)) {
				warn("wfl-active-tags needs a child with wfl-tag-template");
				return [];
			}
			const parent = template.parentElement;
			const anchor = document.createComment("wfl-tags");
			parent.insertBefore(anchor, template);
			template.remove();
			template.hidden = false;
			if (template.style.display === "none") template.style.removeProperty("display");
			return [{
				host,
				parent,
				anchor,
				template,
				nodes: []
			}];
		});
		return { sync(tags) {
			for (const entry of hosts) {
				var _buttons$Math$min;
				const focused = entry.nodes.findIndex((node) => node.contains(document.activeElement));
				for (const node of entry.nodes) node.remove();
				const buttons = [];
				entry.nodes = tags.map((tag) => {
					var _node$querySelector;
					const node = entry.template.cloneNode(true);
					const label = node.querySelector("[wfl-tag-label]");
					const field = node.querySelector("[wfl-tag-field]");
					(label !== null && label !== void 0 ? label : node).textContent = tag.label;
					if (label && field) field.textContent = tag.field;
					const button = (_node$querySelector = node.querySelector("[wfl-tag-remove]")) !== null && _node$querySelector !== void 0 ? _node$querySelector : node;
					if (!button.hasAttribute("aria-label")) button.setAttribute("aria-label", `${tag.label} ×`);
					asButton(button, null, () => tag.remove());
					buttons.push(button);
					entry.parent.insertBefore(node, entry.anchor);
					return node;
				});
				setVisible(entry.host, tags.length > 0);
				if (focused >= 0) (_buttons$Math$min = buttons[Math.min(focused, buttons.length - 1)]) === null || _buttons$Math$min === void 0 || _buttons$Math$min.focus();
			}
		} };
	}
	/** `wfl-selected="category"` / `"sort"`: shows the current choice, e.g. in a dropdown toggle. */
	function createSelectedLabels(scope) {
		const original = /* @__PURE__ */ new WeakMap();
		return { sync(read) {
			for (const el of scope.all("[wfl-selected]")) {
				var _ref, _original$get;
				const fallback = (_ref = (_original$get = original.get(el)) !== null && _original$get !== void 0 ? _original$get : el.textContent) !== null && _ref !== void 0 ? _ref : "";
				original.set(el, fallback);
				el.textContent = read(camelCase(attr(el, "wfl-selected"))) || fallback;
			}
		} };
	}
	// src/utils/debug.ts
	/** Debug mode: `?wfl-debug=1` or `localStorage.wflDebug = 1`. */
	function isDebug() {
		try {
			return new URLSearchParams(location.search).get("wfl-debug") === "1" || localStorage.getItem("wflDebug") === "1";
		} catch {
			return false;
		}
	}
	function createLogger(name, enabled = isDebug()) {
		const seen = /* @__PURE__ */ new Set();
		const prefix = `[wfl:${name}]`;
		return {
			enabled,
			hint(message) {
				if (!enabled || seen.has(message)) return;
				seen.add(message);
				console.warn(prefix, message);
			},
			time(label, start) {
				if (enabled) console.info(prefix, `${label}: ${(performance.now() - start).toFixed(1)} ms`);
			},
			error: (message, error) => console.warn(prefix, message, error)
		};
	}
	// src/webflow/publishDate.ts
	var PATTERN = /Last Published:\s*(.+?)\s*$/;
	var WEBFLOW_DATE = /^\w{3} \w{3} \d{1,2} \d{4} \d{2}:\d{2}:\d{2} GMT[+-]\d{4}/;
	/**
	* Reads Webflow's `<!-- Last Published: ... -->` comment from the top of the document.
	* Returns an ISO string for Webflow's date format, the raw text otherwise, or `null` when missing.
	* This is only a hint that the feed may have changed: single CMS items can be published without a
	* full site publish, and this comment is not guaranteed to change then. The cache therefore also
	* limits entries by age (`maxAge` in `data/cache.ts`).
	*/
	function readPublishDate(doc = document) {
		var _doc$documentElement$, _doc$documentElement;
		const nodes = [...Array.from(doc.childNodes), ...Array.from((_doc$documentElement$ = (_doc$documentElement = doc.documentElement) === null || _doc$documentElement === void 0 ? void 0 : _doc$documentElement.childNodes) !== null && _doc$documentElement$ !== void 0 ? _doc$documentElement$ : []).slice(0, 5)];
		for (const node of nodes) {
			var _node$textContent, _match$, _WEBFLOW_DATE$exec;
			if (node.nodeType !== 8) continue;
			const match = PATTERN.exec((_node$textContent = node.textContent) !== null && _node$textContent !== void 0 ? _node$textContent : "");
			const raw = match === null || match === void 0 || (_match$ = match[1]) === null || _match$ === void 0 ? void 0 : _match$.trim();
			if (!raw) continue;
			const date = (_WEBFLOW_DATE$exec = WEBFLOW_DATE.exec(raw)) === null || _WEBFLOW_DATE$exec === void 0 ? void 0 : _WEBFLOW_DATE$exec[0];
			const t = date ? Date.parse(date) : NaN;
			return Number.isNaN(t) ? raw : new Date(t).toISOString();
		}
		return null;
	}
	// src/webflow/reinit.ts
	function reinitInteractions(ix2) {
		var _ix2$store, _ix2$actions, _ix2$store2;
		if (!ix2.init) return;
		const events = { ...(_ix2$store = ix2.store) === null || _ix2$store === void 0 || (_ix2$store = _ix2$store.getState().ixSession) === null || _ix2$store === void 0 ? void 0 : _ix2$store.eventState };
		ix2.init();
		const restore = (_ix2$actions = ix2.actions) === null || _ix2$actions === void 0 ? void 0 : _ix2$actions.eventStateChanged;
		if (!restore) return;
		for (const [key, value] of Object.entries(events)) (_ix2$store2 = ix2.store) === null || _ix2$store2 === void 0 || _ix2$store2.dispatch(restore(key, value));
	}
	function reinitWebflow(modules, onError, win = window) {
		var _webflow$push;
		const webflow = win.Webflow;
		if (!webflow) return;
		const run = () => {
			for (const name of modules) try {
				var _win$Webflow, _win$Webflow$require;
				const module = (_win$Webflow = win.Webflow) === null || _win$Webflow === void 0 || (_win$Webflow$require = _win$Webflow.require) === null || _win$Webflow$require === void 0 ? void 0 : _win$Webflow$require.call(_win$Webflow, name);
				if (!module) continue;
				if (name === "ix2") reinitInteractions(module);
				else {
					var _module$ready, _module$redraw;
					(_module$ready = module.ready) === null || _module$ready === void 0 || _module$ready.call(module);
					(_module$redraw = module.redraw) === null || _module$redraw === void 0 || _module$redraw.call(module);
				}
			} catch (error) {
				onError(error);
			}
		};
		if (webflow.require) run();
		else (_webflow$push = webflow.push) === null || _webflow$push === void 0 || _webflow$push.call(webflow, run);
	}
	var queued = /* @__PURE__ */ new Set();
	/** Batches requests, so several lists rendering together cause one re-initialisation. */
	function scheduleReinit(modules, onError) {
		if (!modules.length) return;
		const first = queued.size === 0;
		for (const name of modules) queued.add(name);
		if (!first) return;
		requestAnimationFrame(() => {
			const names = [...queued];
			queued.clear();
			reinitWebflow(names, onError);
		});
	}
	// src/orchestrator.ts
	function copyState(state) {
		const values = {};
		for (const [key, list] of Object.entries(state.values)) values[key] = [...list];
		const ranges = {};
		for (const [field, range] of Object.entries(state.ranges)) ranges[field] = { ...range };
		return {
			...state,
			values,
			ranges
		};
	}
	/** Equal for states that mean the same, e.g. `{}` and `{ color: [] }`. */
	function signature(state) {
		const active = (record, isSet) => Object.entries(record).filter(([, value]) => isSet(value)).sort(([a], [b]) => a < b ? -1 : 1);
		return JSON.stringify([
			active(state.values, (v) => v.length > 0),
			active(state.ranges, (r) => !!(r.min || r.max)).map(([f, r]) => [
				f,
				r.min,
				r.max
			]),
			state.search.trim(),
			state.sort,
			state.page
		]);
	}
	function createInstance(options) {
		var _config$pageSize;
		const { element, config, solo, feeds } = options;
		const { name, mode, locale } = config;
		const log = createLogger(name);
		const abort = new AbortController();
		const { signal } = abort;
		const renderer = createRenderer({
			list: element,
			name,
			key: config.key,
			locale,
			feeds: config.feeds.length
		});
		const scope = createScope(name, solo, (el) => renderer.isInCard(el));
		const pageSize = (_config$pageSize = config.pageSize) !== null && _config$pageSize !== void 0 ? _config$pageSize : renderer.initialCount || 12;
		const where = parseCondition(config.where);
		let items = [];
		let query = {
			results: [],
			count: () => 0
		};
		let engine = null;
		let types = config.types;
		let pagination = null;
		let failed = false;
		let ready = false;
		/** Increases with every new item set, so a slow background request cannot replace newer data. */
		let version = 0;
		let frame = 0;
		let focusAfterRender = null;
		let firstNewCard = null;
		const listeners = /* @__PURE__ */ new Map();
		function emit(event, extra = {}) {
			var _listeners$get;
			const detail = {
				instance,
				...extra
			};
			for (const listener of [...(_listeners$get = listeners.get(event)) !== null && _listeners$get !== void 0 ? _listeners$get : []]) try {
				listener(detail);
			} catch (error) {
				log.error(`error in a "${event}" listener`, error);
			}
			element.dispatchEvent(new CustomEvent(`wfl:${event}`, {
				detail,
				bubbles: true
			}));
		}
		function fail(message, error) {
			log.error(message, error);
			emit("error", { error });
		}
		const store = createStore(emptyState());
		const controls = createControls({
			scope,
			signal,
			getState: store.get,
			update: (change, typing) => update(change, typing ? "replace" : "push"),
			clear: (field) => clear(field),
			defaultSort: config.sort,
			warn: log.hint
		});
		prepareOptionLists(scope);
		controls.scan();
		const optionLists = createOptionLists(scope, log.hint);
		controls.scan();
		const tags = createTags(scope, log.hint);
		const selectedLabels = createSelectedLabels(scope);
		const defaults = {
			...emptyState(),
			sort: config.sort
		};
		controls.addDefaults(defaults);
		const schema = () => ({
			prefix: solo ? "" : name,
			filters: [...controls.defs.keys()],
			ranges: [...controls.ranges]
		});
		const readState = () => config.url ? readUrlState(location.search, schema(), defaults) : copyState(defaults);
		store.set(readState());
		function writeUrl(history) {
			if (!config.url || history === "none") return;
			const search = buildSearch(location.search, schema(), store.get(), defaults);
			if (search === location.search) return;
			const url = location.pathname + search + location.hash;
			try {
				if (history === "push") window.history.pushState(null, "", url);
				else window.history.replaceState(window.history.state, "", url);
			} catch (error) {
				log.hint(`could not update the URL: ${String(error)}`);
			}
		}
		const pageCount = () => mode === "all" ? 1 : Math.max(1, Math.ceil(query.results.length / pageSize));
		function runQuery() {
			if (!engine) return;
			const start = performance.now();
			const state = store.get();
			query = engine.query(state);
			log.time("query", start);
			const page = Math.min(Math.max(1, state.page), pageCount());
			if (page !== state.page) store.set({
				...state,
				page
			});
		}
		/** Single entry point for state changes. */
		function apply(next, history) {
			const before = signature(store.get());
			store.set(next);
			if (!engine) return;
			runQuery();
			scheduleRender();
			if (signature(store.get()) === before) return;
			writeUrl(history);
			emit("change");
		}
		function update(change, history, keepPage = false) {
			if (signal.aborted) return;
			const next = copyState(store.get());
			change(next);
			if (!keepPage) next.page = 1;
			apply(next, history);
		}
		function clear(field) {
			update((state) => {
				if (!field) {
					state.values = {};
					state.ranges = {};
					state.search = "";
					return;
				}
				for (const def of controls.defs.values()) if (def.field === field || def.key === field) state.values[def.key] = [];
				Reflect.deleteProperty(state.ranges, field);
				if (field === "search") state.search = "";
			}, "push");
		}
		function goTo(page) {
			if (Number.isFinite(page)) update((state) => state.page = Math.max(1, Math.floor(page)), mode === "pages" ? "push" : "replace", true);
		}
		function activeTags() {
			const state = store.get();
			const out = [];
			for (const { key, field } of controls.defs.values()) {
				var _state$values$key;
				for (const value of (_state$values$key = state.values[key]) !== null && _state$values$key !== void 0 ? _state$values$key : []) {
					const remove = () => update((s) => {
						var _s$values$key;
						s.values[key] = ((_s$values$key = s.values[key]) !== null && _s$values$key !== void 0 ? _s$values$key : []).filter((v) => v !== value);
					}, "push");
					out.push({
						label: controls.labelOf(key, value),
						field,
						remove
					});
				}
			}
			for (const [field, { min, max }] of Object.entries(state.ranges)) {
				if (!min && !max) continue;
				const label = min && max ? `${min} – ${max}` : min ? `≥ ${min}` : `≤ ${max !== null && max !== void 0 ? max : ""}`;
				out.push({
					label,
					field,
					remove: () => update((s) => s.ranges[field] = {}, "push")
				});
			}
			if (state.search.trim()) {
				const remove = () => update((s) => s.search = "", "push");
				out.push({
					label: state.search.trim(),
					field: "search",
					remove
				});
			}
			return out;
		}
		function visibleItems() {
			const { page } = store.get();
			if (mode === "all") return query.results;
			const start = mode === "pages" ? (page - 1) * pageSize : 0;
			return query.results.slice(start, page * pageSize);
		}
		function syncStatus(active) {
			const statuses = /* @__PURE__ */ new Set([active ? "filtered" : "unfiltered"]);
			if (failed) statuses.add("error");
			else if (!engine) statuses.add("loading");
			else {
				statuses.add("ready");
				statuses.add(query.results.length ? "results" : "empty");
			}
			element.setAttribute("wfl-state", [...statuses].join(" "));
			if (statuses.has("loading")) element.setAttribute("aria-busy", "true");
			else element.removeAttribute("aria-busy");
			syncVisibility(scope, statuses);
		}
		function syncRangeOutputs() {
			for (const el of scope.all("[wfl-range-output]")) {
				var _store$get$ranges$fie, _store$get$ranges$fie2, _engine$extent;
				const [rawField = "", side] = attr(el, "wfl-range-output").split(":");
				const field = camelCase(rawField);
				const bound = (side === null || side === void 0 ? void 0 : side.trim()) === "max" ? "max" : "min";
				const value = (_store$get$ranges$fie = (_store$get$ranges$fie2 = store.get().ranges[field]) === null || _store$get$ranges$fie2 === void 0 ? void 0 : _store$get$ranges$fie2[bound]) !== null && _store$get$ranges$fie !== void 0 ? _store$get$ranges$fie : engine === null || engine === void 0 || (_engine$extent = engine.extent(field)) === null || _engine$extent === void 0 ? void 0 : _engine$extent[bound === "min" ? 0 : 1];
				const isDate = (engine === null || engine === void 0 ? void 0 : engine.typeOf(field)) === "date";
				el.textContent = formatValue(value, attr(el, "wfl-format") || (isDate ? "date" : ""), locale);
			}
		}
		function focusResult() {
			var _scope$all$;
			const target = focusAfterRender;
			focusAfterRender = null;
			if (!target) return;
			const heading = target === "page" ? scope.all("[wfl-heading]")[0] : void 0;
			const el = heading !== null && heading !== void 0 ? heading : target === "page" ? renderer.firstCard() : firstNewCard;
			if (el) {
				if (!el.matches("a[href], button, [tabindex]")) el.tabIndex = -1;
				el.focus({ preventScroll: true });
			}
			if (target !== "page" || !config.scroll) return;
			const anchor = (_scope$all$ = scope.all("[wfl-scroll-anchor]")[0]) !== null && _scope$all$ !== void 0 ? _scope$all$ : element;
			if (anchor.getBoundingClientRect().top >= 0) return;
			const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
			anchor.scrollIntoView({
				block: "start",
				behavior: reduced ? "auto" : "smooth"
			});
		}
		/** Writes the current state to the DOM. Throws when the cards cannot be created. */
		function draw() {
			var _result$added$;
			cancelAnimationFrame(frame);
			frame = 0;
			if (!engine || signal.aborted) return;
			const start = performance.now();
			const state = store.get();
			const visible = visibleItems();
			const result = renderer.render(visible);
			const active = activeTags();
			const pages = pageCount();
			const first = mode === "pages" ? (state.page - 1) * pageSize : 0;
			controls.sync(state);
			syncFacets(controls.filters, query.count, totalWithout, (key, value) => {
				var _state$values$key2;
				return ((_state$values$key2 = state.values[key]) !== null && _state$values$key2 !== void 0 ? _state$values$key2 : []).some((v) => normalizeText(v) === normalizeText(value));
			});
			syncRangeOutputs();
			selectedLabels.sync((what) => what === "sort" ? controls.sortLabel(state.sort) : active.filter((tag) => tag.field === what).map((tag) => tag.label).join(", "));
			tags.sync(active);
			syncCounts(scope, {
				results: query.results.length,
				total: items.length,
				shown: visible.length,
				from: visible.length ? first + 1 : 0,
				to: first + visible.length,
				page: state.page,
				pages,
				active: active.length
			}, locale);
			syncStatus(active.length);
			pagination === null || pagination === void 0 || pagination.sync(state.page, pages);
			firstNewCard = (_result$added$ = result.added[0]) !== null && _result$added$ !== void 0 ? _result$added$ : null;
			focusResult();
			log.time(`render (${result.added.length} added, ${result.removed.length} removed)`, start);
			if (result.added.length) scheduleReinit(config.reinit, (error) => log.error("Webflow re-init failed", error));
			emit("render", {
				added: result.added,
				removed: result.removed
			});
		}
		function scheduleRender() {
			if (!frame) frame = requestAnimationFrame(() => guard("could not render", draw));
		}
		/** Results when a filter's own selection is ignored: the count of its "All" option. */
		function totalWithout(key) {
			if (!engine) return 0;
			const state = copyState(store.get());
			state.values[key] = [];
			return engine.query(state).results.length;
		}
		function buildEngine() {
			const start = performance.now();
			engine = createEngine(items, {
				filters: [...controls.defs.values()],
				searchFields: [...controls.searchFields],
				types,
				locale
			});
			log.time("index", start);
		}
		/** One array of raw items per source (feed or Collection List), merged in order. */
		function setRawItems(raws) {
			version++;
			const start = performance.now();
			types = {
				...config.types,
				...controls.types
			};
			const combined = combine(raws.map((raw) => toItems(raw, {
				key: config.key,
				types,
				onWarning: ({ itemId, field, type, value }) => log.hint(`item "${itemId}": "${value}" is not a valid ${type} (field "${field}")`)
			})));
			items = combined.items.filter(where);
			log.time(`prepare ${items.length} items`, start);
			renderer.setItems(items, types, combined);
			buildEngine();
			if (engine) {
				if (optionLists.sync(engine.distinct)) controls.scan();
				controls.setExtents(engine.extent, engine.typeOf);
			}
			if (log.enabled) checkConfig();
			runQuery();
		}
		/** Debug mode: reports names that do not match the data. */
		function checkConfig() {
			if (!items.length) {
				log.hint("no items found; check wfl-feed, the wfl-item elements and their data-id");
				return;
			}
			const known = new Set(items.flatMap((item) => Object.keys(item)));
			const check = (what, fields) => {
				for (const field of fields) if (field !== "*" && !known.has(field)) log.hint(`${what} field "${field}" not found in items`);
			};
			check("filter", [...controls.defs.values()].map((def) => def.field));
			check("range", controls.ranges);
			check("search", controls.searchFields);
			check("sort", parseSort(config.sort).map((s) => s.field));
			check("card", renderer.templateFields);
			if (config.feeds.length && renderer.unkeyed) log.hint(`${renderer.unkeyed} card(s) have no data-id; they cannot be reused and will be rebuilt`);
			if (!config.feeds.length && element.querySelector(".w-pagination-next") && !renderedControls()) log.hint("without wfl-feed only the items of the first page are used");
		}
		const renderedControls = () => scope.all("[wfl-more], [wfl-page-next]").length > 0;
		/** Native pagination would leave the page, unless the designer reuses it as wfl controls. */
		function hideNativePagination() {
			var _renderer$container$c;
			const roots = /* @__PURE__ */ new Set([(_renderer$container$c = renderer.container.closest(".w-dyn-list")) !== null && _renderer$container$c !== void 0 ? _renderer$container$c : element, ...renderer.roots]);
			const ours = "[wfl-more], [wfl-pagination], [wfl-page-prev], [wfl-page-next]";
			for (const root of roots) for (const el of Array.from(root.querySelectorAll(".w-pagination-wrapper"))) {
				if (renderer.isInCard(el) || el.matches(ours) || el.querySelector(ours)) continue;
				setVisible(el, false);
			}
			if (renderer.roots.length > 1) {
				for (const el of findAll(element, ".w-dyn-empty")) if (!renderer.isInCard(el)) setVisible(el, false);
			}
		}
		/** Shows freshly loaded items. If that fails the first time, the page stays as it was. */
		function present(raws) {
			try {
				setRawItems(raws);
				failed = false;
				controls.setBusy(false);
				draw();
			} catch (error) {
				if (!ready) {
					engine = null;
					controls.setBusy(true);
				}
				throw error;
			}
			if (ready) return;
			pagination = createPagination({
				scope,
				signal,
				mode,
				margin: config.infiniteMargin,
				lastCard: renderer.lastCard,
				getPage: () => store.get().page,
				goTo(page) {
					focusAfterRender = "page";
					goTo(page);
				},
				more(byUser) {
					if (store.get().page >= pageCount()) return;
					focusAfterRender = byUser ? "more" : null;
					goTo(store.get().page + 1);
				}
			});
			pagination.sync(store.get().page, pageCount());
			hideNativePagination();
			if (config.url) window.addEventListener("popstate", () => apply(readState(), "none"), { signal });
			ready = true;
			log.time("ready", startedAt);
			emit("ready");
		}
		const startedAt = performance.now();
		async function load() {
			if (!config.feeds.length) {
				present(renderer.readPageItems());
				return;
			}
			const start = performance.now();
			const cache = config.cache ? createFeedCache({ maxAge: config.maxAge }) : null;
			const publishDate = readPublishDate();
			const loaded = await Promise.all(config.feeds.map((feed) => {
				const { url, source } = feeds.source(feed);
				return loadWithCache({
					source,
					cache,
					feedUrl: url,
					publishDate
				});
			}));
			if (signal.aborted) return;
			const total = loaded.reduce((sum, l) => sum + l.items.length, 0);
			log.time(`load ${total} items from ${loaded.map((l) => l.from).join(", ")}`, start);
			if (version === 0) present(loaded.map((l) => l.items));
			if (!loaded.some((l) => l.revalidate)) return;
			const before = version;
			Promise.all(loaded.map((l) => l.revalidate ? l.revalidate() : {
				items: l.items,
				changed: false
			})).then((results) => {
				const changed = results.some((r) => r.changed);
				log.time(`revalidated, ${changed ? "changed" : "unchanged"}`, start);
				if (!changed || version !== before || signal.aborted) return;
				guard("could not apply the updated items", () => {
					setRawItems(results.map((r) => r.items));
					scheduleRender();
					emit("change");
				});
			}, (error) => fail("could not refresh the cached items", error));
		}
		function guard(message, run) {
			try {
				run();
			} catch (error) {
				fail(message, error);
			}
		}
		const instance = {
			name,
			element,
			get items() {
				return items;
			},
			get results() {
				return query.results;
			},
			get state() {
				return copyState(store.get());
			},
			setFilter(field, values) {
				guard("setFilter failed", () => {
					const key = controls.defs.has(field) ? field : camelCase(field);
					if (!controls.defs.has(key)) {
						controls.defs.set(key, {
							key,
							field: key,
							op: "eq",
							match: "any"
						});
						if (engine) buildEngine();
					}
					update((state) => state.values[key] = values.map(String), "push");
				});
			},
			setRange(field, { min, max }) {
				guard("setRange failed", () => {
					const key = camelCase(field);
					controls.ranges.add(key);
					update((state) => {
						state.ranges[key] = {
							...min !== void 0 && min !== "" ? { min: String(min) } : {},
							...max !== void 0 && max !== "" ? { max: String(max) } : {}
						};
					}, "push");
				});
			},
			setSearch: (text) => guard("setSearch failed", () => update((state) => state.search = text, "replace")),
			clear: (field) => guard("clear failed", () => {
				controls.flush();
				clear(field && camelCase(field));
			}),
			setSort: (spec) => guard("setSort failed", () => update((state) => state.sort = normalizeSort(spec), "push")),
			goTo: (page) => guard("goTo failed", () => goTo(page)),
			async refresh() {
				if (!config.feeds.length || signal.aborted) return;
				try {
					const fresh = await Promise.all(config.feeds.map(async (feed) => {
						const { url, source } = feeds.source(feed);
						return {
							url,
							raw: await source.load()
						};
					}));
					if (signal.aborted) return;
					if (config.cache) {
						const cache = createFeedCache();
						const publishDate = readPublishDate();
						await Promise.all(fresh.map(({ url, raw }) => cache.write(url, publishDate, raw)));
					}
					present(fresh.map((f) => f.raw));
					emit("change");
				} catch (error) {
					fail("could not refresh", error);
				}
			},
			on(event, callback) {
				var _listeners$get2;
				const set = (_listeners$get2 = listeners.get(event)) !== null && _listeners$get2 !== void 0 ? _listeners$get2 : /* @__PURE__ */ new Set();
				listeners.set(event, set);
				set.add(callback);
				if (event === "ready" && ready) queueMicrotask(() => {
					if (set.has(callback)) guard("error in a \"ready\" listener", () => callback({ instance }));
				});
				return () => set.delete(callback);
			},
			destroy() {
				controls.setBusy(false);
				abort.abort();
				cancelAnimationFrame(frame);
				listeners.clear();
			}
		};
		return {
			instance,
			async start() {
				const hidden = [.../* @__PURE__ */ new Set([renderer.container, ...renderer.roots.slice(1)])];
				const visibility = hidden.map((el) => el.style.visibility);
				try {
					controls.setBusy(true);
					controls.sync(store.get());
					syncStatus(activeTags().length);
					if (config.feeds.length && signature(store.get()) !== signature(defaults)) for (const el of hidden) el.style.visibility = "hidden";
					await load();
				} catch (error) {
					if (signal.aborted) return;
					failed = !ready;
					fail("could not load the list; keeping the original cards", error);
					guard("could not show the error state", () => syncStatus(activeTags().length));
					for (const root of scope.all("[wfl-filters]")) root.removeAttribute("aria-busy");
				} finally {
					hidden.forEach((el, i) => {
						var _visibility$i;
						return el.style.visibility = (_visibility$i = visibility[i]) !== null && _visibility$i !== void 0 ? _visibility$i : "";
					});
				}
			}
		};
	}
	// src/api.ts
	/** Public `window.wfl` API (library-spec §8). */
	var version = "0.2.0";
	function createApi() {
		const instances = /* @__PURE__ */ new Map();
		const feeds = createFeedStore();
		const log = createLogger("core");
		/** Forgets lists that were removed from the page, so their names can be used again. */
		function prune() {
			for (const [name, instance] of instances) {
				if (instance.element.isConnected) continue;
				instance.destroy();
				instances.delete(name);
			}
		}
		async function init(root = document) {
			prune();
			const running = new Set([...instances.values()].map((instance) => instance.element));
			const elements = findAll(root, "[wfl-list]").filter((el) => !running.has(el));
			const solo = document.querySelectorAll("[wfl-list]").length === 1;
			const taken = new Set(instances.keys());
			const starts = elements.map((element) => {
				const config = readConfig(element);
				const base = config.name || "list";
				let name = base;
				for (let n = 2; taken.has(name); n++) name = `${base}-${n}`;
				if (config.name && name !== base) log.error(`two lists are called "${base}"; the second one is now "${name}"`, element);
				taken.add(name);
				element.setAttribute("wfl-list", name);
				return {
					element,
					config: {
						...config,
						name
					}
				};
			}).map(({ element, config }) => {
				try {
					const { instance, start } = createInstance({
						element,
						config,
						solo,
						feeds
					});
					instances.set(config.name, instance);
					return start();
				} catch (error) {
					log.error(`could not start the list "${config.name}"`, error);
					element.dispatchEvent(new CustomEvent("wfl:error", {
						detail: { error },
						bubbles: true
					}));
					return Promise.resolve();
				}
			});
			await Promise.all(starts);
		}
		return {
			instances,
			get: (name) => instances.get(name),
			init,
			version
		};
	}
	/** Installs `window.wfl` once. A second copy of the script on the page is ignored. */
	function install(win = window) {
		if (win.wfl) return win.wfl;
		const api = createApi();
		win.wfl = api;
		const start = () => void api.init();
		if (win.document.readyState === "loading") win.document.addEventListener("DOMContentLoaded", start, { once: true });
		else start();
		return api;
	}
	// src/index.ts
	/**
	* Auto-init entry for the browser bundles (dist/wfl.js, dist/wfl.min.js).
	* Has no exports on purpose: the IIFE build then creates no global besides `window.wfl`.
	*/
	if (typeof window !== "undefined") install(window);
})();
