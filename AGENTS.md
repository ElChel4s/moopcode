<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Sistema de Diseño Obligatorio (MoopCode Control Plane)

Toda interfaz futura en este proyecto **debe construirse exclusivamente** sobre la especificación oficial documentada en [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md) (**Edición Hueso Mineral, Porcelana Gris & Ciruela Borgoña**) y reutilizar los componentes base en `src/core/ui/`:

- **Superficies y fondos:** Usar `MineralWavesBackground` (`src/core/ui/atoms/MineralWavesBackground.tsx`) sobre `#E6E8E9` (`--bg-stone`) y envolver los bloques de contenido con `ArchitectPanel` (`src/core/ui/atoms/ArchitectPanel.tsx`).
- **Navegación y notificaciones:** Usar `RevolverNavbar` (`src/core/ui/organisms/RevolverNavbar.tsx`) en el cascarón administrativo y `ToastBanner` (`src/core/ui/molecules/ToastBanner.tsx`) para retroalimentación flotante.
- **Reglas estrictas de UI:**
  - Prohibido usar fondos negros, estética neón, cápsulas en mayúsculas tipo consola o barras `/` decorativas en etiquetas de navegación o badges.
  - Usar `Outfit` (`font-display`) para titulares y cifras principales, `DM Sans` para cuerpo y controles con `tabular-nums` en valores numéricos/monetarios/horarios, y reservar `JetBrains Mono` (`font-mono-tech`) exclusivamente para los nodos internos SVG del Astrolabio.
  - Usar bordes asimétricos (`26px 6px 26px 6px` en paneles y `rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm` en botones primarios) y Ciruela Borgoña (`#832158`) para acciones críticas.
