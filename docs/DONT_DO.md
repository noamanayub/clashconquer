# Project Rules (Do Not Do)

Every contribution to **Clash & Conquer** must follow these non-negotiable standards.

## 1. Typography and Text Hygiene

- **No Em Dashes or En Dashes**: Do not use em dashes or en dashes in UI copy, documentation, comments, or commit messages. Use commas, colons, periods, or parentheses instead.
- **No Decorative Text Symbols**: Do not place Unicode dots, circles, bullets, or decorative line characters next to text or headings. Use CSS layout, spacing, and borders.
- **No Hidden Unicode Watermarks**: Never insert zero-width characters, soft hyphens, non-breaking exotic spaces, or smart/curly quotes in code or docs.

## 2. UI, Icons, and Styling

- **Vector Icons Only**: Never use emoji characters as UI icons, badges, or status indicators. Use `lucide-react` outline icons or clean inline SVGs.
- **No Side Accent Lines**: Do not add colored vertical side bars (`border-l-4`, `border-r-4`, or side stripe bars) on cards, alerts, or containers.
- **Accessible Controls**: Keep `:focus-visible` outlines clear and respect `prefers-reduced-motion`.

## 3. Gameplay, Server Authority, and Security

- **Never Trust Client Claims**: All combat damage, hit validation, stamina/HP changes, inventory moves, crafting, and economy rewards must be validated authoritatively by `apps/server`.
- **Keep Shared Data Authoritative**: World obstacles, buildings, and item definitions in `packages/shared` must stay synchronized between client rendering and server physics.
- **Zero Vulnerable Dependencies**: Do not introduce deprecated packages or dependencies with high/critical CVEs (`npm audit`).
- **No Secrets in Commits**: Never commit `.env`, `.local/`, tokens, or private keys.

## 4. Git and Pull Request Discipline

- **One Feature Per Pull Request**: Create a separate branch (`feat/...` or `fix/...`) and a separate Pull Request for each individual feature or bug fix. Never bundle unrelated changes together.
- **Verify Before Pushing**: Always run `npm run lint`, `npm run typecheck`, and `npm run check` locally before opening a Pull Request.
