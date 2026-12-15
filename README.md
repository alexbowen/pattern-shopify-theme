# Pattern Records Shopify theme

Dawn-based theme for Pattern Records. The store's theme syncs from this repository through
Shopify's GitHub integration.

## Menus (Shopify admin only)

Menus aren't stored in the theme. Edit them in **Shopify admin > Online Store > Navigation**.

### Footer menu: suggested links

- Shop: `/collections/in-the-shop?sort_by=created-descending`
- Available to order: `/collections/available-to-order?sort_by=title-ascending`
- **Gift cards**: `/products/pattern-records-gift-card` (or pick the gift card product in the
  menu editor, so the link follows the product if its handle changes)
- Visit / contact: your contact page
- Shipping and returns: the shipping and refund policy pages

## Gift cards

- Product page: any product that is a gift card uses `sections/main-product.liquid` with the
  record parts left out (pills, tags, status marker, Audioly, postage rows, pickup, tax line).
  Wording: locales `pattern.gift_card.*` (Edit default theme content > Pattern > Gift card).
- Homepage band: `sections/pattern-gift-cards.liquid` (theme editor: show / hide, heading,
  text, product, button label, small image).
- Gift cards are left out of the homepage "Latest arrivals" / "Coming soon" views
  (`sections/pattern-new-in-views.liquid`) and never show a stock marker on cards.
