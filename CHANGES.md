# Build 3: UI pass on top of the merged build

Base: `breserker-59af4653-896a151b` (your latest) plus the Prison-timer fix and tests from the first merge.

## UI, from the older build
- **One button.** Your turn shows a single button for what comes next: Roll the dice, End turn, or in the buy
  step Buy for $X next to End turn / Auction it. The three fixed buttons (Roll / Buy / End turn) are gone.
  Other players' turns show a face and "<name> is playing...".
- **The old "Create a trade" window is back**: slider, $ pill, property cards, "No cities yet.", the message
  button and Send trade. The inline trade builder in the side sheet is removed. An incoming offer opens as the
  old "View trade" window with Confirm / Decline / Negotiate.
- **Red -$ and green +$ float up from the player's cash chip.** In the previous build the minus rendered
  white because another style overrode it. It now lives in its own layer so nothing can recolour it.
- **Movement from the older build**: every tile is a hop with the bigger arc (150 ms a tile, faster on long
  moves), cards that move you walk there tile by tile, a card that sends you back walks back slower, going to
  Prison is a straight slide, and the token starts from where the move says it started.

## Trades list (revised)
Each trade is one line: face, name, arrow, face, name, an eye. Tap it to open a read-only "View trade" window
with both sides (cash slider and $ pill, property cards), for open and past trades between any two players.
Your own open offer has a Delete trade button there; an offer made to you still opens Confirm / Decline /
Negotiate; a past trade shows how it ended.

## New: trade board
Trade tab, under "Start a trade". **Current** lists open offers between other players, **Past** lists every
finished trade (accepted, declined, countered, withdrawn, expired) with how long ago. "Between ... and ..."
narrows it to two players. The server now sends the last 60 finished trades (`tradeLog`) and stamps each with
`doneAt`.

## Checked
99 scenarios (5 new for trade history) plus the rest of the suite, all passing; page checked in headless
Chromium at phone size: single button, red -$, trade window, trade board and filter, and the walk, with no
page errors. Not checked by ear: sounds.

# Merged build (earlier)

Base: `breserker-c769146c-af2722f5` (the newer build: bots, recorded sound samples, leave-to-bot,
trade-on-your-turn rule, 10 test files).
Brought in from `breserker-fixed__1_`: the items below.

## Taken from the fixed build
- **Prison turn timer.** When the clock ran out on a player in Prison, the server called the normal
  roll instead of the Prison roll, so nothing happened and the table waited. It now rolls the Prison
  way (`lib/actions.js`, `tick`). The newer build had regressed this; the fixed build had it right.
- **Its 17 extra scenario tests**, adapted to this build's data shapes (jail slide is a `jump`,
  game id is `gameId`). They cover: roll + buy events both reaching the client in order, the dice
  move and the card move both recorded, event ids only going up, the walk to Go to Prison then the
  slide, three doubles sliding to Prison from where you stood, the real debt amount, a card to
  Vacation ending the turn on doubles, and a bankrupt card payer not freezing the game.
- `npm test` now runs the whole suite (it only ran two files before); `npm test:full` adds the
  200-game bot soak.

## Already in the newer build (nothing to port)
Every other fix in the fixed build's list was already present here, usually implemented more
completely: all events and moves sent in order, stable `gameId`, debt blocks the turn and the real
amount is shown, trade cash clears debt, floating +/- cash, card pills, dice shadow, "is playing...",
"Buy for $X / End turn", mute button. Sound is both: synthesised bell (`snd.js`) plus recorded
samples (`audio.js`, `sfx/`, CC0 Kenney, see `sfx/CREDITS.txt`).

## Deliberately kept from the newer build
- Trading only on your own turn (the fixed build allowed it any time).
- Leaving mid-game hands your seat to a bot (the fixed build bankrupted the player).
- Clearing a debt always ends the turn (the fixed build gave another roll on doubles).

## Checked
94 scenarios, rules, trade money, bot trade, leave, dice, layout, playthrough: all pass.
200 bot games, 746,526 actions, 0 failures. Server boots and serves every asset.
Not checked: the browser UI itself (animations, sound), which needs a real browser.
