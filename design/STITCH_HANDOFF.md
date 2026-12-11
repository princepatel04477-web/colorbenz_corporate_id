# Colorbenz ID Cards — Stitch Design Handoff

## Stitch References
- **Project**: `projects/5308432535784825295` (*Colorbenz ID Cards*)
- **Design System**: `assets/4461337951715685720` (*Colorbenz Print Production System*)
- **Screens Generated**:
  1. **Company Admin / Employees** (`DESKTOP`, 1440px / 1024px): `projects/5308432535784825295/screens/0eccf398eb9348e1a41f32587204b863`
  2. **Platform Admin / Template Editor** (`DESKTOP`, 1440px / 1024px): `projects/5308432535784825295/screens/869f90c2a9ea474b9cae0e3411fefaee`
  3. **Employee / Private Invite Flow** (`MOBILE`, 390px): `projects/5308432535784825295/screens/1145993d46fa49da816b5f221483b982`
  4. **Company Admin / Print Queue** (`DESKTOP`, 1440px): `projects/5308432535784825295/screens/2a17b824e4f742a59d725492df4819d0`

> Note: `download_file` timed out on the Stitch MCP server during export, so the visual & token specification below is anchored to the created Stitch Design System (`assets/4461337951715685720`) and the generated screen prompts.

## Shared Design Tokens
- **Surfaces**: Warm paper `#F6F5F1` (`--bg-paper`), White work area `#FFFFFF` (`--bg-surface`), Neutral artboard `#ECEEEB` (`--bg-artboard`)
- **Text**: Charcoal `#1B201C` (`--text-primary`), Muted secondary `#545C56` (`--text-secondary`)
- **Borders**: Subtle 1px divider `#D8DED7` (`--border-subtle`)
- **Primary Action / Selected**: Deep green `#23563F` (`--accent-primary`), hover `#1B4432` (`--accent-primary-hover`)
- **Semantic Statuses**:
  - `review` / `in_review`: bg `#FEF3C7`, border `#F59E0B`, text `#92400E`
  - `correction` / `action_required`: bg `#FEE2E2`, border `#EF4444`, text `#991B1B`
  - `ready` / `approved`: bg `#DCFCE7`, border `#22C55E`, text `#166534`
  - `draft` / `pending` / `invited`: bg `#ECEEEB`, border `#D8DED7`, text `#545C56`
- **Typography**: `Inter` (UI: 28–32px page titles, 14–16px UI text, `tabular-nums` in tables), `IBM Plex Mono` (Staff IDs, `mm` dimensions, coordinates)
- **Spacing & Radii**: 4px spacing scale, 6–8px control radii (`rounded-md` / `rounded-lg`), thin 1px borders; reserve shadows for menus/dialogs only.

## Reusable Component Contracts
1. **AppShell**: Responsive navigation rail on desktop (`>=1024px`) + compact mobile drawer/header on `<1024px`. Shows Colorbenz platform switcher for platform admins and organization identity for company admins.
2. **DataTable**: Horizontal scroll container at `1024px` with sticky primary column, `tabular-nums`, keyboard-focusable rows, empty/loading/error states.
3. **StatusBadge**: Semantic pill with icon/dot + readable text label (never color-only).
4. **FormField**: Accessible label, helper/lock badge, inline validation error, `44px` minimum touch target on mobile.
5. **SidePanel**: Slide-over or right-docked detail panel for employee invite actions, submission history, correction reasons, and card previews.
6. **CardPreview**: Exact CR80 aspect-ratio (`85.6 / 53.98`) preview container.
