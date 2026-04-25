# 2048 clone (with persistent leaderboard)

## Local run

```bash
cd "/Users/jooyoonpark/play2048-clone"
npm install
npm start
```

Open:
- `http://127.0.0.1:5173`

Same Wi‑Fi friends can open:
- `http://<YOUR_LAN_IP>:5173` (the server prints `LAN: http://...`)

## Storage modes

- **Default (no DB)**: file-based leaderboard in `leaderboard.json` (not guaranteed persistent on cloud)
- **Production (persistent)**: Postgres when `DATABASE_URL` is set

## Deploy (public internet) — Render

Yes: once deployed, you get a **public URL**, and sharing that URL in KakaoTalk lets others play and submit scores.

### 1) Create a GitHub repo
Push the `play2048-clone/` folder to GitHub.

### 2) Create Postgres on Render
- Render Dashboard → New → **PostgreSQL**
- Create DB, then copy its **Internal Database URL** (or External, depending on your setup)

### 3) Create Web Service on Render
- New → **Web Service** → connect your GitHub repo
- Settings:
  - **Build Command**: `npm install`
  - **Start Command**: `npm start`
  - **Environment Variables**:
    - `DATABASE_URL`: (paste from Render Postgres)
    - `NODE_VERSION` (optional): `18` or `20`

Deploy, then share the resulting URL.

