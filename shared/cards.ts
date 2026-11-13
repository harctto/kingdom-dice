import type { DeckName } from './types.ts';

export type CardEffect =
  | { k: 'advance'; to: number }
  | { k: 'nearest'; what: 'railroad' | 'utility' }
  | { k: 'back'; steps: number }
  | { k: 'jail' }
  | { k: 'jailCard' }
  | { k: 'collect'; amount: number }
  | { k: 'pay'; amount: number }
  | { k: 'repairs'; house: number; hotel: number }
  | { k: 'payEach'; amount: number }
  | { k: 'collectEach'; amount: number };

export interface Card {
  id: number;
  text: string;
  effect: CardEffect;
}

const mk = (list: [string, CardEffect][]): Card[] => list.map(([text, effect], id) => ({ id, text, effect }));

export const CHANCE: readonly Card[] = mk([
  ['Advance to Go. Collect $200.', { k: 'advance', to: 0 }],
  ['Advance to Illinois Avenue.', { k: 'advance', to: 24 }],
  ['Advance to St. Charles Place.', { k: 'advance', to: 11 }],
  ['Advance to the nearest utility. Pay 10x the dice if owned.', { k: 'nearest', what: 'utility' }],
  ['Advance to the nearest railroad. Pay double rent if owned.', { k: 'nearest', what: 'railroad' }],
  ['Advance to the nearest railroad. Pay double rent if owned.', { k: 'nearest', what: 'railroad' }],
  ['Bank pays you a dividend of $50.', { k: 'collect', amount: 50 }],
  ['Get Out of Jail Free.', { k: 'jailCard' }],
  ['Go back 3 spaces.', { k: 'back', steps: 3 }],
  ['Go to Jail. Do not pass Go.', { k: 'jail' }],
  ['Repairs: pay $25 per house and $100 per hotel.', { k: 'repairs', house: 25, hotel: 100 }],
  ['Pay poor tax of $15.', { k: 'pay', amount: 15 }],
  ['Take a trip to Reading Railroad.', { k: 'advance', to: 5 }],
  ['Advance to Boardwalk.', { k: 'advance', to: 39 }],
  ['You are elected chairman. Pay each player $50.', { k: 'payEach', amount: 50 }],
  ['Your building loan matures. Collect $150.', { k: 'collect', amount: 150 }],
]);

export const CHEST: readonly Card[] = mk([
  ['Advance to Go. Collect $200.', { k: 'advance', to: 0 }],
  ['Bank error in your favor. Collect $200.', { k: 'collect', amount: 200 }],
  ["Doctor's fee. Pay $50.", { k: 'pay', amount: 50 }],
  ['From sale of stock you get $50.', { k: 'collect', amount: 50 }],
  ['Get Out of Jail Free.', { k: 'jailCard' }],
  ['Go to Jail. Do not pass Go.', { k: 'jail' }],
  ['Holiday fund matures. Collect $100.', { k: 'collect', amount: 100 }],
  ['Income tax refund. Collect $20.', { k: 'collect', amount: 20 }],
  ["It is your birthday. Collect $10 from every player.", { k: 'collectEach', amount: 10 }],
  ['Life insurance matures. Collect $100.', { k: 'collect', amount: 100 }],
  ['Hospital fees. Pay $100.', { k: 'pay', amount: 100 }],
  ['School fees. Pay $50.', { k: 'pay', amount: 50 }],
  ['Receive $25 consultancy fee.', { k: 'collect', amount: 25 }],
  ['Street repairs: pay $40 per house and $115 per hotel.', { k: 'repairs', house: 40, hotel: 115 }],
  ['You win second prize in a beauty contest. Collect $10.', { k: 'collect', amount: 10 }],
  ['You inherit $100.', { k: 'collect', amount: 100 }],
]);

export const deckCards = (d: DeckName): readonly Card[] => (d === 'chance' ? CHANCE : CHEST);
export const cardOf = (d: DeckName, id: number): Card => {
  const c = deckCards(d)[id];
  if (!c) throw new RangeError(`no ${d} card ${id}`);
  return c;
};
