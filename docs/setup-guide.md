# Setup guide for designers

This takes you from an empty page to a working filtered list. Every attribute mentioned here is
explained in [`attributes.md`](attributes.md).

To add an attribute in Webflow, select the element, open **Settings** (the gear icon), then
**Custom attributes** and **+**. To use CMS content in a value, choose **+ Add Field**. This guide
writes such a value as _(Slug)_. Attributes without a value, such as `wfl-item`, can have any value
(for example `true`) if Webflow asks for one.

## Do you need a feed page?

| Your list                         | What to do                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------- |
| Up to 100 items, all on one page  | **No feed.** Skip step 2. In step 3, leave out `wfl-feed`. See "Lists without a feed" |
| More items, or a light first page | **Use a feed.** Follow every step                                                     |

## 1. Add the script (once per site)

1. Copy the code from [`examples/loader.html`](../examples/loader.html).
2. Paste it into **Site settings → Custom code → Footer code**. Set `v` to the released version.
3. Remove the Finsweet List scripts from pages that will use `wfl`.

## 2. Create the feed page (once per collection)

1. Create a static page, for example `/feeds/products`. Leave out the navbar, footer, images and
   styles.
2. Add **one** Collection List. Set it to **100 items per page**, turn on **pagination**, and turn
   on **Show page count**. Keep the Next button on the page.
3. Put one empty div in the Collection Item and add these attributes to it:

   | Name            | Value                                           |
   | --------------- | ----------------------------------------------- |
   | `wfl-item`      | `true`                                          |
   | `data-id`       | _(Slug)_                                        |
   | `data-name`     | _(Name)_                                        |
   | `data-url`      | `/products/`_(Slug)_                            |
   | `data-category` | _(Category → Slug)_                             |
   | `data-price`    | _(Price)_, a plain number                       |
   | `data-date`     | _(Date)_, as `YYYY-MM-DD` or the closest format |
   | `data-image`    | _(Image)_, its URL                              |

   Add one `data-...` attribute for everything you show, filter, sort or search.

4. **Multi-reference fields:** inside the div, add a nested Collection List of the referenced
   items. In its item, put an element with `wfl-ref="tags"` and `data-value` = _(Slug)_. To show
   names on cards, add a text element bound to Name with `wfl-ref="tag-names"`. Webflow limits the
   number of items in nested lists, so check that yours fit.

### Feed page SEO

- Page settings → Custom code → Head: `<meta name="robots" content="noindex, nofollow">`
- Turn off sitemap indexing for the page.
- Do **not** block it in `robots.txt`: Google has to open the page to see `noindex`.
- Do not link to it from anywhere.

## 3. Prepare the list

1. Build the page with a normal Collection List and any card design. Limit it to the first screen,
   for example 12 items.
2. Add these attributes to the Collection List wrapper:

   | Name            | Value                                |
   | --------------- | ------------------------------------ |
   | `wfl-list`      | `products` (any name)                |
   | `wfl-feed`      | `/feeds/products`                    |
   | `wfl-mode`      | `more`, `infinite`, `pages` or `all` |
   | `wfl-page-size` | `12`                                 |
   | `wfl-types`     | `price:number,date:date`             |

3. Add `data-id` = _(Slug)_ to the **Collection Item**.
4. Use the same sort order as the feed, so that the first cards do not change when the script
   starts. If they differ, set `wfl-sort` to match the order of the page.

## 4. Mark up the card

New cards are copies of the first one, so **everything that differs between cards needs an
attribute**. Anything else keeps the content of the first card.

| Element      | Attributes                                                  |
| ------------ | ----------------------------------------------------------- |
| Link         | `wfl-field-href="url"`                                      |
| Image        | `wfl-field-src="image"`, `wfl-field-attr="alt:name"`        |
| Heading      | `wfl-field="name"`                                          |
| Price        | `wfl-field="price"`, `wfl-format="currency:USD"`            |
| Date         | `wfl-field="date"`, `wfl-format="date:MMM D, YYYY"`         |
| "New" badge  | `wfl-show-if="new"`                                         |
| List of tags | `wfl-each="tag-names"` on the wrapper, with one example tag |

Set each `wfl-format` so the result looks exactly like Webflow's own text.

If Webflow's conditional visibility hides an element, also add `wfl-show-if` with the same
condition. Otherwise copies of a card where it was hidden will stay hidden. This works only if
Webflow still includes the element in the published page; check this on staging.

## 5. Build the filters

1. Add a Form Block or a div, and give it `wfl-filters="products"`.
2. Add controls. Each `wfl-filter` value is the name of a feed field:
   - **Checkboxes or radios:** `wfl-filter="category"` on each one, or once on a wrapper around
     the group. Add `wfl-value="shoes"` if the label differs from the value in the feed (labels
     are often names, while the feed has slugs).
   - **Options from the CMS:** use a Collection List of Categories with a checkbox in each item,
     bind its label to Name, and set `wfl-value` = _(Slug)_.
   - **Options from the data:** put `wfl-options="size"` on a wrapper with one example checkbox,
     or on a select.
   - **Pills or tabs:** use any elements with `wfl-value`, inside a wrapper with
     `wfl-filter="category"` and `wfl-single`. For "All", use `wfl-value="*"`. Style the active
     one with the class from `wfl-active-class`.
   - **Search:** a text field with `wfl-search="name,category"`.
   - **Price range:** two number fields inside a wrapper with `wfl-range="price"`. Give them
     `wfl-range-min` and `wfl-range-max`.
3. Add a button with `wfl-clear`.

For mobile, you can make a second copy of the filters in a drawer with the same attributes. Both
copies stay in sync.

## 6. Add the rest (all optional)

| What                   | How                                                                    |
| ---------------------- | ---------------------------------------------------------------------- |
| "12 of 37"             | Two text elements: `wfl-count="to"` and `wfl-count="results"`          |
| Load more              | A button with `wfl-more`                                               |
| Page numbers           | `wfl-pagination`, `wfl-page-prev`, `wfl-page-numbers`, `wfl-page-next` |
| Nothing found          | `wfl-empty` on a block hidden in the Designer                          |
| Loading error          | `wfl-error` on a block hidden in the Designer                          |
| Sort menu              | A select with `wfl-sort-control` and values such as `price:asc`        |
| Number per option      | `wfl-facet-count` on a text element inside the option                  |
| Active filter tags     | `wfl-active-tags`, with an example inside marked `wfl-tag-template`    |
| Filter count on mobile | `wfl-count="active"`                                                   |

Hidden blocks are shown with `display: block`. For another value, add `wfl-display="flex"`.

## 7. Publish and check

1. Publish to staging and open the page with `?wfl-debug=1`.
2. Open the browser console. Fix any line starting with `[wfl:products]` that reports a mistake.
3. Check each filter, the search, sorting and load more, reload a filtered page, and press Back.
   Also check on a phone.

## Lists without a feed

Leave out `wfl-feed`, and the cards on the page are the items. They are moved and hidden but never
rewritten, so step 4 is not needed and any content works, including rich text and sliders. Let the
Collection List show all its items (100 at most) and set `wfl-page-size`.

Fields come from `data-*` attributes on the Collection Item (`data-category`, `data-price`...). Text
marked with `wfl-field="name"` in the card becomes a field too. For prices and dates, use plain
values in `data-*`.

Do not use this for items on later pages: the script does not load them.

## Several collections in one list

1. Create a feed page for each collection (step 2). Give each feed item the same field names, plus
   a fixed field that names the collection, for example `data-type="post"` and `data-type="case"`.
2. List the feeds on the `wfl-list` element, separated by commas:
   `wfl-feed="/feeds/posts, /feeds/cases"`.
3. Inside the `wfl-list` element, add one Collection List per feed, in the same order, each showing
   the first cards of its collection with `data-id` bound to the slug. The cards may look different.
4. Filters, search, sorting and counts work across all collections. A filter on `type` picks a
   collection.

All cards end up in the first Collection List, so style its grid for every card design. Without
feeds, several Collection Lists inside `wfl-list` are merged too, with up to 100 items each.

## Other layouts

- **Table:** put `wfl-list` on the element around the rows. Use `wfl-sort-value="price"` on a column
  heading so each click reverses the order.
- **Slider (such as Swiper):** put `wfl-items` on the element that holds the slides, then update
  the slider when cards change:

  ```html
  <script>
    document.addEventListener('wfl:render', function (event) {
      if (event.detail.instance.name === 'products') {
        mySwiper.update(); // your own Swiper
      }
    });
  </script>
  ```

- **A banner between cards:** give it `wfl-static`. It keeps its position.
- **Related items on a CMS page:** `wfl-where` = `category=`_(Category → Slug)_`, id!=`_(Slug)_.
- **Several lists on one page:** give each its own name, and put `wfl-for="<name>"` on (or around)
  elements that are outside the list and its `wfl-filters`.
- **Sliders or lightboxes inside cards:** add `wfl-reinit="ix2,slider,lightbox"` and test them on
  staging. If Webflow's newer GSAP interactions are used on cards, test those too: there is no
  automatic restart for them, so use the `wfl:render` event.

## How load more works

- Webflow delivers the first cards, so they appear at once, even without JavaScript.
- The feed loads in the background and is cached. All items are kept as data, not as hidden cards.
- Load more does not make any requests for data. Images load as you scroll to them.
- Filters always search **all** items. A new filter starts again from the first batch.
- The position is kept in the URL (`?page=3`), so links and the Back button restore it.

Changes to single CMS items appear within about 10 minutes for returning visitors, on their next
visit, when the cached copy is refreshed in the background. To refresh it sooner, set
`wfl-cache-max-age`. Webflow's own servers may also keep an older copy for a while.

## SEO for the list page

- Link cards with normal links to the item pages (`wfl-field-href` does this for new cards).
- Do not hide the list until JavaScript loads.
- Keep the item pages in the sitemap.
- Check that the page's `<link rel="canonical">` has no `?category=...`. `wfl` never changes it.
- If a filter should appear in search results ("red shoes"), make a real page for it instead.

## Update or roll back

Change `v` in the loader code and publish. To roll back, set it to the previous version and publish
again. Never use `@main` or `@latest`.

## Test a new version first

1. A developer runs `npm run dev:serve`, or sends you a link to a test build.
2. On staging, run this in the browser console with that address, and reload:
   `localStorage.wflDev = 'http://localhost:5173/dist/wfl.js'`
3. Only your browser now uses that build. To stop: `localStorage.removeItem('wflDev')`.

Safari blocks `http://localhost` scripts on secure pages. Use Chrome, or a tunnel with an `https`
address. See the [README](../README.md#testing-a-local-build-on-the-staging-site).

## Problems

| What you see                                 | Likely cause                                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Nothing happens                              | The script is missing, or the page was not published. Run `wfl.version` in the console            |
| New cards show the first card's content      | That element has no `wfl-field...` attribute                                                      |
| A filter finds nothing                       | Its value is not in the feed (often a name instead of a slug). Add `wfl-value`                    |
| Cards jump when the page loads               | `data-id` is missing, or the page and feed are sorted differently                                 |
| Only 100 items with a feed                   | Pagination is off, or the Next button was deleted from the feed page                              |
| Filters stay disabled                        | The feed did not load. The console says why                                                       |
| A price or date is missing or sorted wrongly | The feed value is not plain. Debug mode lists such values for typed fields                        |
| A button or counter does nothing             | With several lists, it needs `wfl-for`                                                            |
| New cards stay invisible                     | An interaction hides them at first. Check `wfl-reinit`, or remove the interaction's initial state |
