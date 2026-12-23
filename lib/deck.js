'use strict';

// The card deck, in one place.
//
// PROVENANCE: reconstructed, not official. The amounts below come from a
// player-compiled list posted on r/Richup ("Treasure & Surprise cards list"),
// passed on by the person we are building this for. That list is explicitly
// partial: it is missing cards the community has not confirmed yet, mostly
// movement and prison cards. Nothing here was copied from Richup itself.
//
// To add or change a card, edit the array below. One line per card:
//   { text: 'what the card says', effect: { kind: '...', ... } }
//
// Effects the engine understands:
//   { kind: 'collect', amount }        bank pays you
//   { kind: 'pay', amount }            you pay the bank
//   { kind: 'each', amount }           every other player pays you (amount > 0)
//                                      or you pay every player (amount < 0)
//   { kind: 'move', tile }             advance to a space index (0 = Start)
//   { kind: 'back', steps }            go back n spaces
//   { kind: 'nearest', type, doubleRent, multiplier }
//                                      type is 'airport' or 'utility'
//   { kind: 'jail' }                   go to Prison
//   { kind: 'jailCard' }               keep a Pardon
//   { kind: 'repairs', perHouse, perHotel }  flat, real Richup $20/$25
//
// A card that sends you to Start pays the lap salary plus the Start landing
// bonus (200 + 300 = 500 on the shipped boards).

const START_CARD = { text: 'Advance to Start. Collect $500.', effect: { kind: 'move', tile: 0 } };

const TREASURE = [
  { text: 'You found a wallet. Collect $200.', effect: { kind: 'collect', amount: 200 } },
  { text: 'Tax refund. Collect $100.', effect: { kind: 'collect', amount: 100 } },
  { text: 'Gift cards. Collect $100.', effect: { kind: 'collect', amount: 100 } },
  { text: 'A gift from your sibling. Collect $100.', effect: { kind: 'collect', amount: 100 } },
  { text: 'Your stocks did well. Collect $50.', effect: { kind: 'collect', amount: 50 } },
  { text: 'Business profit. Collect $25.', effect: { kind: 'collect', amount: 25 } },
  { text: 'Happy holidays. Collect $20.', effect: { kind: 'collect', amount: 20 } },
  { text: 'Third prize in a lottery. Collect $15.', effect: { kind: 'collect', amount: 15 } },
  { text: 'You host a party. Collect $50 from every player.', effect: { kind: 'each', amount: 50 } },
  { text: 'It is your birthday. Collect $10 from every player.', effect: { kind: 'each', amount: 10 } },
  { text: 'Car rental insurance. Pay $60.', effect: { kind: 'pay', amount: 60 } },
  { text: 'Phone repair. Pay $50.', effect: { kind: 'pay', amount: 50 } },
  { text: 'You ran out of gas. Pay $50.', effect: { kind: 'pay', amount: 50 } },
  { text: 'House repairs: pay $20 per house and $25 per hotel.', effect: { kind: 'repairs', perHouse: 20, perHotel: 25 } },
  START_CARD,
  { text: 'Go to Prison.', effect: { kind: 'jail' } },
  { text: 'Pardon. Keep this card to leave Prison free.', effect: { kind: 'jailCard' } }
];

const SURPRISE = [
  START_CARD,
  { text: 'Advance to the next airport.', effect: { kind: 'nearest', type: 'airport' } },
  { text: 'Advance to the next company.', effect: { kind: 'nearest', type: 'utility' } },
  { text: 'Go back three steps.', effect: { kind: 'back', steps: 3 } },
  { text: 'Stock dividend. Collect $60.', effect: { kind: 'collect', amount: 60 } },
  { text: 'Tax. Pay $20.', effect: { kind: 'pay', amount: 20 } }
];

module.exports = { treasure: TREASURE, surprise: SURPRISE };
