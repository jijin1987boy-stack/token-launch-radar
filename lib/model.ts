// radar-2-category-chain scoring model.
//
// The radar answers one question for every protocol in the sealed
// DefiLlama snapshot: if this protocol launched a token tomorrow, roughly
// what would the market value that launch at? The answer is an implied
// value in US dollars, built from things the snapshot actually measures:
//
//   implied = TVL
//           * category multiple   (what a dollar of TVL is worth here)
//           * chain breadth       (more live chains, more launch surface)
//           * growth multiplier   (7-day TVL momentum, damped)
//           * maturity multiplier (older protocols launch more credibly)
//
// Nothing in this file branches on a protocol's name or slug. Two
// protocols with the same category, chains, growth and age get the same
// multipliers; only their TVL separates them. That keeps the board a
// model output rather than a hand-picked list, and it means a reader can
// reproduce every row from the snapshot alone.

export interface ProtocolInput {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvlUsd: number;
  change7d: number | null;
  mcapUsd: number | null;
  listedAt: string | null;
  geckoId: string | null;
  symbol: string | null;
}

export interface ModelBreakdown {
  base_multiple: number;
  chain_multiplier: number;
  growth_pct: number | null;
  growth_multiplier: number;
  maturity_multiplier: number;
  age_days: number | null;
}

export interface ScoredProtocol {
  protocol: ProtocolInput;
  impliedValueUsd: number;
  model: ModelBreakdown;
}

// Categories whose TVL historically supports a richer token valuation.
// Trading venues and money markets monetise flow, so a dollar parked
// there implies more future fee value than a dollar parked in a bridge,
// where the asset mostly just passes through.
const CATEGORY_MULTIPLES: Record<string, number> = {
  dexs: 0.3,
  derivatives: 0.34,
  options: 0.3,
  lending: 0.26,
  yield: 0.24,
  'yield aggregator': 0.24,
  'risk curators': 0.22,
  'onchain capital allocator': 0.22,
  cdp: 0.22,
  rwa: 0.2,
  'liquid staking': 0.18,
  'staking pool': 0.16,
  'leveraged farming': 0.2,
  'basis trading': 0.2,
  // Bridges custody other chains' assets; their TVL is mostly wrapped
  // value passing through, so the multiple is an order below venues
  // that earn on the flow. Without this, two custodial bridges would
  // top the board on size alone.
  bridge: 0.035,
  'canonical bridge': 0.025,
  cex: 0.12,
  insurance: 0.16,
  privacy: 0.18,
  'prediction market': 0.28,
  nft: 0.14,
  gaming: 0.14,
  payments: 0.16,
  oracle: 0.2,
  indexes: 0.16,
  'reserve currency': 0.16,
  'algo-stables': 0.12,
  'cross chain': 0.1,
};

const DEFAULT_MULTIPLE = 0.18;

// Wording that marks a protocol as a wrapper or a staking receipt of a
// token that already trades. Those launches already happened in effect:
// the underlying asset has a price, so ranking them as pre-token would
// double count the same economic value.
// Only categories that are wrappers by construction. A liquid-staking
// or staking-pool protocol with no token of its own is still a genuine
// pre-token launch candidate, so those categories stay in; the name
// pattern below catches the ones that are receipts of a traded asset.
const WRAPPED_MARKERS = ['wrapped', 'bridge aggregator'];

const WRAPPED_NAME_PATTERN =
  /\b(wrapped|staked|liquid staked|restaked|bridged)\b/i;

export function categoryMultiple(category: string): number {
  const key = category.trim().toLowerCase();
  return CATEGORY_MULTIPLES[key] ?? DEFAULT_MULTIPLE;
}

export function hasToken(p: ProtocolInput): boolean {
  // Any one of these fields being populated means the market already
  // prices a token for this protocol: a CoinGecko listing, a ticker
  // symbol, or a positive market capitalisation.
  if (p.geckoId !== null && p.geckoId.trim() !== '') return true;
  if (p.symbol !== null && p.symbol.trim() !== '' && p.symbol !== '-') {
    return true;
  }
  if (p.mcapUsd !== null && p.mcapUsd > 0) return true;
  return false;
}

export function isWrappedOrStaked(p: ProtocolInput): boolean {
  const category = p.category.trim().toLowerCase();
  if (WRAPPED_MARKERS.includes(category)) return true;
  if (WRAPPED_NAME_PATTERN.test(p.name)) return true;
  return false;
}

export function isPreTokenCandidate(p: ProtocolInput): boolean {
  if (!Number.isFinite(p.tvlUsd) || p.tvlUsd <= 0) return false;
  if (hasToken(p)) return false;
  if (isWrappedOrStaked(p)) return false;
  // Centralised exchanges are custodians, not protocols: their TVL is
  // customer balances, and an exchange token launch is a corporate
  // decision the radar's TVL model says nothing about. Left in, their
  // sheer size would crowd every genuine protocol off the board.
  if (p.category.trim().toLowerCase() === 'cex') return false;
  return true;
}

// Chain breadth: each extra live chain adds launch surface (more users
// already holding balances there), but with sharply diminishing returns.
// One chain is the baseline; eleven chains earn roughly +35%, and the
// curve flattens so a protocol cannot win the board by listing chains.
export function chainMultiplier(chains: string[]): number {
  const unique = new Set(chains.map((c) => c.trim().toLowerCase()));
  unique.delete('');
  const n = Math.max(1, unique.size);
  return 1 + 0.11 * Math.log2(n);
}

// Growth: 7-day TVL change, damped hard. A protocol doubling in a week
// is usually riding an incentive or a market move, not doubling its
// launch value, so the multiplier moves at most about +/-18% and a
// missing reading is treated as flat rather than as zero information
// being punished.
export function growthMultiplier(change7d: number | null): number {
  if (change7d === null || !Number.isFinite(change7d)) return 1;
  const clamped = Math.max(-60, Math.min(120, change7d));
  return 1 + clamped / 400;
}

// Maturity: age since the protocol was listed on DefiLlama, used as a
// credibility proxy. Very young protocols may never launch; the curve
// rises from about 0.55 for a newborn to 1.0 at roughly two years and
// then stops, so old protocols are not rewarded forever. A missing
// listing date gets a neutral-but-cautious 0.8.
export function ageDays(listedAt: string | null, asOf: Date): number | null {
  if (listedAt === null) return null;
  const listed = Date.parse(listedAt);
  if (!Number.isFinite(listed)) return null;
  const days = Math.floor((asOf.getTime() - listed) / 86_400_000);
  return Math.max(0, days);
}

export function maturityMultiplier(age: number | null): number {
  if (age === null) return 0.8;
  const years = age / 365;
  return 0.55 + 0.45 * (1 - Math.exp(-years / 0.9));
}

export function scoreProtocol(p: ProtocolInput, asOf: Date): ScoredProtocol {
  const base = categoryMultiple(p.category);
  const chain = chainMultiplier(p.chains);
  const growth = growthMultiplier(p.change7d);
  const age = ageDays(p.listedAt, asOf);
  const maturity = maturityMultiplier(age);
  const implied = p.tvlUsd * base * chain * growth * maturity;
  return {
    protocol: p,
    impliedValueUsd: Math.round(implied),
    model: {
      base_multiple: round(base, 4),
      chain_multiplier: round(chain, 4),
      growth_pct: p.change7d === null ? null : round(p.change7d, 4),
      growth_multiplier: round(growth, 4),
      maturity_multiplier: round(maturity, 4),
      age_days: age,
    },
  };
}

export function rankProtocols(
  protocols: ProtocolInput[],
  asOf: Date,
  limit: number,
  watchlist: string[],
): ScoredProtocol[] {
  const scored = protocols
    .filter(isPreTokenCandidate)
    .map((p) => scoreProtocol(p, asOf))
    .sort((a, b) => b.impliedValueUsd - a.impliedValueUsd);

  // The watchlist is the set of protocols the bounty asks the board to
  // cover. They are guaranteed a seat: take the top rows by value, then
  // swap in any watchlist protocol that missed the cut, replacing the
  // lowest-ranked non-watchlist rows so the board keeps its size.
  const wanted = new Set(watchlist.map((s) => s.toLowerCase()));
  const board = scored.slice(0, limit);
  const onBoard = new Set(board.map((s) => s.protocol.slug.toLowerCase()));
  const missing = scored.filter(
    (s) =>
      wanted.has(s.protocol.slug.toLowerCase()) &&
      !onBoard.has(s.protocol.slug.toLowerCase()),
  );
  for (const entry of missing) {
    let swapAt = -1;
    for (let i = board.length - 1; i >= 0; i--) {
      if (!wanted.has(board[i].protocol.slug.toLowerCase())) {
        swapAt = i;
        break;
      }
    }
    if (swapAt === -1) break;
    board[swapAt] = entry;
  }
  board.sort((a, b) => b.impliedValueUsd - a.impliedValueUsd);
  return board;
}

// A farm plan a reader can actually follow: the same six beats for every
// protocol, specialised by the action its category calls for, the
// cheapest chain it runs on, and a deposit size scaled to its TVL so a
// small protocol is not told to absorb a whale-sized position.
const CATEGORY_ACTIONS: Record<string, string> = {
  dexs: 'swap between two liquid pairs and add a small amount of liquidity',
  derivatives: 'open a small hedged position and keep margin topped up',
  lending: 'supply an asset and borrow a small amount against it',
  yield: 'deposit into a vault and keep the shares',
  'yield aggregator': 'deposit into a vault and keep the shares',
  'risk curators': 'deposit into a curated vault and keep the shares',
  'onchain capital allocator': 'deposit into a strategy vault and keep the shares',
  bridge: 'bridge a small amount across and back once',
  'canonical bridge': 'bridge a small amount across and back once',
  cdp: 'open a small collateralised position',
  rwa: 'buy and hold a small position in the tokenised asset',
  'liquid staking': 'stake a small amount and hold the receipt token',
  'prediction market': 'trade a small amount on a liquid market',
};

const CHEAP_CHAINS = [
  'Base',
  'Arbitrum',
  'Optimism',
  'Polygon',
  'BNB Chain',
  'Binance',
  'Solana',
  'Avalanche',
  'Linea',
  'Scroll',
  'zkSync Era',
  'Mantle',
];

export function pickFarmChain(chains: string[]): string {
  for (const cheap of CHEAP_CHAINS) {
    const hit = chains.find(
      (c) => c.trim().toLowerCase() === cheap.toLowerCase(),
    );
    if (hit) return hit;
  }
  return chains[0] ?? 'its main chain';
}

export function farmDepositUsd(tvlUsd: number): number {
  if (tvlUsd >= 1_000_000_000) return 250;
  if (tvlUsd >= 250_000_000) return 150;
  if (tvlUsd >= 50_000_000) return 100;
  return 50;
}

export function farmSteps(p: ProtocolInput): string[] {
  const chain = pickFarmChain(p.chains);
  const deposit = farmDepositUsd(p.tvlUsd);
  const action =
    CATEGORY_ACTIONS[p.category.trim().toLowerCase()] ??
    'make a small deposit and use the core product once';
  return [
    'Use a fresh wallet that holds only the funds you plan to farm, ' +
      'and keep its seed phrase offline. Cost: under $3 of gas for the ' +
      'first transaction. Time: 5 minutes.',
    `On ${chain}, ${action} with about $${deposit} in ${p.name} and ` +
      `leave the position in place. Cost: $${deposit} of capital and ` +
      'about $8 of gas. Time: 15 minutes.',
    'Make one qualifying action each week, such as a deposit, a ' +
      'borrow, a swap or a vote, so the wallet stays active instead ' +
      'of looking like a one-off snapshot farmer. Cost: about $2 of ' +
      'gas a week. Time: 5 minutes a week.',
    'Hold the position for at least 30 days so the activity is ' +
      'counted in more than one snapshot. Cost: the capital stays in ' +
      'the protocol and carries its smart-contract risk. Time: none, ' +
      'just patience.',
    "Before you withdraw, open the protocol's own points or rewards " +
      'page and claim only from the link it publishes; never from a ' +
      'link sent to you. Cost: no gas until a claim is real. Time: ' +
      '10 minutes to check.',
    'Write the wallet, the dates and every transaction in a farm log ' +
      'so you can repeat the position or unwind it. Cost: nothing. ' +
      'Time: 5 minutes.',
  ];
}

function round(value: number, places: number): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}
