# Moving from Finsweet Attributes

This maps Finsweet Attributes v2 (List Load, Filter and Sort) to `wfl`. The names were checked
against Finsweet's pages for [filter](https://finsweet.com/attributes/list-filter),
[load](https://finsweet.com/attributes/list-load) and
[sort](https://finsweet.com/attributes/list-sort) on 2026-11-30. Items marked † were only seen in a
summary of those pages, so check them before relying on them. The map does not cover v1
(`fs-cmsfilter-*` and similar).

## What works differently

1. **A feed page holds the data.** Finsweet loads the full cards from the other pages of the list.
   `wfl` loads a light feed page and copies your first card, so **every changing part of the card
   needs a `wfl-field...` attribute**. Lists that fit on one page (up to 100 items) do not need a
   feed.
2. **Filtering uses item fields**, not the text in the card. In Finsweet, `fs-list-field` goes on
   both the input and the card element. Here, `wfl-filter` on the input names a feed field.
3. **Exact match is the default.** Finsweet's default operator is `contain`†. Add
   `wfl-op="contains"` where you need to match part of a text.
4. **The URL is updated by default**, with different parameters. Old filtered links will not
   restore their filters.
5. **Never load both on one page.** Remove the Finsweet List scripts from pages that use `wfl`.

## Steps

1. Duplicate the page in Webflow and work on the copy.
2. Create the feed page ([setup guide](setup-guide.md), step 2), or skip it for a list of up to
   100 items.
3. Replace the attributes using the tables below, and remove every `fs-list-*` attribute.
4. Add `wfl-field...` attributes to the card and `data-id` to the Collection Item.
5. Remove the Finsweet script from the page, publish to staging, and check it with `?wfl-debug=1`.
6. Compare both pages: number of results, each filter, sorting, load more, and the Back button.

## List and loading

| Finsweet                                    | `wfl`                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------ |
| `fs-list-element="list"`                    | `wfl-list="products"`                                                          |
| `fs-list-instance="products"` on a wrapper  | The name in `wfl-list`, plus `wfl-for="products"` on the wrapper               |
| `fs-list-load="more"`, `infinite`, `all`    | `wfl-mode`, same values                                                        |
| `fs-list-load="pagination"`                 | `wfl-mode="pages"`                                                             |
| `fs-list-itemsperpage`, `fs-list-loadcount` | `wfl-page-size`                                                                |
| Webflow's Next button as "load more"        | `wfl-more` on it, or on any other button                                       |
| `fs-list-element="page-button"`             | `wfl-page-number` inside `wfl-page-numbers`                                    |
| `fs-list-element="page-dots"`               | `wfl-page-dots`                                                                |
| `fs-list-pagesiblings`†                     | `wfl-page-siblings`                                                            |
| `fs-list-threshold`                         | `wfl-infinite-margin` (pixels; the meaning is different)                       |
| `fs-list-element="loader"`                  | `wfl-loading`                                                                  |
| `fs-list-element="scroll-anchor"`           | `wfl-scroll-anchor` (page changes only)                                        |
| `fs-list-showquery="true"`                  | On by default; `wfl-url="false"` turns it off                                  |
| `fs-list-cache="false"`                     | `wfl-cache="false"`                                                            |
| `fs-list-resetix="true"`                    | On by default; `wfl-reinit="none"` turns it off                                |
| Combining several lists into one            | Several feeds in `wfl-feed`, or several Collection Lists inside one `wfl-list` |

## Filters

| Finsweet                                          | `wfl`                                                      |
| ------------------------------------------------- | ---------------------------------------------------------- |
| `fs-list-element="filters"` on the form           | `wfl-filters="products"` on the form or any wrapper        |
| `fs-list-field="category"` on an input            | `wfl-filter="category"` on the input, its label or a group |
| `fs-list-field="category"` in the card            | `data-category` on the feed item                           |
| `fs-list-field="name, text"` or `*` on a search   | `wfl-search="name, text"` or `*`                           |
| `fs-list-value="shoes"`                           | `wfl-value="shoes"`                                        |
| `fs-list-value=""` ("All")                        | `wfl-value="*"` (or empty)                                 |
| `fs-list-filtermatch="and"`, `fs-list-fieldmatch` | `wfl-match="all"` (one setting; test multi-value fields)   |
| `fs-list-operator="contain"`†                     | `wfl-op="contains"`                                        |
| `fs-list-operator="equal"`†                       | Default                                                    |
| `fs-list-operator="greater-equal"`, `less-equal`† | `wfl-op="gte"`, `wfl-op="lte"`                             |
| `fs-list-fieldtype="number"`, `date`              | `wfl-type`, or `wfl-types` on the list                     |
| `fs-list-activeclass`                             | `wfl-active-class`                                         |
| `fs-list-debounce`                                | `wfl-debounce` (on an input or a wrapper)                  |
| `fs-list-element="clear"`                         | `wfl-clear`                                                |
| `clear` plus `fs-list-field="category"`           | `wfl-clear="category"`                                     |
| `fs-list-element="facet-count"`                   | `wfl-facet-count`                                          |
| `fs-list-emptyfacet="hide"`†                      | `wfl-hide-empty` (or `wfl-disable-empty`)                  |

## Sorting

| Finsweet                                       | `wfl`                                                    |
| ---------------------------------------------- | -------------------------------------------------------- |
| `fs-list-element="sort-trigger"` on a select   | `wfl-sort-control`                                       |
| Option value `price-asc`                       | `price:asc`                                              |
| Dropdown link with `fs-list-field="price-asc"` | `wfl-sort-value="price:asc"`                             |
| Button with `sort-trigger` and `fs-list-field` | `wfl-sort-value="price"` (press again to reverse)        |
| `fs-list-ascclass`, `fs-list-descclass`        | Style `[wfl-sort-dir="asc"]` and `[wfl-sort-dir="desc"]` |
| `fs-list-element="dropdown-label"`             | `wfl-selected="sort"`                                    |

## Output

| Finsweet                                                  | `wfl`                                              |
| --------------------------------------------------------- | -------------------------------------------------- |
| `results-count`, `items-count`                            | `wfl-count="results"`, `wfl-count="total"`         |
| `visible-count`, `visible-count-from`, `visible-count-to` | `wfl-count="shown"`, `"from"`, `"to"`              |
| `empty`                                                   | `wfl-empty`                                        |
| `initial`                                                 | `wfl-visible="unfiltered"`                         |
| `tag`                                                     | `wfl-tag-template` inside `wfl-active-tags`        |
| `tag-value`, `tag-field`, `tag-remove`                    | `wfl-tag-label`, `wfl-tag-field`, `wfl-tag-remove` |

The names in the left column are values of `fs-list-element`.

## Not available in `wfl`

Condition groups (custom OR logic between different fields), negative operators for user filters
(`wfl-where` supports `!=`), fuzzy search, highlighting, stagger and sorting animations (use the
`render` event), and operators shown in tags.
