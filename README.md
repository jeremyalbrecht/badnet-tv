# Écran de salle

Hall display for Badnet tournaments, in Augny Badminton colours. It is a single
static page: the TV connects directly to the ScorBad Socket.IO feed, with no server.

![Hall screen during a tournament](docs/ecran-classique.png)

| Christmas theme | Start screen |
|---|---|
| ![Hall screen in the Christmas theme](docs/ecran-noel.png) | ![Start screen](docs/demarrage.png) |

Screenshots come from the dev preview, with invented player names.

## Use

    npm install
    npm run dev        # http://localhost:5173
    npm test
    npm run build      # writes dist/, the only folder to host

Enter the tournament number or Badnet link, the number of courts and the theme,
then press Démarrer. Settings survive a reload. Move the mouse or press Échap to
change them. A bookmark also works:

    ?event=51180&terrains=5&theme=auto

The feed only sends changes, so the upcoming list starts empty. To fill it from the
start, open the organiser's Déroulement page on Badnet, select all, copy, and paste it
into the start screen before pressing Démarrer. Badnet shows about seven time slots at
once: later ones can be pasted below the first. A new paste replaces the list.

Themes are `auto` (Christmas from 1 December to 6 January), `classique` and `noel`.

## Develop

| File | Role |
|---|---|
| `index.html`, `src/style.css` | Markup and styles |
| `src/main.js` | Entry point |
| `src/screen.js` | Display, driven only through the object `createScreen` returns |
| `src/feed.js` | Feed connection and match tracking, testable in Node |
| `src/start.js` | Start screen and settings |
| `src/preview.js` | Simulated tournament, dev server only, never in `dist/` |

`preview/data.json` holds real player names and stays out of git. With it, the dev
server plays a simulated tournament at `/?apercu`, plus these shortcuts:
`#noel`, `#classique`, `#coupure`, `#avant`, `#fin`, `#vide`, `#forfait`, `#rafale`.

## Feed

`socket.scorbad.fr` is undocumented and can change without notice.

- It accepts connections from any origin, over WebSocket with `EIO=3`.
- `fin` gives the winner and final score, including for results entered at the GEO.
  An abandon ends the score with `ab` (`15-12 8-3 ab`). Walkovers never reach a court.
- `delmatch` comes just before `fin`, usually within 3 s but sometimes up to 30 s.
  The next match can take the court first: a late `fin` still celebrates, and goes
  back on its court only if the court is free.
- It sends changes, not a full state. A screen opened mid-tournament catches up on
  courts, but rebuilds the upcoming list only as rows arrive.
- Few organisers use its assembly point call (`match-prepa` rows, `annonce.isprepa`),
  so `Prochains matchs` is built from organiser rows and `event_nextmatchnum`, and it
  can be sparse.
- Courts with a name instead of a number, or above the configured count, are ignored.

## Data source API

The object returned by `createScreen`:

| Call | Use |
|---|---|
| `heartbeat()` | On any traffic. It keeps `En direct` on. |
| `setHeader({ title, drift })` | Tournament name and schedule drift |
| `setPhase("before" \| "live" \| "after")` | Wording of the empty band |
| `setCourt(no, match \| null)` | `match`: `{ num, draw, round, dur, a, b, sets }`; `a` and `b` are lists of `{ n, i }` |
| `setScore(no, sets, side)` | Live score; `side` 0 or 1 flips the cell, null redraws |
| `endMatch(no, { winner, final, reason }, match)` | Once per match. `reason` is `"wo"` or `"ab"` and never celebrates. With `match`, a court showing another match is left alone |
| `setQueue(list, animate)` | Upcoming matches |
