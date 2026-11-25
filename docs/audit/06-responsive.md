# Responsive design audit

Date: 2026-11-25. Viewport checks in a browser were not run. Result for every width below is BLOCKED for visual confirmation. The stylesheet rules that apply at those widths were read.

| Width | What the stylesheet does | Visual result |
| --- | --- | --- |
| 320, 360, 375, 390, 414 | Sidebar is off-canvas. Grids are one column. Detail lists and master rows stack at 560px and below. Tables scroll inside `.tbl-wrap` | BLOCKED |
| 768 | Same mobile shell, because the drawer breakpoint is 760px. Forms are one column from 900px | BLOCKED |
| 1024 | Sidebar is the desktop column. `.g4` is two columns. `.g-main` is one column | BLOCKED |
| 1280, 1440, 1920 | Full sidebar, four-column KPIs, two-column main splits | BLOCKED |

Rules that protect the page from horizontal scroll:

- The shell grid is `220px minmax(0, 1fr)`, and the content area has `min-width: 0`.
- Under 760px the shell is one column and the sidebar is a drawer with a backdrop.
- Tables scroll inside their own wrapper. The first column sticks on viewports under 1100px.
- Kanban and stage tracks scroll inside their own tracks. That scroll is intentional.

A browser pass at the ten widths is still required before this audit can say the layouts pass.
