## v7.9
- Character sync (Great playtest 2026-12-23): the server owns character picks. Sent on create/join, changeable in the lobby, unique per room (taken characters are greyed out in the picker), and carried in lobby + game snapshots, so everyone sees the same character for the same player. If your pick was taken when you joined, the server assigns a free one and your screen adopts it.
- Bankrupt spectator Leave room (Great playtest 2026-12-23): once bankrupt, Leave room appears in the action bar and menu. It drops the seat server-side and clears the saved session, so reopening no longer rejoins the same game. Solvent players still have no Leave.

## v7.8
- Debt bankruptcy easy: Bankrupt works during debt (banner Bankrupt only, no Raise/text). Raise via properties/trade, auto-settles at $0.
- Auction cleanup runs for voluntary bankruptcy too (Jeremy review): a debtor going bankrupt mid-auction is removed from the participants, their bid is withdrawn (next highest leads), and the auction settles at once instead of running its full clock.
- Test counts: v76 suite is 96 checks (was 98) — three debt-block checks were replaced by the v7.8 debt-bankruptcy checks in test/v78.js (19 checks).

# Build 7.7: no Leave, spectating bankruptcy, away timer

- Leave is removed entirely: no menu action, no server handler, a seat
  never turns into a bot and nobody is labelled "(left)". Bots only join
  as lobby creation/fill. Bankrupt is the only exit, with the same
  guards, confirmation and cleanup as v7.6.
- Bankrupt players stay spectating: board, log, sheet and public trades
  stay visible (view-only), shown Out with $0 and no properties, no
  turn, controls, auction seat or trade involvement, and they never
  block the turn, auction, trades or the win.
- Menu is Copy invite link, Rules/board/settings, and Bankrupt only.
- Turn timer auto-play is unchanged. A timed-out turn counts once
  however many deadlines it burns; the third consecutive timed-out turn
  bankrupts the player ("X was bankrupted for being away") with the
  same cleanup and spectating. Any successful action resets the count,
  and the count survives disconnect/rejoin in the same room. Bots never
  strike.
- "Give 1 minute": other solvent players can grant +60s once per absence
  total, only when the player on the clock has been idle at least half
  the preset AND the timer is in its final stretch, max(10s, preset/4)
  (30->10, 60->15, 120->30), so it never shows at the end of an ordinary
  turn being played. Timer off means no grant. It disappears for
  everyone once used until the absent player acts. Granting does not
  reset anyone's strikes - not the absent player's, and not the giver's
  either, so a player on two strikes cannot wipe his record by granting
  someone else a minute.

# Build 7.6: voluntary bankruptcy, Richup auction panel

From Hatem live testing (2026-12-23, Jeremy spec), amended after the
sam/Jeremy debate (Hatem: argue, don't yes-sir):

- Voluntary bankruptcy is blocked while the player's own debt is
  pending, while any auction is live, or while a trade offer involving
  them is open - quitting is a choice, dodging a bill is not. Otherwise
  any time, any turn. The Bankrupt button disables with the reason shown
  (menu and debt bar); forced bankruptcy (timer/bot/disconnect) is never
  blocked.
- Auction rent card is collapsible, default collapsed always: a summary
  row ("Rent $X, hotel $Y") taps open to the full When/Get table, and
  resets collapsed for every new auction.
- Bid increments scale with list price: 5% / 20% / 50%, rounded to the
  nearest $5 with a $5 floor. Buttons still lead with the resulting
  amount.
- Anti-snipe: a bid in the final 2 seconds resets the clock to 3
  seconds, at most 5 extensions; the deadline boundary is inclusive
  (a bid at endsAt is already too late).

- Voluntary bankruptcy: a Bankrupt action sits next to Leave in the menu,
  behind a confirmation modal ("Bankrupt and leave? Every property you
  own goes back to the board and you can't rejoin."). Subject to the
  guards above, it runs as one
  transaction: token off the board, removed from the turn order, every
  property back to the board unowned with buildings cleared and mortgages
  lifted, cash zeroed with no payout to anyone, pending trades cancelled,
  any auction bid withdrawn (the next highest bid leads again), turn
  advances if it was theirs, last solvent player wins. The log reads
  "X went bankrupt voluntarily", distinct from forced bankruptcy. Houses
  are unlimited - there is no bank house stock, so cleared buildings
  simply leave the board.
- Auction panel rebuilt Richup-style: property header with flag/swatch
  and large name, leading bidder avatar circle left of the current bid
  (the largest number in the panel, cluster kept at reference size), the
  full rent card inside the panel as a two-column When/Get table with
  alternating shaded tiers, bid buttons showing the resulting amount big
  over the small increment, a "Sold in N" hammer timer over a progress
  bar whose dot rides in the leader's colour, and a green +$amount float
  on each new bid. Bids are uncapped subject to cash.

# Build 7.5: scaled repairs, mortgage sibling, trades reopen, log scrolls

From Great's live playtest (2026-12-23, Middle East, Lighter/Jordan).

- House repairs card at real Richup values (Hatem): flat $20 per house,
  $25 per hotel (was $30/$120, which produced a $480 bill). Log breaks
  down houses vs hotels. Debt window always opens before any bankruptcy.
- Mortgage follows Richup (Great ruling): no property in a set can be
  mortgaged while any property in that set has buildings. The bug was the
  game offering the mortgage, rejecting it, and auto-bankrupting the
  player. Now the button is disabled with the reason shown, the debt
  window says sell buildings first (half price) then mortgage, and the
  debtor sell-building button works off-turn. Blocked actions never
  auto-bankrupt.
- Trades: Trade panel lists every open trade at the table (yours and
  other players') with a View button, so closing the View trade popup no
  longer strands the offer. Viewer works for recipient (Confirm/Decline/
  Negotiate), sender (Withdraw) and spectators (read-only).
- Buy recheck: landing on an unowned tile always offers Buy while you
  stand there, even short of cash; mortgaging/trading during the same turn
  unlocks it live. Declining (auction/end turn) closes the offer.
- Debt invariant: timer bankruptcy only when selling every building and
  mortgaging everything combined still falls short; otherwise the debt
  window extends. Never bankrupt while a legal raise-cash action remains.
- Centre log scrolls: renders 80 lines (was 5, which fit exactly),
  touch scrolling on phones, scroll position preserved across snapshots;
  readers at the top stay pinned to the newest line. Exact duplicate
  pending trade offers are refused server-side, consecutive identical log
  lines collapse with a ×N count, the dice no longer overlap the turn/log
  rows, and log text is high-contrast without the old fade/mask.
- Trade list rows carry View only (Great: Accept/Decline/Counter on the
  row was busy); answering lives inside View, spectators look only. The
  floating trade banner hides while the trade menu is open so it never
  covers a View button, badges are labelled incoming vs live trades, and
  cash-only offers read "gives $75", not "gives nothing + $75".
- Om Zakaria: landing there collects the pot and skips your next turn.
  Prison: paying the $50 fine is that turn, no immediate roll. The pot
  gets everything except the prison fine (taxes, cards, House repairs
  feed it; bail leaves the game) - all Great rulings, 2026-12-23.
- Building needs the full country (Great screenshot, Death Valley):
  the board split each country into regional halves (Northern UK,
  Southern Germany...), so owning Glasgow+Cambridge+Liverpool counted
  as a full set and houses went up while London was unowned. Death
  Valley is now one set per country (Canada 5, Germany 6, UK 6, US 5);
  building, even-build, mortgage blocking and double rent all use the
  whole country. Tested on every map: all-but-one city cannot build,
  full set can (World Wonders singletons unchanged).
- The action-sheet pull-up handle works: tap or drag up expands a
  Table drawer (players + your properties) over the dead space, tap or
  drag down collapses it; the side sheet handle pulls down to close.
- Visible turn timer: with a lobby turn timer set, a small pill in the
  dead space appears after the player on the clock has been idle 20
  seconds, counting down the time left (urgent under 10s). Acting or
  the turn changing hides it; timer off means no pill.

# Build 7.4: prison served, flags everywhere, preview columns

From Hatem's v7.3 playtest (2026-12-22 night) and Jeremy's measurements.

- Prison: three doubles tries, and failing the third still gets you out
  free for the next turn - three skipped turns is punishment enough, no
  forced fine. Doubles exit (no extra roll), pay exit and Pardon unchanged;
  normal doubles still earn another roll (test/v74.js).
- Flags: the World Wonders treatment on every map - flag coin straddling
  the centre of the inner edge, preview and in-game, built tiles included
  (buildings shift along the edge). Owned-tile owner block and price-pill
  removal untouched.
- Lobby Preview (standard maps): side columns fixed. Names are placed like
  in-game tiles and shrink to fit, never truncated; the jail "Passing by"
  lane is styled and scaled instead of rendering giant and clipped, and
  "In Prison" keeps real height. Jeremy measured the preview side tile at
  33.7x25px on a 360 phone - the rotated price pill ate the name's room -
  so side tiles in the preview show flag + full name only, no price pill
  (top/bottom keep prices; the in-game board keeps all prices).

# Build 7.3: maps exact, real Preview, chat, Zakaria

From Hatem's v7.2 playtest and Jeremy's tile-by-tile audit against the Richup
screenshots.

- Maps redone exactly: Lucky Wheel is cities top/bottom with Surprise/Treasure
  (plus airports/taxes) down both sides, 16 cities in country pairs, Tax Refund
  is its own +$50 square, six invented cities and both utilities removed.
  Death Valley already matched, untouched. World Wonders is the real 12-square
  board: 7 wonders $2,000-$3,200, one Surprise, corners at 0/3/6/9. Engine now
  takes tile count/corners from the map; client grid sizes from the count;
  card validation is against the board size.
- World Wonders economy (simmed, see test/wonders-sim.js): $3,500 start (any
  one wonder), $1,000 passing Start and $1,000 landing on it, $500 prison
  release, house/hotel = half the wonder price, rent ladder
  0.15/0.75/2.0/5.5/9.0/14.0 x price, each wonder builds on its own, mortgage
  half price, owning all seven wins immediately (buy/auction/trade). Five
  ladder candidates simmed at 4 players (test/wonders-sim-ladders.js): the
  cash-based ladders (pure and hybrid) stalled (20-39% timeouts, median end
  80-102 turns) and made first bankruptcy a hotel coin toss (85-90% on a
  hotel tile); the hot price ladder finished fastest (median end 42 turns,
  first bankruptcy turn 12, seven-wonder wins median turn 48). Nobody trades
  on Wonders, so the no-trade bot sim is representative. Lobby starting-cash
  presets: $3,000/$3,500/$4,000/$5,000 on Wonders, $1,000-$20,000 elsewhere,
  map default preselected.
- Preview button renders the actual board (names, price pills, flags,
  buildings) from real map data, all five maps including the 12-square board.
  World Wonders layout is Richup-proportioned (Great's verdict on the square
  4x4): corners a fraction of a side tile, wide top/bottom wonder slabs, tall
  side slabs, purple/pink gradients with star/diamond patterns, flag coin on
  the inner edge, price pill on the outer edge, names at natural width.
  One explicit per-tile rect table (WONDERS_TILE_RECTS in public/app.js)
  drives tiles, tokens, highlights, dice centre and move animation; token
  centres are tested inside every tile rect at 360/430 (test/layout.js).
- Owned tiles: price pill removed, solid owner-colour block on the outer edge
  (Richup). Full tile names everywhere, no abbreviations.
- Logs: centre log only. Trade-menu past-trades log and Log tab/pill removed;
  the speech-bubble button is now real room chat (server-stored, survives
  lobby -> game, unread badge).
- Cosmetic: Zakaria the monkey joins the characters; the vacation corner is
  Om Zakaria on every map. No app rename.

# Build 7.2: four fixes from the council test

Jeremy tested v7.1, sam retested two-seat at phone widths, Hatem ruled on the rules.

- Layout: side-column name/price garble fixed (price pill back on the outer edge, name
  box clear of it, .85 condensing), name fitting now verified against real layout and
  the tile itself instead of canvas estimates. No cropped names, no name/price overlap
  at 360/390/430px on any of the five boards. Airport tiles show the code (JFK, TUN).
- Treasure player-to-player cards: card executes first, payer goes negative, then
  mortgages/trades/sells buildings to recover. No instant bankruptcy. Several payers
  in the red at once queue behind one debt screen; none is lost.
- Disconnect while in debt: automatic bankruptcy (10s grace for reconnect blips;
  Leave in debt bankrupts immediately). Debt screen runs on the turn timer when one
  is set; running it out bankrupts the debtor.
- Dice: back to the v7 look, big bold pips.

# Build 7.1: phone screenshot fix pass

From a real v7 phone screenshot: less is more, and nothing clipped.

- Tile names fitted with real text measurement (canvas), padded boxes, sensible short
  forms only where needed (Water Co. / Power Co.); side names centred vertically with
  price on the outer edge and flag coin wholly inside the inner edge, no overlaps.
- Flag coins smaller and inside the tile; Morocco/Algeria flag art simplified so the
  emblem reads at coin size instead of a red blob.
- Board tokens smaller (about half the tile's short side), fan-out kept.
- Dice smaller and softer/3D with smaller pips; centre log capped at 5 lines, smaller,
  older lines fade.
- One-line slim header (small wordmark, room code, small icons) so the board gets the
  height; board padded inside the screen edges, tiles clip their own contents.
- Duplicate Trade button removed: round chat + round trade + one primary action.
- Cash chips: initial badge removed, current-player outline kept clear.
- Corners fit fully (Passing by / In Prison / Vacation not clipped); owned-tile wash
  strengthened slightly with readable name/price contrast.
- Logic, maps and rules untouched.

# Build 7: calm board, foolproof joining, five boards

Less is more. Feedback from a real phone playtest with friends: the build-6 board was too
busy, and friends sent the invite link kept tapping "create a room" instead of joining.

## Calm board (Richup-style)
- Tiles are muted navy with only a subtle group-colour tint, a small grey price pill, a clean
  white full name and a round flag coin. Removed: vivid price strips, owner initial/character
  badges, tinted borders, MORTGAGED ribbon, hyphenated short names, glowing wordmark.
- **A bought city is simply washed in the owner's colour** — that is the whole ownership signal.
  Mortgaged tiles grey out with a tiny tag.
- Side tiles rotate name + price vertically like Richup, so full names always fit.
- **Building markers are minimal:** one small white house glyph with xN (e.g. house x3), one
  small hotel glyph for a hotel. No fanned chunky houses covering the tile.
- Soft 3D-looking dice, quiet centre log, slim header, big round purple chat/trade buttons,
  player cash chips, smaller clean character tokens. Animations kept, subtler.

## Home / join flow
- Calm home: name, one huge purple Play button, Join-with-a-code and character picker as
  secondary/collapsed options.
- **Invite links lead with joining:** arriving via /?room=CODE shows "You're invited to room
  CODE" and one huge Join game button; creating your own room is a small link at the bottom.
  Dead/full rooms explain themselves and let you fix the code; they never silently create.
- Fixed: the manual code box only accepted 4 characters while codes are 5.

## Boards (five now, host picks in lobby with mini-board previews)
- **Lucky Wheel** and **Death Valley**: Richup boards from screenshots, normalised to the
  original price logic (60->400, sets of 2-3, airports $200, companies $150, taxes, cards).
- **World Wonders**: 22 wonders (Stonehenge $60 ... Petra, Sphinx, Pyramids of Giza $400).
- **Middle East redone:** prices ascend Tunis $60 -> Dubai $320 -> Luxor $340 ->
  Alexandria $370 -> **Cairo $400, the most expensive city; Egypt crowns the board**
  (it was the cheapest before). Turkey sits mid-board; CAI airport on the premium side.
- Lobby Board Maps picker: calm cards with mini-board previews and a preview modal.
- New flag art: Romania, Ireland, Canada.

## Checked
New test/maps.js (~190 checks across all five boards: 40 tiles, corners, sets, composition,
prices, rents, previews, playable start, Egypt/Pyramids crown assertions), wired into npm test.
Full npm test passes; 200-game soak passes. Layout still needs a real-phone eyeball
(no headless browser available in the build environment).

# Build 6: trade whenever, build on your turn (server logic)

## Logic changes
- **Trading is no longer turn-based.** Any player still in the game can offer, accept, decline,
  counter or withdraw a trade at any time: on their own turn, during someone else's turn, or while
  a debt is open (the build-5 debt-rescue exception is now simply how all trading works, including
  trades between two bystanders while someone else is in debt). All the old validation stays and is
  re-checked when an offer is accepted: no cash/property/Pardon cards you don't hold (cash judged
  net, so a debtor can still be given money), no trading with a bankrupt player, no buildings on a
  traded property, duplicate properties de-duplicated, empty offers refused. Two guards remain,
  neither of them about turns: offering/accepting/countering is refused while an auction is running
  ("Finish the auction first." — accepting could drain the high bidder below their bid; declining
  and withdrawing stay allowed), and no trading once the game is over. Pending offers still expire
  after 3 minutes, and a bankrupt player's pending trades still end in the trade history.
- **Building only on your own turn.** Building a house or hotel, and selling a building, are now
  refused out of turn ("You can only build on your turn." / "You can only sell buildings on your
  turn."). Before this build there was no turn check on building at all. Any phase of your own turn
  is fine, and a debtor is always the current player, so selling buildings to raise cash in debt
  still works. **Mortgage and unmortgage deliberately stay any-time** — only building was asked to
  be turn-bound, and mortgaging out of turn is how you raise cash to answer a trade.
- **Auction pace aligned to Richup, same state shape.** The countdown is now ~10 seconds for a
  first bid and resets to ~10 seconds on every bid (was 20s/15s), and bidding starts low: the
  first bid can be $2 (a $1 opening bid is refused). The server still accepts any bid above the
  current high, so +$2/+$10/+$100 buttons are a client choice; the auction object sent to the
  client is unchanged (`tileIdx`, `high`, `highBidder`, `active`, `passed`, `endsAt`).
- **Bots obey the same rules** (no smarter, just legal): a bot answers a trade offer whenever it
  arrives instead of waiting for its turn, but never tries to accept mid-auction; it declines an
  offer that has gone stale (property traded away, buildings up, cash spent) instead of retrying a
  refused accept; it only builds/sells on its own turn, as before.

## Mobile-first visuals, characters, buildings, animation (frontend)
- **Phone-first board:** readable horizontal tile names (smart short forms, tap for full deed),
  vivid group-colour price strips, owner colour + initial + character dot on owned tiles,
  bigger flag coins, mortgaged tiles greyed with a red MORTGAGED ribbon, distinctive corners
  with big icons and a Vacation pot pill. Cash strip and action sheet always visible with
  safe-area insets; 44px+ touch targets; popups/trade/deed are bottom sheets on phones;
  desktop keeps the docked side panel.
- **Characters replace the old plain ball icon:** 8 SVG character pawns (Robot, Cat, Rocket,
  King, Frog, Panda, Alien, Fox) on a player-colour disc with initial badge, pickable on the
  home screen and in the lobby (stored on your device; other players get distinct characters
  by seat). Current player pulses with a gold ring; tokens on the same tile fan neatly;
  bankrupt tokens grey out with a red cross. Tokens hop square-by-square with a landing bounce.
- **Building icons:** chunky green houses with roofs you can count (1-4) and a bigger red hotel
  with windows, gold star and H, popping in when built.
- **Animation:** dice tumble, money counting with floating +/- and coins, rent payment flourish,
  buy flash, card flip-in, trade offer slide-in banner (no screen hijack) with badges, auction
  +$2/+$10/+$100 buttons with countdown bar and urgency pulse, turn-change pop, debt pulse,
  bankruptcy fall, win confetti. Reduced-motion respected.
- Trade button is always available; build/sell buttons disable off-turn with a hint;
  mortgage stays available any time.

## Checked
New `test/trade-anytime-build-turn.js` (63 checks: offer/accept/counter/decline/withdraw during a
third player's turn, trading while a debt is open, house/hotel/sell refused out of turn and allowed
on turn, mortgage/unmortgage any-time, invalid and stale trades still refused, auction guard and
$2/~10s values, trade expiry, bot behaviour), wired into `npm test`. Existing tests that asserted
the old own-turn trading rule were updated to the new rule. Full `npm test` passes; 200-game bot
soak passes (749,263 actions, 0 failures).

# Build 5: debt, rescue trades, bankruptcy, and feel

## Logic fixes
- **Bankruptcy no longer takes money off the creditor.** Rent/tax is paid in full the moment it
  lands, even if that takes the payer below zero (owe $355, balance -$355, creditor already +$355).
  Giving up then handed the creditor the raw negative balance, undoing the payment. Now only real
  cash still held moves; the shortfall is written off and the creditor keeps the full amount.
- **You can trade with a player in debt, and give them money.** Trade validation compared cash
  against the raw negative balance, so even $0 "exceeded" -$355 and every trade with a debtor was
  refused. Cash is now judged net (what actually moves) against cash actually held.
- **Rescue trades work out of turn.** Trading is normally on your own turn only, but the turn
  cannot move on while someone is in debt, so nobody could ever rescue them. While a debt is open,
  trades involving the debtor can be offered, answered and countered straight away. The action bar
  shows a "Trade with <debtor>" button, and bots answer rescue offers (and a bot in debt now
  accepts money coming in instead of refusing it).
- **Paying a debt means getting back to $0.** The bill already came out of the balance, but
  Pay/tick/bot/client all demanded holding the whole shortfall again on top of a square balance.
  The amount shown now also tracks what is still short after partial payments.
- Smaller guards: percent tax on an empty/negative balance is $0 not $1; duplicate properties in
  a trade offer are de-duplicated; a trade cannot be accepted mid-auction (it could drain the high
  bidder below their bid); a bankrupt player's pending trades end visibly in the trade history
  instead of vanishing, and their auction bid is cleared.

## Feel / polish
- Double-taps no longer send the same action twice (no duplicate trade offers, no error toast
  after a double-tapped Roll/Buy).
- Cash counting resumes from where it got to when the bar re-renders instead of jumping to the
  final figure; bigger swings count a little longer; the +/- float fires once per balance.
- Debt, trade, bankruptcy and auction wins now have clear toasts and sound cues; the debtor's
  action bar says how short they are and that trading a property for cash is an option.
- Hover states (mouse only), visible keyboard focus, tabular figures so cash chips stop changing
  width while counting, a soft breathing ring on the current player's chip, a gentle pulse on a
  negative balance, eased token hops, momentum scrolling, and wider prefers-reduced-motion cover.

## Checked
New `test/debt-trade-bankruptcy.js` (45 checks: debtor receiving cash, debtor trading property,
bankruptcy to a player and to the bank, money conservation, invalid trades still refused, bots).
Full `npm test` passes; 200-game bot soak passes (749,263 actions, 0 failures). Server smoke test:
page/assets serve, room create/join/start and a trade offer through the API all work.
Not checked: layout in a real browser (Playwright not installed in the build environment, so
`test/layout.js` skips as before) and sound by ear.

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
