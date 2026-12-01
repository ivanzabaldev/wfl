# Webflow setup and SEO

Input for `docs/setup-guide.md` (designer-facing, step by step). The guide must cover everything below with exact attribute names.

## 1. Setup flow for one filtered page

1. **Install the script once per site:** the loader snippet from `hosting-and-release.md` in Site settings → Custom code → Footer. Remove Finsweet List scripts from pages that use `wfl`.
2. **Create a feed page once per collection** (e.g. `/feeds/products`):
   - exactly one Collection List; 100 items per page; pagination on; "Show page count" on;
   - each item is an empty `div` with `wfl-item` and custom attributes bound to CMS fields (`data-id`, `data-name`, `data-category`, `data-price`, `data-image`, `data-url`, …);
   - Field formats: bind dates with an ISO-like format (`YYYY-MM-DD` if available); bind numbers raw (no thousands separators, no currency); switch fields work as `boolean` via `wfl-types`.
   - SEO settings from section 2 below.
3. **Prepare the real listing page:** a normal Collection List with designed cards.
   - On the list wrapper: `wfl-list="products"`, `wfl-feed="/feeds/products"`, `wfl-mode="more"`, `wfl-page-size="12"`.
   - On the Collection Item: `data-id` bound to the same field as in the feed.
   - Limit the native list to the first page size (e.g. 12) — this is the server-rendered first screen.
4. **Mark up the card template** so the script can fill cloned cards: `wfl-field="name"`, `wfl-field-src="image"`, `wfl-field-href="url"`, `wfl-field="price"`, etc. Styles and interactions stay as designed.
5. **Build the filters** inside `wfl-filters="products"`: `wfl-filter="<field>"` on each control; value from `wfl-value` or the label text. Option lists can come from another Collection List (e.g. Categories).
6. **Optional UI:** `wfl-more`, `wfl-count="results"`, `wfl-empty`, `wfl-clear`, active tags, sort control.
7. **Publish and check** with `?wfl-debug=1`.

## 2. Feed page SEO checklist

- Page head custom code: `<meta name="robots" content="noindex, nofollow">` (applies to all pagination pages of the feed too).
- Page settings: turn **off** sitemap indexing.
- Do **not** block the feed in `robots.txt` — Google must be able to see `noindex`. The script fetches the page with `fetch`; robots meta does not affect it.
- Do not link to the feed page from navigation or footer.

## 3. Listing page SEO rules

- The native Collection List renders the first N cards server-side; JS enhances it. Never hide the native list before JS loads.
- Cards link with real `<a href="/products/slug">`, also when rendered by JS.
- Item pages (CMS template pages) stay in the sitemap; they are the main indexable content.
- Filtered URLs (`?category=…`) must not create indexable duplicates: verify that `<link rel="canonical">` on the listing page has no query string (Webflow global canonical setting). The library must never change the canonical tag.
- Important filter combinations that deserve search traffic get their own Webflow pages (or CMS category template pages), not filter URLs.

## 4. Load more behaviour (for the guide)

- First screen: N cards from Webflow, instant.
- The feed loads in the background (one small request today; cached on repeat visits). All items are kept as data in memory, not in the DOM.
- "Load more" renders the next batch from memory — no network request; images load lazily.
- Filters always apply to **all** items. Changing a filter resets to the first batch; load more continues within the filtered results; the counter shows e.g. "12 of 37".
- The button hides when everything is shown; `wfl-empty` shows when nothing matches.
- Position is stored in the URL (`?page=3`) so links and the Back button restore it.
- Other modes: `infinite` (auto-load at the end), `pages` (numbered), `all` (show everything).
