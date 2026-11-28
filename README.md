# Dreamy DHub

Dreamy DHub is a social-media link downloader with a browser UI and a Node.js download server.

## Netlify deployment (UI)

**Important:** Netlify can host the frontend, but it cannot run this project's full downloader backend as a normal static site. The backend depends on `yt-dlp`, `ffmpeg`, long-running child processes, a persistent download directory, a job queue, and Socket.IO. Netlify Functions are not a suitable replacement for that workload or persistent file storage.

Deploy the UI to Netlify and run the backend on a separate Node.js host or your own server:

1. Push this project to GitHub.
2. In Netlify, choose **Add new site → Import an existing project** and select the repository.
3. Set the publish directory to `public`. The included `netlify.toml` already does this; no build command is needed.
4. Deploy the site.
5. Host the backend (the project root, including `server.js` and `src/`) on a persistent Node.js machine with Node.js 20+, `yt-dlp`, and `ffmpeg` installed.
6. Set `CORS_ORIGINS` on the backend to the exact Netlify site origin, for example `https://your-site.netlify.app` (comma-separate additional trusted origins).
7. In `public/netlify-config.js`, set `window.DHUB_API_BASE` to the backend's public HTTPS origin, for example:

   ```js
   window.DHUB_API_BASE = 'https://your-dhub-backend.example.com';
   ```

8. Commit and push that change. Netlify will redeploy the UI.

The UI uses Socket.IO when available and polls the backend for job history as a fallback. Download links are directed to the backend host.

## Run locally / LAN

Requirements: Node.js 20+, `yt-dlp` on PATH, and `ffmpeg` on PATH (recommended).

```bash
npm install
npm start
```

Open `http://localhost:3001`. For LAN access, use the Wi-Fi/LAN address printed by the server. Set `PORT` to change the port. If you run the backend locally while the UI is on Netlify, the backend must be reachable over HTTPS from the public internet; a private `localhost` or LAN address will not work for Netlify visitors.

## Install yt-dlp and ffmpeg

| OS | Commands |
|---|---|
| Windows | `winget install yt-dlp.yt-dlp` and `winget install Gyan.FFmpeg` |
| macOS | `brew install yt-dlp ffmpeg` |
| Ubuntu/Debian | `sudo apt install ffmpeg` and install yt-dlp using its official release or Python package |

If yt-dlp is not on PATH, set `YTDLP_PATH` to its full executable path.

## Project structure

- `server.js` — Express API and Socket.IO server
- `src/ytdlp.js` — yt-dlp integration and format selection
- `src/queue.js` — download queue and local history persistence
- `src/platforms.js` — supported URL validation
- `public/` — static web interface deployed to Netlify
- `downloads/` — downloaded media (local backend storage)
- `data/history.json` — local backend history

## API

| Route | Purpose |
|---|---|
| `POST /api/info` `{url}` | Validate link and return media metadata/formats |
| `POST /api/download` `{url, mode, quality, title, thumbnail}` | Queue a download |
| `GET /api/jobs` / `DELETE /api/jobs/:id` | List or remove completed/failed jobs |
| `GET /files/:name` | Download a saved file from the backend |
| `GET /api/status` | Backend tool status |

Only download content you own or have permission to save. Respect platform terms and copyright law. The backend has no user authentication by default; protect it with an access-control layer or restrict it to trusted users before exposing it publicly.
