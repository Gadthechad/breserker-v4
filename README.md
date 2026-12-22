# BRESERKER

BRESERKER is a Monopoly-style board game you play with friends in a browser, on the Richup world board: flags on the tiles, countries you collect, and a rent scale of its own for every country. Private rooms with a code, buying and rent, houses and hotels, auctions, mortgages, and player-to-player trading. One Node server, no database, no accounts, no install for the people playing.

---

## 1. Put it online (about 5 minutes, free)

1. **Put this folder on GitHub.** Make a new repo, then upload these files (drag the folder onto the repo page works).
2. **Go to [render.com](https://render.com) → New → Blueprint**, pick the repo, press **Apply**. It reads `render.yaml`, so there is nothing to fill in.
3. **Wait for the deploy** and copy the URL it gives you, something like `https://breserker-xxxx.onrender.com`.
4. **Open it, type your name, press "Create a private game"**, then send the link and the 5-letter code to your friends.

Railway works the same way: New Project → Deploy from GitHub. It reads `railway.json`. Any host that runs `node server.js` and sets `PORT` works, Dockerfile included.

**Two things about free hosting.** A free instance goes to sleep after ~15 minutes with nobody connected, so the first person to open the link waits 30 to 50 seconds for it to wake up. And because the game lives in memory, a restart (or a redeploy) ends any game in progress. Nobody loses anything else: just make a new room.

## 2. Or run it on your laptop (the way to play with friends on your wifi)

1. **Install Node.js once.** Go to https://nodejs.org and take the LTS button. Click through the installer, no options to change.
2. **Unzip this folder** anywhere, for example your Desktop.
3. **Start it.** Windows: double-click `Start-Breserker-Windows.bat`. Mac: double-click `Start-Breserker-Mac.command` (the first time, right-click it and choose Open). In a terminal, `npm start` does the same thing.
4. **A black window opens and prints two addresses.** Leave the window open: it is the server, and closing it ends the game.
   - `On this laptop :  http://localhost:3000` — you open this one.
   - `On the wifi    :  http://192.168.…:3000` — this is the one your friends open.
5. **Windows asks about the firewall the first time.** Tick **Private networks** and press Allow. If it never asks and phones cannot connect, the wifi network is set to Public in Windows settings; switch it to Private.
6. **You:** open the localhost address, type your name, **Create a private game**, pick the board and the rules, then **Start**.
7. **Everyone else:** same wifi, open the wifi address on their phone, type the 5-letter room code. Mobile data will not reach it, they have to be on the same wifi.

If the port is busy the server moves to the next one and prints that address instead, so always read the window rather than assuming 3000.

## 3. How a game goes

- The host creates a room and reads out the 5-letter code. Everyone else opens the link, types the code and picks a colour. The host picks the board and the rules, then starts when everyone is in.
- On your turn: roll, buy the space you land on (or let it go, and with auctions on it goes to the highest bidder), pay rent, end your turn. **Doubles roll again, and three doubles in a row sends you to Prison.**
- **Start.** Finishing a lap and passing Start pays $200. Landing exactly on Start pays $300. A card that sends you to Start pays both, $500. Each board sets its own two numbers in `maps/<id>.json` as `goSalary` and `goLanding`.
- **Rent.** Every country has its own prices and its own rent scale. Own every city in a country and the base rent doubles before any houses. Houses, then a hotel, raise it a lot more.
- **Trading** starts from the handshake button on the board: pick the player, then tap the cards you give and the cards you want back, with cash on a slider per side, and send. They see the offer as a card with **Confirm**, **Decline** and **Negotiate**; Negotiate opens the same offer with the sides swapped so they can send it back changed. Nothing moves until someone confirms, and then everything moves at once, so nobody can be left holding half a deal. Trading is not turn-based: anyone still in the game can offer, accept, decline or counter a trade at any time, including while a player is in debt (balance below zero) — cash included — to help them raise what they are short. The only pause is during an auction: finish that first.
- **Building.** Own every city in a country before you can build there, and only on your own turn (selling buildings too). Even build keeps the set level. Mortgage a property for half its price when you need cash — mortgaging works any time.
- **Cards.** Treasure and Surprise are one deck for every board, in `lib/deck.js`. They run in a fixed order and loop back to the first card, they do not shuffle. The amounts come from a player-compiled list, not official: the list is partial, so a card may be missing. Adding or changing one is a single line in that file.
- **Where the numbers come from.** City prices, all 22 rent ladders, house costs, the airport ladder and the two companies come from a community master sheet that matches, digit for digit, every property card we could check against the real game. What is still open, and why, is listed in `VALUES-UNVERIFIED.md`.
- **One deliberate difference from the published rules.** In the real game, three failed escape rolls in Prison force the fine and then move the player. Here a player keeps rolling until they make doubles, with no forced fine, which is the rule the owner of this build asked for. `VALUES-UNVERIFIED.md` records it as deliberate, not an oversight.
- The game ends when only one player is still solvent.

## 4. The boards

The board is data, not code. Each board is one JSON file in `maps/`, and the host picks one in the lobby. Five ship with the game:

- **World** (default) — the Richup board: 40 spaces, 22 cities in 8 countries (Brazil, Israel, Italy, Germany, China, France, UK, US), 4 airports, 2 utilities, 3 Treasure, 3 Surprise, Earnings Tax and Premium Tax, and the four corners.
- **Middle East** — 40 spaces, 22 cities in 8 countries (Tunisia, Morocco, Algeria, Jordan, Turkey, Saudi Arabia, UAE, Egypt), prices ascending around the board with Egypt crowning it: Luxor $340, Alexandria $370, Cairo $400, the most expensive city on the board. 4 airports (TUN, ALG, IST, CAI), 2 utilities, 3 Treasure, 3 Surprise, Earnings Tax and Premium Tax.
- **Lucky Wheel** — cities top and bottom, Surprise/Treasure down both sides, 16 cities in country pairs, Tax Refund +$50.
- **Death Valley** — Canada, Germany, UK and US sets split by region, New York $400.
- **World Wonders** — the small board: 12 squares, 7 wonders from Petra $2,000 to Great Wall of China $3,200. $3,500 starting cash buys any one wonder; houses cost half the wonder price.

### Adding a board

Copy `maps/world.json`, change the `id` and `name`, then edit `groups` and `tiles`. The loader in `lib/maps.js` checks the file when the server starts and refuses to boot on a bad board, so mistakes show up straight away.

```json
{
  "id": "middle-east",
  "name": "Middle East",
  "tagline": "Short line for the lobby",
  "currency": "$",
  "goSalary": 200,
  "jailFine": 50,
  "startingCash": 1500,
  "groups": [
    { "id": "eg", "name": "Egypt", "color": "#e0568c", "flag": "eg", "houseCost": 50, "rentScale": 0.9 }
  ],
  "tiles": [
    { "type": "go", "name": "Start" },
    { "type": "property", "name": "Cairo", "group": "eg", "price": 120, "rents": [9, 40, 120, 320, 430, 545] },
    { "type": "airport", "name": "Cairo Airport", "price": 200 },
    { "type": "utility", "name": "Nile Water", "price": 150 },
    { "type": "treasure", "name": "Treasure" },
    { "type": "surprise", "name": "Surprise" },
    { "type": "tax", "name": "Earnings Tax", "percent": 10 }
  ],
  "cards": { "treasure": [], "surprise": [] }
}
```

- A tile count divisible by 4 (40 on the big boards, 12 on World Wonders), corners `go`/`jail`/`vacation`/`gotojail` at 0, n/4, n/2, 3n/4.
- A `property` needs a `group`, a `price` and six `rents` (base, 1, 2, 3, 4 houses, hotel), ascending.
- `groups` carry the colour strip, the flag or icon, the house cost and a `rentScale`.
- `flag` points at `public/flags/<name>.svg`. Use `icon` instead for a non-flag board: an `icon` that starts with `<svg` is drawn inline (that is how the Egypt regions are marked), any other `icon` is loaded as `public/icons/<name>.svg`. If an icon or flag file is missing the tile falls back to the group's short code, so a bad path never leaves an empty square.
- Cards are `{ "text": "...", "effect": { ... } }`. Effects: `collect`, `pay`, `move` (with `tile`), `back`, `jail`, `jailCard`, `nearest` (with `type: "airport" | "utility"`), `each`, `repairs`.

## 5. Change the rules or the look

| What you want to change | File |
| --- | --- |
| Board spaces, prices, rents, groups, flags | `maps/*.json` |
| Card decks | `maps/*.json` → `cards` |
| Default settings (starting cash, auctions, etc.) | `lib/core.js` → `DEFAULT_SETTINGS` |
| Rent maths, prison, cards, bankruptcy | `lib/play.js` |
| Buy, build, mortgage, auction, trade rules | `lib/actions.js` |
| Board file validation | `lib/maps.js` |
| Colours, layout, tile and flag sizing | `public/style.css` |
| Player colours, max players, room code length | `server.js` (top of the file) |
| Starting cash and turn timer options in the lobby | `public/app.js` → `CASH_OPTIONS`, `TIMER_OPTIONS` |
| Flag artwork | `public/flags/*.svg` |

Rules the host can switch on in the lobby: x2 rent on a full country, Om Zakaria cash, auction on decline, no rent while the owner is in prison, mortgage, even build, starting cash, randomised order, turn timer.

## 6. What is in the box

```
Start-Breserker-Windows.bat   double-click to start on Windows
Start-Breserker-Mac.command   double-click to start on a Mac
server.js            the web server: rooms, live updates, static files
maps/world.json      the Richup-style world board
maps/middle-east.json  the Middle East board (Egypt most expensive)
maps/lucky-wheel.json  Lucky Wheel board
maps/death-valley.json Death Valley board
maps/world-wonders.json World Wonders board
lib/deck.js          the Treasure and Surprise decks (one line per card)
VALUES-UNVERIFIED.md every placeholder number, and the file to edit for each
lib/maps.js          loads and validates every board file
lib/core.js          game creation, settings, turn order
lib/play.js          movement, rent, cards, prison, bankruptcy
lib/actions.js       every action a player can take, plus trading and auctions
public/              the browser app (index.html, app.js, style.css, icons)
public/flags/        the flag SVGs drawn on the tiles
test/engine-test.js  rule tests and a randomised full-game soak test
test/debt-trade-bankruptcy.js  debt, rescue trades and bankruptcy settlement
render.yaml          one-click Render blueprint
railway.json         Railway config
Dockerfile           for hosts that want one
```

## 7. Notes

- Up to 8 players in a room, 5-character room codes, no accounts and nothing to install.
- Live updates use Server-Sent Events with a polling fallback, so it works behind hosts that buffer streams.
- `npm test` runs the rule tests, both boards, and eight randomised full games. Handy before you change a rule.
