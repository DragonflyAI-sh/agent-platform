# Default persona

The platform's neutral identity, used when it runs as itself. An instance repo replaces this whole directory with its own
(see "Instances" in the top-level README). Files: `persona.json` (name, expansion, owner, zone, port, ingressPort, url,
themeColor), `personality.md` (identity and voice; without it the model is told "You are <name>, <owner>'s personal
assistant."), `avatar.png` (without it `src/web/avatar.png` is served) and `theme.css` (CSS custom properties over the base
palette in `src/web/index.html`).
