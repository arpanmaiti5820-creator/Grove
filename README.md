# Grove

A responsive social network built with HTML, CSS, browser JavaScript, Node.js, Express, MongoDB and Socket.IO. The server serves the frontend, API and authenticated uploads from one origin.

## Run locally

1. Install Node.js 22.14+ (Node 24 recommended) and start MongoDB. If you use Docker Desktop, run `docker compose up -d mongo` here instead of installing MongoDB. If you use Atlas, set `MONGODB_URI` in the included `.env` to your connection string with a database name and grant the database user read/write access.
2. Open a terminal in the extracted **grove** folder containing `package.json`.
3. Install the pinned dependencies and run the demo.

```sh
npm ci
npm run demo
```

Open **http://localhost:3000** and click **Explore demo feed**. The demo button signs in as Alex Morgan. Explore the sample feed, change the theme with the moon or sun icon, and open the account menu to edit your profile. Use the server URL exactly as configured in `APP_URL`. Opening the HTML directly or through Live Server will bypass the API.

### Start with an empty network

Stop the demo with Ctrl+C. Run the following commands separately.

```sh
npm run secret
```

Copy the generated random value into `JWT_SECRET` in `.env`, then run the app.

```sh
npm start
```

Choose **Create an account**. For a live demonstration, register a second user in a private browser window, search for the first username, send a friend request and accept it from the other window. Try a Friends-only photo post, a like, a comment and a direct message. Watch both windows update.

- `npm run dev` runs the normal app with Node's file watcher.
- `npm run demo` uses a separate database with a `_demo` suffix and its own upload folder. With Atlas, the database account also needs access to that database. Demo data persists between restarts. Use the demo locally only.
- The default URI is `mongodb://127.0.0.1:27017/grove`. No Google account or email provider is required to try local registration.
- A blank JWT secret creates a temporary development key. Restarting invalidates existing logins. Set a persistent secret before normal use.
- If a file browser hides dotfiles, enable hidden files. An identical blank `.env.example` is included. Do not commit your filled `.env` or share it in a ZIP.

## Connect Google sign-in

1. In Google Cloud, configure the OAuth consent screen and create OAuth credentials for a **Web application**. Add test users if your app is in testing.
2. Register the exact redirect URI `http://localhost:3000/api/auth/google/callback`.
3. Fill in `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI`. Restart Node and click **Continue with Google**.
4. For deployment, change `APP_URL` to your HTTPS origin and update the callback in both Google Cloud and the environment. The server checks OAuth state and verifies the Google ID token. A matching email already registered by password keeps its original sign-in method. Accounts do not merge automatically.

[Google OpenID Connect setup](https://developers.google.com/identity/openid-connect/openid-connect)

## Connect password reset email

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM` to your provider's values. Use a sender approved by the provider. For STARTTLS on port 587 use `SMTP_SECURE=false`. For implicit TLS on port 465 use `true`. Quote values containing a # character.

Restart Node and select **Forgot password?** on the sign-in screen. With no SMTP host in development, a reset link for a registered password account appears in the server terminal. Treat this link as sensitive. The app stores a digest of each single-use token, expires it after `RESET_MINUTES` (default 20), and revokes previous sessions when the password changes. Google-only users recover access through Google.

## What is included

| Area | Features |
| --- | --- |
| Identity | Email and password, Google OAuth, bcrypt password hashing, JWT in an HTTP-only cookie, server-side session revocation and sign-out |
| Profiles | Profile and cover photos, bio, location, username, member search and friend requests |
| Feed | Latest or friends filter, text, photos, videos, feelings, hashtags, post editing and deletion, likes, comments, bookmarks and share links |
| Stories | Photo and video posts with captions, audience selection, owner deletion and 24-hour expiry |
| Privacy | Everyone, Friends or Only me for posts and stories. Separate settings for bio and location, requests, messages and default audience |
| Live updates | Socket.IO over WebSockets with polling fallback, notifications, unread counters, direct messages and read receipts |
| Discovery | People suggestions, search and popular hashtags calculated from up to 100 recent visible posts |
| Interface | Responsive navigation, local fonts, light/dark mode remembered in the browser and reduced-motion support |

**Everyone** means signed-in members. A copied link keeps the post's access rules. Names, handles and profile photos are visible to members. Changing the default audience does not modify old posts. Open an existing post's menu to change its audience. Removing a friend restricts future friends-only access. Previously exchanged messages remain in each participant's history.

Images may be JPEG, PNG, WebP or GIF. Videos may be MP4 or WebM. Browser codec support varies. Each post or story accepts one attachment up to `MAX_UPLOAD_MB` (default 25). Files go under `UPLOAD_DIR`. Keep that folder outside `public` and back it up together with MongoDB. Expired stories disappear from new queries at expiry. Cleanup removes their files periodically.

## Project map

- `public/index.html`, `style.css`, `theme.js` and `app.js` implement the browser interface.
- `src/server.js` starts Express, serves assets and handles Socket.IO connections.
- `src/config.js` loads environment values and defines database collections and indexes.
- `src/auth.js` handles credentials, OAuth, sessions and password recovery.
- `src/social.js` handles posts, relationships, files, messages and privacy checks.
- `src/seed.js` creates sample data only in demo mode.
- `test/integration.test.js` exercises the API and WebSocket updates.

## Tests and deployment notes

Run `npm test` with local MongoDB listening on 127.0.0.1 port 27017 and port 31983 free. The suite starts a separate server, uses a randomly named local test database and temporary upload directory, and deletes them when finished. It does not use your Atlas URI. Google and live SMTP credentials are excluded from the tests.

This project is designed for a small community on a single Node server. It loads the member directory into the browser, shows up to 200 posts per feed and the most recent 150 messages per conversation, and keeps files on local disk. A public service will need pagination at scale, moderation and abuse controls, storage quotas, backups and a deployment security review.

For deployment, use `NODE_ENV=production`, a stable strong JWT key, HTTPS, authenticated MongoDB, persistent uploads and configured SMTP. Set `HOST` and `PORT` to match your server. Put Node behind an HTTPS reverse proxy with WebSocket forwarding, and set `TRUST_PROXY_HOPS` only to match your trusted proxy path. Keep demo mode disabled. The optional Docker Compose database is for local development only. Restart after environment changes.

If sign-in reports an origin mismatch, check that the browser's scheme, hostname and port match `APP_URL`. For database startup failures, verify the running MongoDB service or Atlas network access, credentials and database name.

## Assets

Sample names and social activity are fictional. The demo uses photographs from Unsplash. See [photo sources](PHOTOS.md). Inter and Manrope are served locally through Fontsource. Outline icons come from Lucide.
