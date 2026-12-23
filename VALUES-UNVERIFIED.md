# Values: what is confirmed, what is still a guess

Two lists. The first is confirmed by the user (his own screenshots of the real
game, or his answers to direct questions) and is what the game runs on. The
second is still reconstructed; each line says which file to edit, so a real
number can be dropped in without hunting.

## Confirmed by the user

| What | Value | Where it lives |
| --- | --- | --- |
| Board order, 40 tiles, Start top-left, clockwise | see `maps/world.json` | `maps/world.json`, `tiles` |
| Group sizes | Brazil 2, USA 2, the other six countries 3 each (22 cities) | same file |
| City prices | Salvador 60, Rio 60, Tel Aviv 110, Haifa 110, Jerusalem 120, Milan 140, Frankfurt 180, Munich 190, Berlin 200, Shenzhen 210, Beijing 220, Shanghai 240, Lyon 260, Toulouse 270, Paris 280, Liverpool 290, Manchester 300, London 320, San Francisco 360, New York 400 | same file, each tile's `price` |
| Rent ladders from the real cards | Haifa 6/30/90/280/400/560, Jerusalem 8/40/110/300/460/610, Frankfurt 14/70/190/540/760/950, Munich 15/70/210/560/760/960, Lyon 20/100/320/800/950/1100, Paris 25/120/350/850/1000/1200, London 30/140/440/1000/1200/1400, San Francisco 35/180/550/1150/1350/1525, New York 50/200/600/1400/1700/2000 | same file, the `rents` arrays |
| The other 13 rent ladders | Salvador 2/10/30/90/150/240, Rio 4/20/60/190/330/460, Tel Aviv 6/30/90/260/380/540, Venice 10/50/140/440/600/740, Milan 10/50/160/460/630/760, Rome 12/60/180/500/700/900, Berlin 15/80/220/600/780/1000, Shenzhen 18/90/240/680/850/1000, Beijing 20/90/260/710/900/1100, Shanghai 20/100/290/740/920/1100, Toulouse 20/120/350/825/1000/1150, Liverpool 25/120/380/850/1050/1250, Manchester 26/140/400/950/1150/1300. Source: the community master sheet at https://playingfreefirebattlegrounds.blogspot.com/ (Richup Game Properties Comparison Sheet). Its nine ladders we already had from the user's own card photos matched it number for number, which is why the rest are taken from it. Pinned by the test "every rent ladder matches the real board" | `maps/world.json`, the `rents` arrays |
| Rome price | 160 (was 150, a guess). Same sheet | `maps/world.json` |
| Venice price | 130, from the same sheet (matches what we had) | `maps/world.json` |
| Tel Aviv price | 110, read off the real board in the user's own screenshot ("Tel Aviv 110 $", beside Haifa 110 and Jerusalem 120). The community sheet says 100 and is wrong on this one row. The board wins. Its rent ladder still comes from the sheet, because a price and a ladder are separate facts | `maps/world.json`, the `price` on Tel Aviv |
| House and hotel cost | 50 (Brazil, Israel), 100 (Italy, Germany), 150 (China, France), 200 (England, USA); hotel always equals house | same file, each group's `houseCost` |
| Four airports, 200 each | TLV, MUC, CDG, JFK | same file, the four `airport` tiles |
| Two utilities, 150 each | Power Company (right side), Water Company (bottom row) | same file, the two `utility` tiles |
| Two tax squares | Earnings Tax 10% of the player's current cash; Premium Tax flat 70 | same file, the two `tax` tiles (`percent` / `amount`) |
| Vacation accumulates money | the square shows "$X on hold"; taxes and bank payments collect there | `lib/core.js` `addToPot`, shown in `public/app.js` |
| Start payouts | pass Start 200, land on Start 300, card to Start 500 | `goSalary` / `goLanding` in `maps/*.json`, card in `lib/deck.js` |
| Decks | fixed order, no shuffle, loops; Treasure 17, Surprise 6 and open to additions | `lib/deck.js`, draw in `lib/play.js` |
| Building | whole country set first, then 4 houses, then a hotel | `lib/actions.js` `doBuild` |
| Prison | entered by three doubles, by the Go to Prison square, or by a card; bail 50 and paying it is that turn (Great, 2026-12-23); up to three doubles tries, and failing the third still gets you out free next turn (Great's rule, 2026-12-23) | `lib/actions.js` `doJailRoll` / `doPayJail` |
| Vacation | landing on Om Zakaria collects the pot and skips your next turn (Great, 2026-12-23) | `lib/play.js` `landOn`, `lib/core.js` `nextTurn` |
| Airport rents | 25 / 50 / 100 / 200, by how many of the four you own; airports cannot be built on | `lib/play.js`, `AIRPORT_RENT` |
| Utility rents | 4x the dice with one, 10x with both; utilities cannot be built on | `lib/play.js`, `rentFor` |
| Bankruptcy | the player's properties revert to unowned with the buildings removed, and the cash goes to the creditor | `lib/play.js`, `bankrupt()` |
| No mortgage line on the real cards | the game has no mortgage UI on the property card | `public/app.js` card sheet |

## Known differences from the reference that are deliberate

| What | Ours | The real board | Why |
| --- | --- | --- | --- |
| Tile shape | every tile 33.6 x 33.6 CSS px, square and equal on all four sides, corners included | edge tiles are 30 wide x 45 tall on the top and bottom rows, 45 wide x 30 tall on the left and right columns, with 45 x 45 corners | the owner asked for equal square tiles. Do not chase the reference's non-square tiles unless he asks for them |
| Board shape | square, full screen width, at the top of the screen: 390 x 390 on a 390 wide screen | square too: 1080 x 1080 native in his screenshot 42466-d052f0a6-97043169.jpg (full 1080 width, y 584 to 1663), which is 360 x 360 CSS on his 360 wide phone | already matches. Measured, not assumed |
| Space under the board | the board sits at the top and the controls hug the bottom, leaving an empty band between them (about 294 px on a 390 x 844 screen) | the real app fills that area with a header above the board (logo and ad banner) and a taller controls region below | open question for the owner: a slim top bar or taller controls. Do not build either until he answers |

## Still reconstructed (edit here when the real value arrives)

| What | Current placeholder | Where to change it |
| --- | --- | --- |
| Country colours | picked to look like the reference; the real game only shows the owner's colour on a bought tile | `maps/world.json` / `maps/middle-east.json`, each group's `color` |
| Middle East prices, rents and house costs | **Our own set: there is no Richup Middle East board to copy.** Richup's store lists exactly four board maps (Mr. Worldwide, Death Valley, Lucky Wheel, World Wonders), checked 20 Dec 2026 at https://richup.io/store/board-maps. So the Middle East board is ours, and the rule is stated in one line: every city's rent ladder is the World board's own ladder at that price, read off the World board's 22 real cities and interpolated, then rounded. A 400 city therefore pays like New York, a 60 city pays like Salvador, and no city on the board ever pays less rent than a cheaper one. House costs keep the World board's pattern: 50 for the two cheapest countries, 100, 150, 200 for the two dearest. The prices themselves (60 up to 400 across eight countries) are our own ranking of the region's cities. The lobby says so in a line under the board cards | `maps/middle-east.json` (`price`, `rents`, each group's `houseCost`) |
| Mortgage rate | 50% of price, lift for 110% | `lib/actions.js`, `doMortgage` / `doUnmortgage` |
| House repairs card | Real Richup (Hatem, 2026-12-23): flat $20/house, $25/hotel. Was $30/$120 | `lib/deck.js`, `maps/world-wonders.json`, `lib/play.js` repairs case |
| Mortgage with built set-mates | Blocked (Great ruling 2026-12-23, Richup rule): sell all buildings in the set first, then mortgage | `lib/actions.js`, `doMortgage` |
| Jail fines feed the Vacation pot | No (Great ruling, 2026-12-23): the pot gets everything except the prison fine. Taxes, card payments and House repairs feed it; bail leaves the game | `lib/actions.js`, `doPayJail`; `lib/core.js`, `addToPot` |
| Vacation pot: how it is collected | landing on the Vacation square takes the whole pot and empties it. No published source found; the community pages only confirm that the square accumulates money and shows the total | `lib/play.js` `landOn` |
| Prison: three failed escape rolls | **A deliberate difference, not an oversight.** The published rules (SolitaireParadise) force the fine after three failed attempts and then move the player. Great's rule (2026-12-23): three skipped turns is punishment enough, so the third failed try releases the player free for the next turn, no forced fine. Do not "fix" it without asking him | `lib/actions.js` `doJailRoll` |
