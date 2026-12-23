# Design overhaul: design

Asked for by the owner, Dec 23, 2026 ("full design and UI overhaul... look really good, flow really good, find and see content really easily").

- **Why:** the app worked, but every section had its own spacing, headings and tab style, everything sat in an outlined box, and nothing on the first screen said "start here".
- **What:** one shared look for every page, and a Watch page that opens with a pick instead of a grid.
- **Unchanged:** what each page does, the player, the queue, docking, the theme folder, the database.

## Approaches

1. **Rework the shared pieces, then fit each page to them (picked).** One tab bar, one row, one video card, one page heading. Fixes the "missing something" everywhere and keeps later pages in line.
2. Restyle colors and corners only. Quick, but the clutter and the finding problem stay.
3. A new layout from scratch. Throws away the Watch overhaul the owner had just approved.

## Decided

- **One bold moment:** the top pick is large and its own blurred picture lights the page behind it. Everything else is quiet: solid fills, few outlines.
- **Finding things:** search and the tab bar stay on screen while scrolling. Saved lists sit under Library in the left menu. Ctrl+K also searches YouTube.
- **Video cards:** buttons show on hover, and the three-dot menu holds every action by name. On touch, Save and the menu sit beside the title.
- **Sports, Paper, Reader, Games:** same tabs and headings. Paper's sections jump to their place, games show as posters, and feed problems are a footnote instead of a warning at the top.
- **Colors:** only role variables from `theme/`, so all 19 themes follow.
