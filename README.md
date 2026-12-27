# Kestrel FPV

A browser FPV drone simulator. Fly with your own transmitter, a console controller or the keyboard, alone or with up to three friends.

## Run it

Needs Node 20 or newer, and Chrome or Edge.

```
cd frontend
npm install
npm run build

cd ../backend
npm install
npm start
```

Open http://localhost:8787. The server hosts both the game and the multiplayer rooms.

For development, run `npm start` in `backend` and `npm run dev` in `frontend`.

## How it is built

- `frontend`: React and Vite. React draws every screen (`src/App.jsx`, `src/ui`). The simulator (`src/game/sim.js`, three.js) runs outside React so the frame loop never waits for a render. They meet in `src/ui/store.js`.
- `backend`: Node with `ws`. Rooms and flight data, in `server.js`.

## Where you can fly

- **Mussoorie:** the ridge from Happy Valley and the Library to Landour and Lal Tibba, with the Gun Hill ropeway. Pick **Winterline** for the dusk glow over the Doon valley.
- **Shimla:** the Ridge and Christ Church, Jakhoo and its Hanuman statue, Rashtrapati Niwas, and the Kalka toy train.
- **Rishikesh:** the Ganga between the hills, with Lakshman Jhula, the new glass bridge, Ram Jhula and Janki Setu, the Trayambakeshwar temple, Parmarth and Triveni ghats, and rafts on the current.
- **Raiwala:** the wide Ganga with its sandbars, the Song river bridges, the forest, and an express train through the junction.
- **The valley:** two race courses, a concrete works and a summit hut.

**Autumn** is the default light: low sun, warm haze and turned leaves. **C** switches to the **Cinematic** camera, which chases the drone with speed blur and a soft background (Medium graphics and up). The **Interceptor**, the **Freestyle quad** and the ducted **Cinewhoop** look different and fly the same.

**Calm cruise** on the home page turns off wind and crashes, smooths the camera, clears the display and plays soft music.

Each of these places is 5.2 km square. Terrain, roads, railway, tree cover, the rivers, the bridges' positions and lengths, and the position and size of the homes come from map and satellite data. Storeys, colours, roof types and window layouts are invented, and the landmarks are simplified models. Shop signs are made up.

## Connect a transmitter

1. Plug the radio in by USB and choose **USB Joystick (HID)** on its screen.
2. Click the page and move a stick.
3. Open **Settings > Transmitter**, press **Calibrate**, then assign an arm switch.

Calibration is stored in the browser, separately for each radio.

## On a phone or tablet

Open the site and tap. It fills the screen and turns sideways, and two thumb sticks appear: left to climb and turn, right to move. Connect a transmitter and they disappear.

- **iPhone:** Safari does not let websites turn the screen, so turn the phone yourself. For full screen, use **Share > Add to Home Screen** and open it from there.
- To try the phone controls on a computer, add `?touch` to the address.

## Fly with friends

One pilot presses **Fly with friends**, then **Make a room**. The others enter the five-character code or open the invite link. The host picks the location and starts races.

- **Same computer:** open http://localhost:8787 in two windows.
- **Different homes:** put it online, see below.
- **Same Wi-Fi:** use the network address the server prints. Some browsers only allow controllers on HTTPS or localhost pages. If a transmitter is not detected there, use an HTTPS address.

## Put it online: Vercel + Render

The game goes on Vercel and the room server on Render. Both read from the same GitHub repository, so push this folder to one first.

**1. Render (room server)**

1. Choose **New > Blueprint** and pick the repository. Render reads `render.yaml` and sets everything up.
2. It asks for `ALLOWED_ORIGINS`. Leave it empty for now.
3. When it is live, copy its address, for example `https://kestrel-fpv-server.onrender.com`. Opening that address with `/health` on the end should show `"ok":true`.

**2. Vercel (game)**

1. Choose **Add New > Project** and pick the same repository.
2. Set **Root Directory** to `frontend`.
3. Under **Environment Variables**, add `VITE_SERVER_URL` with the Render address.
4. Deploy. If you add or change the variable later, redeploy, because it is built into the site.

**3. Lock it down (optional)**

In Render, set `ALLOWED_ORIGINS` to your Vercel address, for example `https://kestrel.vercel.app`. Only that site can then open rooms. Separate several addresses with commas. `*` stands for part of a name, as in `https://kestrel-*.vercel.app`.

Render's free plan sleeps when nobody is using it, so the first room after a quiet spell can take about a minute. The game wakes it when you open **Fly with friends**. Rooms live in memory: run a single instance, and expect a restart to close open rooms.

## Follow a friend, and drone lights

In a room, press **Follow** and a friend's name, or **F**. Your drone flies itself behind theirs, along the path they took, until you move a stick. **L** changes the LED pattern: steady, pulse, strobe, chase, rainbow or off. At night a headlight comes on. Both are also under **Settings**.

## Admin panel

The game's site has a private page at `/admin`, for example `https://kestrelfpv.vercel.app/admin`. It shows who is playing now, open rooms with their pilots, what players suggested, and the history of visits, places and rooms. Sign in to the game with the admin account and **Admin panel** appears in the top bar. The room server's own address only redirects there.

The room server does the work, and `frontend/vercel.json` holds its address. If your site is not `https://kestrelfpv.vercel.app`, set `ADMIN_SITE` on the server.

It needs two environment variables on the server, and is switched off without the first:

- `ADMIN_EMAIL`: the one Google account that may open it. A Gmail address, or one on Google Workspace.
- `DATABASE_URL`: a Postgres address, for the history.

On your own computer, put them in `backend/.env`, one per line as `NAME=value`. Git ignores every env file. Restart the server after a change.

You sign in with Google, and stay signed in for 12 hours. Then you sign in again, even if the page was in use. No other account gets in, and there is no password. Changing `ADMIN_EMAIL` ends the old account's session.

The address you open it at must be listed under **Authorised JavaScript origins** for the Google client ID. For your own computer, list `http://localhost` and `http://localhost:8787`.

## Sign in with Google

Optional for players. Signed in, their name, controls, tuning and best laps follow them to other devices. The server checks Google's signature itself (`backend/account.js`) and stores Google's account number, the pilot name and the game settings, not the email address. Players can delete their account from the same page. Without a database, accounts last until the server restarts.

The Google client ID is in `backend/account.js` and `frontend/src/net/account.js`. To use another, set `GOOGLE_CLIENT_ID` on the server and `VITE_GOOGLE_CLIENT_ID` for the site. Every address the game runs at must be listed under **Authorised JavaScript origins** in the Google Cloud console.

## Suggestions

After a player's first flight, a small window asks for an idea, a new map or a problem. It comes up once per browser, and **Feedback** in the menu opens it at any time. Messages appear under **Suggestions** in the admin panel, with the pilot name, place and kind of device. Without a database, the latest 200 are kept until the server restarts.

## Changing the world

`frontend/public/terrain.bin` holds the eroded mountains. After editing the shape in `src/world/terrain.js`, run `node tools/bake-terrain.mjs` in `frontend`. `tools/make_textures.py` rebuilds the surface textures.

The skies in `public/sky` are rendered ahead of time. To change them, run `npm run dev`, open `/tools/bake-clouds.html`, and save each image under its preset name, such as `golden.webp`.

The towns in `public/maps` are baked from open map data by `tools/bake-town.py`. Its first lines say how to run it. Homes, streets and landmarks are assembled in `src/world/town.js`.

## Credits

- Roads, railway, places and Shimla buildings: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
- Other buildings: [Microsoft Global ML Building Footprints](https://github.com/microsoft/GlobalMLBuildingFootprints), ODbL.
- Raiwala buildings: [Google Open Buildings](https://sites.research.google/gr/open-buildings/), Microsoft and OpenStreetMap outlines, combined by [VIDA](https://source.coop/vida/google-microsoft-osm-open-buildings), ODbL.
- Raiwala rivers and ground colour: contains modified Copernicus Sentinel data 2026.
- Land cover: © ESA WorldCover project 2021, contains modified Copernicus Sentinel data, CC BY 4.0.
- Elevation: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS.

The credit players see is at the bottom of **Settings**, under **Map credits**. Keep it somewhere in the game: the licences require it.

Trees are scans too: `tools/bake-trees.html` turns the Poly Haven models `fir_sapling_medium`, `island_tree_01` and `tree_small_02` into the light versions in `public/trees`.

Surface and plant scans are by [Poly Haven](https://polyhaven.com), released under CC0.

## Tests

`npm test` in `frontend` covers physics, courses, the towns, input, frame pacing and network playback. `npm test` in `backend` covers rooms.
