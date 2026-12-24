# Teacher Money — Renderer (Frontend)

Standalone React + TypeScript + Tailwind CSS frontend for **تيتشر موني (Teacher Money)**, kept fully separate from the backend (`src/main`, `src/preload`, `src/shared`).

## Quick Start

```bash
cd renderer
npm install
npm run dev        # Starts Vite dev server on http://127.0.0.1:5173
```

## Production Build

```bash
cd renderer
npm run build      # Typechecks and builds to ../dist-renderer/
```

## Connecting to Electron

- **Development:** Set `VITE_DEV_SERVER_URL=http://127.0.0.1:5173` when launching Electron.
- **Production:** Load `dist-renderer/index.html` from `src/main/main.ts`.
- **Browser Preview:** Opening the built UI directly in a browser (when `window.api` is absent) automatically runs in safe in-memory demo mode.
