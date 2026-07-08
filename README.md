# SolQuote — Frontend

The web app for **SolQuote**, an AI-assisted rooftop solar quotation system. Built with
**React 19 + TypeScript + Vite**.

It walks a user from an address (or an uploaded drawing) through a reviewable roof model — a
pan/zoom map over real aerial imagery, draggable roof faces, editable obstructions, a two-click
scale calibration for drawings — to a confirmed model, a panel layout, and a quote. Nothing is
priced until the user confirms every roof face.

The backend is a separate repository: **[SolQuote/backend](../backend)**. This app talks to it
over `/api` (proxied to `http://localhost:8000` in development — see `vite.config.ts`).

## Run it

```bash
npm install
npm run dev        # → http://localhost:5173
```

Start the backend first (see the backend repo) so `/api` calls resolve. The dev server proxies
`/api` to `http://localhost:8000`.

## Build

```bash
npm run build      # type-checks (tsc) then builds to dist/
npm run preview    # serve the production build
```

## Configuration

No environment variables are required — the API base is the `/api` proxy configured in
`vite.config.ts`. If you later add any `VITE_`-prefixed variables, copy them into a local
`.env` (which is gitignored).
