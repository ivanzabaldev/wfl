# Attribute reference

Everything is configured with custom attributes in the Webflow Designer. No class names, element
types or layouts are required: a list can be a grid, a table, a slider track or anything else.

Start with [`setup-guide.md`](setup-guide.md). Coming from Finsweet? See
[`migration-from-finsweet.md`](migration-from-finsweet.md).

## Basics

**Which list does an element belong to?** The nearest non-empty `wfl-for`, `wfl-filters` or
`wfl-list` on the element or around it. If there is none and the page has exactly one list, the
element belongs to that list. So with one list you can place counters, buttons and filters
anywhere. With several lists, put `wfl-for="<list name>"` on the element or on any wrapper. You can
also have several copies of the same control (a sidebar and a mobile menu); they stay in sync.

**Field names.** `data-main-image` in the feed becomes the field `mainImage`. Everywhere else you
can write either `main-image` or `mainImage`. (`data-id` becomes `id`.)

**Attributes without a value.** If Webflow asks for one, write `true`: `wfl-clear="true"` is the
same as `wfl-clear`.

**On/off attributes** (`wfl-single`, `wfl-hide-empty`...) are on when present, unless the value is
`false`. They also work on a wrapper, for everything inside it.

**Any element can be a button.** Buttons, links and plain divs work, also with the keyboard.

## Feed page

| Attribute                                          | Placed on                       | Purpose                                                                               |
| -------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------- |
| `wfl-item`                                         | the div in each Collection Item | Marks one item. Every `data-*` attribute on it becomes a field                        |
| `data-id`                                          | same                            | Required. Bind it to the item **slug**                                                |
| `wfl-ref="tags"` with `data-value` (bound to Slug) | elements in a nested list       | Multi-reference values, collected into a list. Without `data-value`, the text is used |

Dates must look like `2026-01-31`, and numbers must be plain (`1200.5`, no currency or thousands
separators).

## List

All of these go on the element with `wfl-list`.

| Attribute                      | Default           | Purpose                                                                                                                                                      | Finsweet               |
| ------------------------------ | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| `wfl-list="products"`          | -                 | Declares a list. Put it on the Collection List wrapper, the Collection List, or any wrapper                                                                  | `fs-list-element=list` |
| `wfl-feed="/feeds/products"`   | -                 | Feed page. Several, comma-separated, are merged into one list (see below). Without it, the cards already on the page are the items                           | -                      |
| `wfl-key="id"`                 | `id`              | Field that identifies an item. The cards then need the same `data-*` attribute                                                                               | -                      |
| `wfl-mode`                     | `all`             | `all`, `more` (load-more button), `infinite` (on scroll), `pages`                                                                                            | `fs-list-load`         |
| `wfl-page-size="12"`           | cards on the page | Items per page or batch                                                                                                                                      | -                      |
| `wfl-sort="date:desc"`         | feed order        | Default sort. Several keys: `featured:desc,date:desc`. Empty values always go last                                                                           | -                      |
| `wfl-types="price:number,..."` | text              | Field types: `text`, `number`, `date`, `list` (comma-separated), `boolean`                                                                                   | -                      |
| `wfl-where="category=shoes"`   | -                 | Fixed condition; other items do not exist for this list. On a CMS page, insert the Slug with "+ Add Field": `category=`Slug, or `id!=`Slug for related items | -                      |
| `wfl-url="false"`              | on                | Stops syncing the state to the URL                                                                                                                           | `fs-list-showquery`    |
| `wfl-cache="false"`            | on                | Turns the cache off                                                                                                                                          | -                      |
| `wfl-cache-max-age="10"`       | `10`              | Minutes before cached items are refreshed in the background. `0`: on every visit                                                                             | -                      |
| `wfl-locale="de-DE"`           | `<html lang>`     | Language for sorting and for number and date formats                                                                                                         | -                      |
| `wfl-reinit="ix2,slider"`      | `ix2`             | Webflow modules to restart after new cards appear (`ix2`, `slider`, `tabs`, `lightbox`, `dropdown`). `none` turns this off                                   | -                      |
| `wfl-scroll="false"`           | on                | `pages` mode: no scrolling back to the top of the list                                                                                                       | -                      |
| `wfl-infinite-margin="300"`    | `300`             | `infinite` mode: load this many pixels before the end                                                                                                        | -                      |

**Without `wfl-feed`** the items are the cards on the page, so there is no feed to build and cards
keep their original content. Fields come from each card's `data-*` attributes, and from the text of
elements with `wfl-field`. Only the cards on the page count (Webflow shows up to 100 per list).

**Several collections in one list:** `wfl-feed="/feeds/posts, /feeds/cases"`. Each feed loads all
its pages, so there is no item limit; items keep the feed order, one feed after the other, until a
sort applies. Put one Collection List per feed inside the `wfl-list` element, in the same order:
each feed's cards are copied from its own list, so the designs can differ, and all cards are shown
in the first list. A feed without a list of its own uses the next `wfl-template="<list name>"`
element, or the first list's card. Without `wfl-feed`, several Collection Lists inside `wfl-list`
are merged the same way. Ids must be unique only within a collection: when a slug is already used
by an earlier collection, it gets a suffix (`intro~2`). Give every collection a field such as
`data-type="post"` to filter, sort or style by collection.

### Structure (all optional)

| Attribute                 | Placed on                             | Purpose                                                                                                                                                                    |
| ------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wfl-items`               | the element that directly holds cards | Needed only if it cannot be detected (the parent of the first card)                                                                                                        |
| `wfl-template`            | a card                                | Card to copy. Default: the first Collection Item                                                                                                                           |
| `wfl-template="products"` | a card or `<template>` anywhere       | Template kept outside the list, for a list that may be empty. Put it inside a hidden wrapper; do not hide the card itself with a class                                     |
| `wfl-static`              | a child of the items element          | Not a card (a promo tile, for example). It keeps its position. Children that are neither Collection Items nor have `data-id` are static automatically in lists with a feed |
| `data-id`                 | Collection Item, or inside it         | Same value as in the feed. Lets existing cards be reused instead of rebuilt                                                                                                |

## Card content

Put these on elements inside the first card (or on the card itself). Cards that Webflow rendered
are kept as they are; new cards are copies of the first one. **Anything you do not bind keeps the
first card's content.**

| Attribute                                      | Purpose                                                                           |
| ---------------------------------------------- | --------------------------------------------------------------------------------- |
| `wfl-field="name"`                             | Sets the text. Put it on an element without children, as they would be replaced   |
| `wfl-format="currency:USD"`                    | Format for `wfl-field`, see below                                                 |
| `wfl-field-src="image"`                        | Sets an image, video or iframe source                                             |
| `wfl-field-href="url"`                         | Sets a link                                                                       |
| `wfl-field-bg="image"`                         | Sets the background image                                                         |
| `wfl-field-attr="alt:name, data-x:field"`      | Sets any other attributes (not `on...`, `style` or `srcdoc`)                      |
| `wfl-field-style="--color:color, width:share"` | Sets CSS properties or variables                                                  |
| `wfl-field-class="category"`                   | Adds the value as a class, for a different look per category                      |
| `wfl-show-if="featured"`                       | Shows the element only if the condition is true                                   |
| `wfl-each="tags"`                              | Repeats its first child for each value of a list                                  |
| `wfl-field-html="body"`                        | Inserts HTML. **Only for fields that your own team edits**, as it can run scripts |

**Text templates.** Field attributes also accept text with `{field}` placeholders:
`wfl-field="{city}, {country}"`, `wfl-field-href="/products/{slug}"`,
`wfl-field-attr="alt:Photo of {name}"`. If every placeholder is empty, the result is empty. In
`wfl-field-attr` and `wfl-field-style`, commas separate pairs, so a template there cannot contain
one.

**Formats** (`wfl-format`):

| Format                                         | Example                       |
| ---------------------------------------------- | ----------------------------- |
| `number`, `number:2`                           | `1,234.5`, `1,234.50`         |
| `currency:EUR`                                 | `€49.90`, `€50`               |
| `date`, `date:short`, `date:long`, `date:full` | `Mar 5, 2026`, `3/5/26`...    |
| `date:D MMMM YYYY`                             | `5 March 2026`                |
| `join: / `                                     | Separator for a list: `a / b` |

Date patterns use `YYYY YY MMMM MMM MM M DD D HH mm`. Dates are shown in UTC, so a date never
shifts by a day.

**Conditions** (`wfl-show-if`, `wfl-where`): `featured`, `!featured`, `category=shoes`,
`category!=shoes`, `category=shoes|bags`. Separate conditions with commas; all of them must be
true. Missing, empty, `0` and `false` count as false. With a list field, `tags=sale` is true if any
value matches.

**Repeating (`wfl-each`).** Put it on a wrapper with one example child, or on a nested Collection
List. The text goes into the child. For more control, use the field `value` inside it:
`wfl-field="value"` or `wfl-field-style="background-color:value"` (color swatches). The wrapper is
hidden when there are no values. The values are whatever the feed holds, so to show names rather
than slugs, add a second list to the feed (`wfl-ref="tag-names"` without `data-value`).

## Filters

Put controls inside `wfl-filters="products"` (a form or any element). Forms inside it, and forms
around its controls, are never sent.

### Filter controls

| Attribute                  | Placed on                 | Purpose                                                                                                  | Finsweet                                    |
| -------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `wfl-filter="category"`    | control, label or a group | Field to filter. On a group, it applies to every input and every `wfl-value` element inside              | `fs-list-field`                             |
| `wfl-value="shoes"`        | option                    | Value to match. Default: the input's own value (unless it is `on`), then the label text. `*` means "All" | `fs-list-value`                             |
| `wfl-match="all"`          | group or control          | Items must have **all** selected values. Default `any`. Different filters always combine with AND        | `fs-list-filtermatch`, `fs-list-fieldmatch` |
| `wfl-op`                   | group or control          | `eq` (default), `contains` (part of the text), `gte` (at least), `lte` (at most), `range`                | `fs-list-operator`                          |
| `wfl-type="number"`        | group or control          | Field type, same as in `wfl-types`                                                                       | -                                           |
| `wfl-single`               | group or button           | Buttons: only one can be active. Radios and selects always work this way                                 | -                                           |
| `wfl-default`              | option                    | Selected at first (for buttons). Inputs can use their normal "checked" or default value                  | -                                           |
| `wfl-option`               | wrapper around one option | Marks what counts as the option if it is not the label                                                   | -                                           |
| `wfl-option-label`         | text inside an option     | Marks the label text if the option contains other text                                                   | -                                           |
| `wfl-label="Shoes"`        | option or button          | Text for tags and `wfl-selected` if it differs from the visible label                                    | -                                           |
| `wfl-active-class="is-on"` | control or any wrapper    | Class for active options, sort buttons and the current page. Default `is-wfl-active`                     | `fs-list-activeclass`                       |

- `eq` ignores case and accents and matches the whole value (`men` does not find `women`). With a
  `list` field, the list must include the value. For a text box, use `wfl-op="contains"`.
- `range` options hold their bounds: `0-50`, `100-`, or `..` for dates and negative numbers
  (`2026-01-01..2026-06-30`).
- Use `gte` and `lte` on the same field for "from" and "to" controls.
- Numbers and dates are detected for `gte`, `lte`, `range` and sorting if every value fits. Set a
  type to be sure.

### Search and ranges

| Attribute                                 | Placed on                   | Purpose                                                                                |
| ----------------------------------------- | --------------------------- | -------------------------------------------------------------------------------------- |
| `wfl-search="name,description"`           | text input                  | Finds items that contain every word. Empty or `*` searches all text fields except URLs |
| `wfl-debounce="200"`                      | input or wrapper            | Milliseconds to wait after typing                                                      |
| `wfl-range="price"`                       | the inputs or their wrapper | Field for a min/max range (inclusive). Items without a value are left out              |
| `wfl-range-min`, `wfl-range-max`          | number, date or range input | The two ends; you can use just one. A slider at its end means "no limit"               |
| `wfl-range-auto`                          | input or wrapper            | Takes the input's `min` and `max` from the data                                        |
| `wfl-range-output="price:min"` (or `max`) | text                        | Shows the current bound. Accepts `wfl-format`                                          |

### Options and counts

| Attribute             | Placed on                | Purpose                                                                                                                        |
| --------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `wfl-options="size"`  | wrapper or select        | Creates one option per value found in the data. In a wrapper, the first child is the example option. Implies `wfl-filter`      |
| `wfl-option-template` | child of `wfl-options`   | The example option, if it is not the first child                                                                               |
| `wfl-facet-count`     | text inside an option    | Number of items with this option, given the **other** filters. With `wfl-match="all"`: the number left after adding the option |
| `wfl-hide-empty`      | option, group or wrapper | Hides options with 0 items, except selected ones. Also works on selects                                                        |
| `wfl-disable-empty`   | same                     | Disables them instead, and adds the class `is-wfl-disabled`                                                                    |

### Clear and sort

| Attribute                    | Placed on                   | Purpose                                                                                                                             | Finsweet                       |
| ---------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `wfl-clear`                  | button                      | Clears all filters, ranges and the search                                                                                           | `fs-list-element=clear`        |
| `wfl-clear="price"`          | button                      | Clears one field. `search` clears the search                                                                                        | same, with a field             |
| `wfl-sort-control`           | select                      | Sort menu. Option values look like `price:asc`; an empty value is the default sort                                                  | `fs-list-element=sort-trigger` |
| `wfl-sort-value="price:asc"` | button, radio or `<option>` | Sorts when chosen. Without a direction (`price`), a button reverses the order when pressed again and gets `wfl-sort-dir="asc/desc"` | -                              |
| `wfl-selected="category"`    | text                        | Shows the current choice, such as in a dropdown toggle. `sort` shows the sort label. Otherwise it keeps its original text           | -                              |

## Output

| Attribute                               | Purpose                                                                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `wfl-count`                             | A number: `results` (default), `total`, `shown`, `from`, `to`, `page`, `pages`, or `active` (active filters). Accepts `wfl-format`               |
| `wfl-empty`, `wfl-loading`, `wfl-error` | Shown when nothing matches, while loading, and when loading fails                                                                                |
| `wfl-visible="filtered"`                | Shown in any of the listed states: `loading`, `ready`, `error`, `empty`, `results`, `filtered`, `unfiltered` (for example, a "Clear all" button) |
| `wfl-display="flex"`                    | `display` value for elements hidden in the Designer, used when they are shown. Default `block`                                                   |
| `wfl-active-tags`                       | Wrapper for tags of the active filters. Hidden when there are none                                                                               |
| `wfl-tag-template`                      | Inside it: the example tag. Click a tag to remove that filter                                                                                    |
| `wfl-tag-label`                         | Inside the tag: the label. Needed if the tag contains anything else, such as an icon                                                             |
| `wfl-tag-field`                         | Inside the tag: the field name (needs `wfl-tag-label` too)                                                                                       |
| `wfl-tag-remove`                        | Inside the tag: only this part removes it                                                                                                        |

Hide `wfl-empty`, `wfl-error` and similar elements in the Designer (`display: none`) so they do not
flash before the script loads.

## Pagination

| Attribute                        | Placed on             | Purpose                                                                                                         |
| -------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------- |
| `wfl-more`                       | button                | `more` and `infinite` modes: shows the next batch. Hidden at the end. Keep it outside `wfl-pagination`          |
| `wfl-sentinel`                   | any element           | `infinite` mode: loads more when this becomes visible. Default: the last card                                   |
| `wfl-pagination`                 | wrapper               | `pages` mode: hidden if there is only one page                                                                  |
| `wfl-page-prev`, `wfl-page-next` | buttons               | Previous and next page                                                                                          |
| `wfl-page-numbers`               | wrapper               | Filled with page numbers                                                                                        |
| `wfl-page-number`                | child of it           | The example number. Default: its first child                                                                    |
| `wfl-page-label`                 | inside the number     | Where the number goes, if the button contains other elements                                                    |
| `wfl-page-dots`                  | child of it           | The example "..." between numbers                                                                               |
| `wfl-page-siblings="1"`          | `wfl-page-numbers`    | Numbers shown on each side of the current one                                                                   |
| `wfl-disabled-class="is-off"`    | button or any wrapper | Class for previous/next when there is nowhere to go. Default `is-wfl-disabled`                                  |
| `wfl-heading`                    | heading               | Gets keyboard focus after a page change. Default: the first card                                                |
| `wfl-scroll-anchor`              | any element           | Where to scroll after a page change. Default: the list. Use CSS `scroll-margin-top` to allow for a fixed navbar |

Webflow's own pagination is hidden once the list works, unless it contains `wfl-more` or
`wfl-page-*` elements. If loading fails, it keeps working.

## Styling hooks

- The list gets `wfl-state`, with one or more of the `wfl-visible` states. For example:
  `[wfl-state~="loading"] { opacity: 0.5 }`.
- While loading, the list and `wfl-filters` have `aria-busy="true"`.
- Active buttons have `aria-pressed="true"`; the current page has `aria-current="page"`.

## URL

`?category=shoes,bags&price=10-200&q=red&sort=price:asc&page=2`

- If a page has several lists, each parameter starts with the list name: `products.category=...`.
- Only values that differ from the defaults are written. Other parameters (`utm_*`) are kept.
- `gte` and `lte` filters use `price:gte` and `price:lte`. Fields called `q`, `sort` or `page` use
  `f:page`, and so on.
- Filter changes and page numbers add a step to the Back button. Typing and load more do not.

## JavaScript

```js
const list = window.wfl.get('products');
list.setFilter('category', ['shoes']);
list.setRange('price', { min: '10', max: '200' });
list.setSearch('red');
list.setSort('price:asc');
list.clear(); // or list.clear('category')
list.goTo(2);
await list.refresh(); // fetch the feed again, ignoring the cache

list.items; // all items
list.results; // items that match
list.state; // a copy of the current state

const off = list.on('render', ({ added, removed }) => {
  // For example: animate the added cards, or update a Swiper slider
});
off(); // stop listening
list.destroy(); // stop the list; its cards stay

await window.wfl.init(element); // start lists added to the page later
```

Events: `ready`, `change`, `render` and `error`. The list element also fires them as DOM events
that bubble. Use these if your code may run before the library has loaded:

```js
document.addEventListener('wfl:ready', (event) => {
  const list = event.detail.instance;
});
```

`setFilter` also works for fields without a control, but those are not restored from the URL.

## Debug mode

Add `?wfl-debug=1` to the URL, or run `localStorage.wflDebug = 1` in the console. The console then
shows timings and setup mistakes, such as `filter field "catgory" not found in items`.
