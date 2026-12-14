// Token Launch Radar entry point.
//
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
//
// Reads the sealed DefiLlama snapshot, ranks the pre-token protocols in
// it with the radar-2-category-chain model (lib/model.ts), and writes
// everything the dashboard and the bounty need into the output
// directory:
//
//   board.json    the ranked rows, machine readable
//   data.js       the same rows as window.BOARD for the static page
//   dashboard/    index.html, app.js and app.css, copied from source
//   screenshots/  copied through when present next to this file
//   dossier.json  buildDossier() over the output directory
//
// Node 22.18 or later runs this TypeScript directly; there are no
// dependencies to install and no network access at run time. The
// snapshot is the only input, so a run is fully reproducible: same
// snapshot in, same board out.

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  farmSteps,
  rankProtocols,
  type ProtocolInput,
  type ScoredProtocol,
} from './lib/model.ts';
import {
  buildDossier,
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
} from './vendor/makefun-board.ts';

const BOARD_ROWS = 200;
const HERE = dirname(fileURLToPath(import.meta.url));

interface Snapshot {
  asOf: Date;
  protocols: ProtocolInput[];
  watchlist: string[];
}

interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: string;
  age_days: number | null;
  implied_value_usd: number;
  model: ScoredProtocol['model'];
  farm_steps: string[];
}

function parseArgs(argv: string[]): { input: string } {
  let input: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--input') {
      input = argv[++i] ?? null;
    } else if (arg.startsWith('--input=')) {
      input = arg.slice('--input='.length);
    } else if (arg === '--help' || arg === '-h') {
      console.log('usage: node main.ts --input <snapshot.json>');
      console.log('output directory: $MAKEFUN_OUTPUT_DIR (default .)');
      process.exit(0);
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (input === null || input === '') {
    const inputDir = process.env.MAKEFUN_INPUT_DIR;
    if (!inputDir) throw new Error('missing --input <snapshot.json>');
    input = join(inputDir, 'snapshot.json');
  }
  return { input };
}

// The snapshot is sealed, but field spellings have drifted across
// DefiLlama exports (tvl vs tvl_usd, change_7d vs change7d, listedAt vs
// listed_at). Read every field through a tolerant accessor so a renamed
// key degrades to a missing value instead of crashing the run.
function pick(record: Record<string, unknown>, names: string[]): unknown {
  for (const name of names) {
    if (name in record && record[name] !== undefined) return record[name];
  }
  return null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asString(value: unknown): string | null {
  if (typeof value === 'string' && value.trim() !== '') return value;
  return null;
}

function asChains(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((c): c is string => typeof c === 'string');
  }
  if (typeof value === 'string' && value.trim() !== '') return [value];
  return [];
}

function toProtocol(raw: unknown): ProtocolInput | null {
  if (raw === null || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const slug = asString(pick(record, ['slug', 'id']));
  const name = asString(pick(record, ['name', 'protocol']));
  const tvl = asNumber(pick(record, ['tvl_usd', 'tvl', 'tvlUsd']));
  if (slug === null || name === null || tvl === null) return null;
  const listedRaw = pick(record, ['listed_at', 'listedAt', 'listed']);
  return {
    slug,
    name,
    category: asString(pick(record, ['category'])) ?? 'Other',
    chains: asChains(pick(record, ['chains', 'chain'])),
    tvlUsd: tvl,
    change7d: asNumber(pick(record, ['change_7d', 'change7d', 'change_7day'])),
    mcapUsd: asNumber(pick(record, ['mcap_usd', 'mcap', 'marketCap'])),
    listedAt:
      typeof listedRaw === 'number'
        ? new Date(listedRaw * 1000).toISOString().slice(0, 10)
        : asString(listedRaw),
    geckoId: asString(pick(record, ['gecko_id', 'geckoId', 'coingecko_id'])),
    symbol: asString(pick(record, ['symbol', 'ticker'])),
  };
}

function loadSnapshot(path: string): Snapshot {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  let rawProtocols: unknown[] = [];
  let watchlist: string[] = [];
  let asOf = new Date();

  if (Array.isArray(parsed)) {
    rawProtocols = parsed;
  } else if (parsed !== null && typeof parsed === 'object') {
    const record = parsed as Record<string, unknown>;
    const list = pick(record, ['protocols', 'data', 'rows']);
    if (Array.isArray(list)) rawProtocols = list;
    const watch = pick(record, ['watchlist', 'watch_list']);
    if (Array.isArray(watch)) {
      watchlist = watch.filter((s): s is string => typeof s === 'string');
    }
    const asOfRaw = asString(pick(record, ['as_of', 'asOf', 'fetched_at']));
    if (asOfRaw !== null) {
      const when = Date.parse(asOfRaw);
      if (Number.isFinite(when)) asOf = new Date(when);
    }
  }

  const protocols = rawProtocols
    .map(toProtocol)
    .filter((p): p is ProtocolInput => p !== null);
  if (protocols.length === 0) {
    throw new Error(`no protocols could be read from ${path}`);
  }
  return { asOf, protocols, watchlist };
}

function toRow(scored: ScoredProtocol, rank: number): BoardRow {
  const p = scored.protocol;
  return {
    rank,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: Math.round(p.tvlUsd),
    change_7d: p.change7d,
    mcap_usd: p.mcapUsd,
    listed_at: p.listedAt,
    gecko_id: p.geckoId,
    symbol: p.symbol,
    token_status: 'pre-token',
    age_days: scored.model.age_days,
    implied_value_usd: scored.impliedValueUsd,
    model: scored.model,
    farm_steps: farmSteps(p),
  };
}

function copyIfPresent(from: string, to: string): boolean {
  if (!existsSync(from)) return false;
  mkdirSync(dirname(to), { recursive: true, mode: 0o755 });
  copyFileSync(from, to);
  chmodSync(to, 0o644);
  return true;
}

function stageDashboard(outDir: string): void {
  // The dashboard source lives next to this file; the output copy is
  // what buildDossier reads and what a reader opens. data.js sits one
  // level above dashboard/ because index.html loads ../data.js.
  for (const file of ['index.html', 'app.js', 'app.css']) {
    copyIfPresent(join(HERE, 'dashboard', file), join(outDir, 'dashboard', file));
  }
  for (const shot of ['1-board.png', '2-detail.png', '3-filtered.png']) {
    copyIfPresent(join(HERE, 'screenshots', shot), join(outDir, 'screenshots', shot));
  }
}

function main(): void {
  const { input } = parseArgs(process.argv.slice(2));
  const outDir = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '.');
  mkdirSync(outDir, { recursive: true });

  const snapshot = loadSnapshot(resolve(input));
  const ranked = rankProtocols(
    snapshot.protocols,
    snapshot.asOf,
    BOARD_ROWS,
    snapshot.watchlist,
  );
  const rows = ranked.map((scored, index) => toRow(scored, index + 1));

  const covered = snapshot.watchlist.filter((slug) =>
    rows.some((row) => row.slug.toLowerCase() === slug.toLowerCase()),
  ).length;

  writeFileSync(
    join(outDir, 'board.json'),
    JSON.stringify({ rows }) + '\n',
  );
  writeFileSync(
    join(outDir, 'data.js'),
    'window.BOARD = ' + JSON.stringify(rows) + ';\n',
  );

  stageDashboard(outDir);

  const dossier = buildDossier(outDir, {
    text_max_bytes: DOSSIER_MAX_BYTES,
    screenshots: { max: DOSSIER_MAX_IMAGES, max_bytes: DOSSIER_MAX_BYTES },
    dashboard: { max_files: 16, max_bytes: DOSSIER_MAX_BYTES },
  });
  writeFileSync(join(outDir, 'dossier.json'), dossier);

  const top = rows[0];
  console.log(
    `board: ${rows.length} rows from ${snapshot.protocols.length} protocols, ` +
      `watchlist ${covered}/${snapshot.watchlist.length} covered`,
  );
  if (top) {
    console.log(
      `top: ${top.name} implied $${top.implied_value_usd.toLocaleString('en-US')}`,
    );
  }
  console.log(`wrote board.json, data.js, dashboard/, dossier.json to ${outDir}`);
}

main();
