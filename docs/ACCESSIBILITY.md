# Accessibility and contrast

Remona's marketing site and dashboard include accessibility foundations and a browser test that audits them.

## Landmarks and skipping

- The marketing site renders a **Skip to content** link as the first focusable element, then `<main id="main-content" tabIndex={-1}>`. The primary nav has `aria-label="Main navigation"`.
- The dashboard renders a **Skip to content** link targeting `<main id="dash-main">`, with `aria-label="Dashboard sidebar"` on the sidebar and `aria-label="Dashboard sections"` on the nav.
- Skip links become visible on focus and use a high-contrast dark chip with a lime focus ring.

## Focus visibility

- A low-specificity global `:focus-visible` rule gives links, buttons, inputs, selects, textareas and summaries a 3px outline with offset.
- On dark surfaces (site hero browser frame, footer, live mode card) the outline switches to lime.
- Existing widget hotspot styles keep their dedicated focus treatment via specificity.
- The command palette uses a modal dialog, listbox/options semantics, arrow-key navigation and Escape/backdrop close.

## Contrast

- Site/dashboard muted tokens were checked against their backgrounds: `--s-muted` (`#5f616b`), dashboard `--muted` (`#5b6474`), widget light `--od-muted` (`#5b6474`), site placeholder color (`#6b6d78`) and footer text opacities were raised.
- Site hero browser URL, hero preview switch, session-card labels, pricing period/description on the featured (dark) plan and footer titles/links/bottom text were adjusted to pass 4.5:1.
- `tests/accessibility.test.mjs` computes effective background (compositing translucent layers), relative luminance and contrast ratios for representative selectors on the home, pricing and admin pages.

## Reduced motion

`@media (prefers-reduced-motion: reduce)` sets animation/transition durations to near-zero, limits iterations to one and disables smooth scrolling for site and app surfaces, including the pulsing live dots and card hover transforms.

## Tests

`tests/accessibility.test.mjs` (Playwright) verifies:

- site and dashboard skip links are first in tab order, visible on focus and have a visible focus ring;
- `<main>` landmarks and nav/sidebar labels exist;
- dashboard nav buttons get a visible focus ring on keyboard focus;
- contrast ratios are >= 4.5 for sampled site, pricing and admin text;
- reduced-motion emulation effectively disables animations and smooth scrolling;
- no page errors and no horizontal overflow on the audited pages.

The widget already exposes `aria-label` on microphone, send, type, mute, end-call, language, rating and email controls; hotspot focus styling is covered by existing widget/mapped tests.
