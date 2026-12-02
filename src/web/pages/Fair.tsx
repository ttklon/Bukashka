import { useEffect, useState } from 'react';
import { Bomb, Check, Copy, Gem, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import type { CaseDetails, CaseItem, FairReceipt, SeedArchiveEntry } from '../../shared/types.ts';
import { fairReceiptMessage, seedForReceipt } from '../../shared/fair-receipts.ts';
import { pickCaseItem, unitFromHex, wearFromFloat } from '../../shared/provable.ts';
import { contractFactor } from '../../shared/economy.ts';
import { PLINKO_TABLES, plinkoMultiplier, type PlinkoRisk } from '../../shared/plinko.ts';
import { diceMultiplier, diceThreshold, diceWin, type DiceDirection } from '../../shared/dice.ts';
import { CRASH, crashPointFromHex } from '../../shared/crash.ts';
import { wheelChance, wheelIndex, wheelSegments } from '../../shared/wheel.ts';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { useApp } from '../state.tsx';
import { useEconomy } from '../lib/economy.ts';

const upgradeSnippet = (edgePercent: number) => `fairChance = stakeValue / target.price
chance     = clamp(fairChance * (1 - EDGE), 0.01, 0.9)   // EDGE = ${edgePercent}%
roll   = HMAC_SHA256(serverSeed, clientSeed + ":" + nonce + ":upgrade:" + targetId)
u      = int(roll[0..8], 16) / 2^32

u < chance -> желаемый предмет падает в инвентарь
иначе      -> предметы из набора списываются`;

const contractSnippet = (lowPercent: number, highPercent: number) => `roll   = HMAC_SHA256(serverSeed, clientSeed + ":" + nonce + ":contract:" + stakeValue)
u      = int(roll[0..8], 16) / 2^32
factor = ${(lowPercent / 100).toFixed(2)} + ${((highPercent - lowPercent) / 100).toFixed(2)} * u   // ${lowPercent}–${highPercent}% от суммы набора, в среднем ${Math.round((lowPercent + highPercent) / 2)}%
price  = round(stakeValue * factor)
item   = ближайший предмет каталога к price`;

const battleSnippet = `seed   = 32 случайных байта на баттл
seedHash = SHA256(seed)            // публикуется при создании лобби
roll   = HMAC_SHA256(seed, battleId + ":" + seatIndex + ":" + caseId)
u      = int(roll[0..8], 16) / 2^32
item   = drawItem(case, roll, u)   // та же формула, что и на кейсах

победитель = максимум суммы цен скинов; при равенстве — старший roll
seed публикуется после финала, хеш — до него`;

const snippet = `roll = HMAC_SHA256(serverSeed, clientSeed + ":" + nonce + ":" + caseId)
u    = int(roll[0..8], 16) / 2^32

u < 0.800   -> армейское      80,0%
u < 0.955   -> запрещённое    15,5%
u < 0.989   -> засекреченное   3,4%
u < 0.997   -> тайное          0,8%
u < 1.000   -> ★ редкое        0,3%`;

interface FairStats {
  generatedAt: string;
  opens: number;
  wagered: number;
  won: number;
  rtp: number | null;
  ticketSpace?: number;
  caseRtp30d?: { id: string; name: string; opens: number; publishedRtp: number; realizedRtp: number }[];
  users: number;
  players: number;
  inventoryValue: number;
  biggest: number;
  prices: { kind: string; updatedAt: string | null; source: string };
}

interface FairState {
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  receipts?: FairReceipt[];
  seeds?: SeedArchiveEntry[];
}

async function hmacHex(key: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Пересчёт ролла прямо в браузере: серверу верить не нужно, алгоритм тот же. */

/** Проверка мин: тот же HMAC и перемешивание, что на сервере, но целиком в браузере. */
function MinesVerifier() {
  const [serverSeed, setServerSeed] = useState('');
  const [clientSeed, setClientSeed] = useState('');
  const [nonce, setNonce] = useState('1');
  const [stake, setStake] = useState('100');
  const [mineCount, setMineCount] = useState('3');
  const [hashInput, setHashInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ roll: string; mines: number[]; hashOk: boolean | null } | null>(null);

  const verify = async () => {
    setError('');
    setResult(null);
    const seed = serverSeed.trim();
    const client = clientSeed.trim();
    const index = Math.round(Number(nonce));
    const amount = Math.round(Number(stake));
    const mines = Math.round(Number(mineCount));
    if (!seed || !client) return setError('Нужны оба сида: раскрытый серверный и ваш клиентский');
    if (!Number.isInteger(index) || index < 0) return setError('Nonce — целое число от 0');
    if (!Number.isFinite(amount) || amount <= 0) return setError('Ставка — положительное число');
    if (!Number.isInteger(mines) || mines < 1 || mines > 24) return setError('Мин — от 1 до 24');
    setBusy(true);
    try {
      const roll = await hmacHex(seed, `${client}:${index}:mines:${amount}:${mines}`);
      const order = Array.from({ length: 25 }, (_, cell) => cell);
      let state = roll;
      for (let cursor = order.length - 1; cursor > 0; cursor -= 1) {
        state = await sha256Hex(state);
        const unit = parseInt(state.slice(0, 8), 16) / 0x1_0000_0000;
        const swapWith = Math.floor(unit * (cursor + 1));
        [order[cursor], order[swapWith]] = [order[swapWith], order[cursor]];
      }
      const layout = order.slice(0, mines).sort((a, b) => a - b);
      const expected = hashInput.trim().toLowerCase();
      const hashOk = expected ? (await sha256Hex(seed)) === expected : null;
      setResult({ roll, mines: layout, hashOk });
    } catch {
      setError('Не удалось посчитать — проверьте поля');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel fairVerifier">
      <h3>Проверить раунд мин</h3>
      <p className="sectionNote">
        Введите раскрытый серверный сид, свой сид, nonce, ставку и число мин. Браузер повторит HMAC и
        перемешивание — позиции должны совпасть с полем.
      </p>
      <div className="fairVerifierGrid">
        <label className="field"><span>Серверный сид</span><input value={serverSeed} onChange={(event) => setServerSeed(event.target.value)} placeholder="раскрытый seed" /></label>
        <label className="field"><span>Ваш сид</span><input value={clientSeed} onChange={(event) => setClientSeed(event.target.value)} /></label>
        <label className="field"><span>Nonce</span><input type="number" min="0" value={nonce} onChange={(event) => setNonce(event.target.value)} /></label>
        <label className="field"><span>Ставка</span><input type="number" min="1" value={stake} onChange={(event) => setStake(event.target.value)} /></label>
        <label className="field"><span>Мин</span><input type="number" min="1" max="24" value={mineCount} onChange={(event) => setMineCount(event.target.value)} /></label>
        <label className="field"><span>Хеш сида (необязательно)</span><input value={hashInput} onChange={(event) => setHashInput(event.target.value)} placeholder="sha256 серверного сида" /></label>
      </div>
      <div className="fairVerifierActions">
        <button className="btn btnPrimary" onClick={() => void verify()} disabled={busy}>
          {busy ? 'Считаем…' : 'Проверить'}
        </button>
        {result && (
          <span className={result.hashOk === false ? 'fairBad' : 'fairGood'}>
            {result.hashOk === null ? 'ролл посчитан' : result.hashOk ? 'хеш сида совпал' : 'хеш сида не совпал'}
          </span>
        )}
      </div>
      {error && <p className="fairBad">{error}</p>}
      {result && (
        <>
          <div className="fairMinesGrid">
            {Array.from({ length: 25 }, (_, cell) => {
              const isMine = result.mines.includes(cell);
              return (
                <span key={cell} className={`fairMineCell${isMine ? ' isMine' : ''}`} title={isMine ? 'мина' : 'безопасно'}>
                  {isMine ? <Bomb size={15} /> : <Gem size={15} />}
                </span>
              );
            })}
          </div>
          <pre className="codeBlock">roll = {result.roll}</pre>
        </>
      )}
    </div>
  );
}

/** Плинко: 12 бит ролла → путь, слот и множитель; риск и ставка входят в контекст. */
function PlinkoVerifier({ edge }: { edge: number }) {
  const [serverSeed, setServerSeed] = useState('');
  const [clientSeed, setClientSeed] = useState('');
  const [nonce, setNonce] = useState('1');
  const [stake, setStake] = useState('100');
  const [risk, setRisk] = useState<PlinkoRisk>('medium');
  const [hashInput, setHashInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    roll: string;
    path: ('left' | 'right')[];
    slot: number;
    multiplier: number;
    hashOk: boolean | null;
  } | null>(null);

  const verify = async () => {
    setError('');
    setResult(null);
    const seed = serverSeed.trim();
    const client = clientSeed.trim();
    const index = Math.round(Number(nonce));
    const amount = Math.round(Number(stake));
    if (!seed || !client) return setError('Нужны оба сида: раскрытый серверный и ваш клиентский');
    if (!Number.isInteger(index) || index < 0) return setError('Nonce — целое число от 0');
    if (!Number.isFinite(amount) || amount <= 0) return setError('Ставка — положительное число');
    setBusy(true);
    try {
      const roll = await hmacHex(seed, `${client}:${index}:plinko:${amount}:${risk}`);
      const path: ('left' | 'right')[] = [];
      let slot = 0;
      for (let row = 0; row < 12; row += 1) {
        const right = (parseInt(roll.slice(row * 2, row * 2 + 2), 16) & 1) === 1;
        path.push(right ? 'right' : 'left');
        if (right) slot += 1;
      }
      const expected = hashInput.trim().toLowerCase();
      const hashOk = expected ? (await sha256Hex(seed)) === expected : null;
      setResult({ roll, path, slot, multiplier: plinkoMultiplier(risk, slot, edge), hashOk });
    } catch {
      setError('Не удалось посчитать — проверьте поля');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel fairVerifier">
      <h3>Проверить дроп плинко</h3>
      <p className="sectionNote">
        Ставка и риск входят в HMAC-контекст, а 12 бит ролла задают путь. Введите раскрытый серверный сид,
        свой сид, nonce, ставку и риск — браузер покажет тот же слот и множитель.
      </p>
      <div className="fairVerifierGrid">
        <label className="field"><span>Серверный сид</span><input value={serverSeed} onChange={(event) => setServerSeed(event.target.value)} placeholder="раскрытый seed" /></label>
        <label className="field"><span>Ваш сид</span><input value={clientSeed} onChange={(event) => setClientSeed(event.target.value)} /></label>
        <label className="field"><span>Nonce</span><input type="number" min="0" value={nonce} onChange={(event) => setNonce(event.target.value)} /></label>
        <label className="field"><span>Ставка</span><input type="number" min="1" value={stake} onChange={(event) => setStake(event.target.value)} /></label>
        <label className="field">
          <span>Риск</span>
          <select value={risk} onChange={(event) => setRisk(event.target.value as PlinkoRisk)}>
            <option value="low">низкий</option>
            <option value="medium">средний</option>
            <option value="high">высокий</option>
          </select>
        </label>
        <label className="field"><span>Хеш сида (необязательно)</span><input value={hashInput} onChange={(event) => setHashInput(event.target.value)} placeholder="sha256 серверного сида" /></label>
      </div>
      <div className="fairVerifierActions">
        <button className="btn btnPrimary" onClick={() => void verify()} disabled={busy}>
          {busy ? 'Считаем…' : 'Проверить'}
        </button>
        {result && (
          <span className={result.hashOk === false ? 'fairBad' : 'fairGood'}>
            {result.hashOk === null ? 'путь посчитан' : result.hashOk ? 'хеш сида совпал' : 'хеш сида не совпал'}
          </span>
        )}
      </div>
      {error && <p className="fairBad">{error}</p>}
      {result && (
        <>
          <div className="fairPlinkoPath" aria-label="Путь шарика">
            {result.path.map((step, index) => (
              <span key={index} className={step}>{step === 'right' ? '→' : '←'}</span>
            ))}
          </div>
          <div className="fairPlinkoSlots">
            {PLINKO_TABLES[risk].map((_value, slot) => {
              const value = plinkoMultiplier(risk, slot, edge);
              return (
                <span key={slot} className={slot === result.slot ? 'isWin' : ''}>{value >= 10 ? Math.round(value) : value.toFixed(2)}×</span>
              );
            })}
          </div>
          <pre className="codeBlock">roll = {result.roll}{'\n'}слот = {result.slot} · множитель = ×{result.multiplier}</pre>
        </>
      )}
    </div>
  );
}

/** Кости: тот же HMAC, тот же ролл 0–99,99 и та же граница, что на сервере. */
function DiceVerifier({ edge }: { edge: number }) {
  const [serverSeed, setServerSeed] = useState('');
  const [clientSeed, setClientSeed] = useState('');
  const [nonce, setNonce] = useState('1');
  const [stake, setStake] = useState('100');
  const [chance, setChance] = useState('50');
  const [direction, setDirection] = useState<DiceDirection>('under');
  const [hashInput, setHashInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    roll: number;
    threshold: number;
    win: boolean;
    multiplier: number;
    hashOk: boolean | null;
  } | null>(null);

  const verify = async () => {
    setError('');
    setResult(null);
    const seed = serverSeed.trim();
    const client = clientSeed.trim();
    const index = Math.round(Number(nonce));
    const amount = Math.round(Number(stake));
    const percent = Math.round(Number(chance));
    if (!seed || !client) return setError('Нужны оба сида: раскрытый серверный и ваш клиентский');
    if (!Number.isInteger(index) || index < 0) return setError('Nonce — целое число от 0');
    if (!Number.isFinite(amount) || amount <= 0) return setError('Ставка — положительное число');
    if (!Number.isInteger(percent) || percent < 2 || percent > 95) return setError('Шанс — целое от 2 до 95 %');
    setBusy(true);
    try {
      const rollHex = await hmacHex(seed, `${client}:${index}:dice:${amount}:${percent}:${direction}`);
      const unit = parseInt(rollHex.slice(0, 8), 16) / 0x1_0000_0000;
      const roll = Math.min(99.99, Math.round(unit * 10_000) / 100);
      const expected = hashInput.trim().toLowerCase();
      const hashOk = expected ? (await sha256Hex(seed)) === expected : null;
      setResult({
        roll,
        threshold: diceThreshold(direction, percent),
        win: diceWin(direction, percent, roll),
        multiplier: diceMultiplier(percent, edge),
        hashOk,
      });
    } catch {
      setError('Не удалось посчитать — проверьте поля');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel fairVerifier">
      <h3>Проверить бросок костей</h3>
      <p className="sectionNote">
        Ставка, шанс и сторона входят в HMAC-контекст. Браузер повторит ролл и покажет, попал ли он в
        выигрышную зону.
      </p>
      <div className="fairVerifierGrid">
        <label className="field"><span>Серверный сид</span><input value={serverSeed} onChange={(event) => setServerSeed(event.target.value)} placeholder="раскрытый seed" /></label>
        <label className="field"><span>Ваш сид</span><input value={clientSeed} onChange={(event) => setClientSeed(event.target.value)} /></label>
        <label className="field"><span>Nonce</span><input type="number" min="0" value={nonce} onChange={(event) => setNonce(event.target.value)} /></label>
        <label className="field"><span>Ставка</span><input type="number" min="1" value={stake} onChange={(event) => setStake(event.target.value)} /></label>
        <label className="field"><span>Шанс, %</span><input type="number" min="2" max="95" value={chance} onChange={(event) => setChance(event.target.value)} /></label>
        <label className="field">
          <span>Сторона</span>
          <select value={direction} onChange={(event) => setDirection(event.target.value as DiceDirection)}>
            <option value="under">меньше</option>
            <option value="over">больше</option>
          </select>
        </label>
        <label className="field"><span>Хеш сида (необязательно)</span><input value={hashInput} onChange={(event) => setHashInput(event.target.value)} placeholder="sha256 серверного сида" /></label>
      </div>
      <div className="fairVerifierActions">
        <button className="btn btnPrimary" onClick={() => void verify()} disabled={busy}>
          {busy ? 'Считаем…' : 'Проверить'}
        </button>
        {result && (
          <span className={result.hashOk === false ? 'fairBad' : 'fairGood'}>
            {result.hashOk === null ? 'ролл посчитан' : result.hashOk ? 'хеш сида совпал' : 'хеш сида не совпал'}
          </span>
        )}
      </div>
      {error && <p className="fairBad">{error}</p>}
      {result && (
        <>
          <div className="fairDiceResult">
            <b>{result.roll.toFixed(2)}</b>
            <span className={result.win ? 'fairGood' : 'fairBad'}>
              {result.win ? 'выигрыш' : 'мимо'} · {direction === 'under' ? '<' : '≥'} {result.threshold} · ×{result.multiplier.toFixed(2)}
            </span>
          </div>
          <div className="fairDiceTrack">
            <span
              className="fairDiceZone"
              style={direction === 'under' ? { left: 0, width: `${Number(chance)}%` } : { left: `${100 - Number(chance)}%`, width: `${Number(chance)}%` }}
            />
            <span className="fairDiceMarker" style={{ left: `${result.roll}%` }} />
          </div>
        </>
      )}
    </div>
  );
}


/** Колесо: тот же HMAC, тот же взвешенный выбор сектора и та же маржа. */
function WheelVerifier({ edge }: { edge: number }) {
  const [serverSeed, setServerSeed] = useState('');
  const [clientSeed, setClientSeed] = useState('');
  const [nonce, setNonce] = useState('1');
  const [stake, setStake] = useState('100');
  const [hashInput, setHashInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    index: number;
    multiplier: number;
    chance: number;
    roll: string;
    hashOk: boolean | null;
  } | null>(null);

  const verify = async () => {
    setError('');
    setResult(null);
    const seed = serverSeed.trim();
    const client = clientSeed.trim();
    const index = Math.round(Number(nonce));
    const amount = Math.round(Number(stake));
    if (!seed || !client) return setError('Нужны оба сида: раскрытый серверный и ваш клиентский');
    if (!Number.isInteger(index) || index < 0) return setError('Nonce — целое число от 0');
    if (!Number.isFinite(amount) || amount <= 0) return setError('Ставка — положительное число');
    setBusy(true);
    try {
      const rollHex = await hmacHex(seed, `${client}:${index}:wheel:${amount}`);
      const segments = wheelSegments(edge);
      const selected = wheelIndex(rollHex, segments);
      const expected = hashInput.trim().toLowerCase();
      const hashOk = expected ? (await sha256Hex(seed)) === expected : null;
      setResult({
        index: selected,
        multiplier: segments[selected]?.multiplier ?? 0,
        chance: wheelChance(segments[selected]),
        roll: rollHex,
        hashOk,
      });
    } catch {
      setError('Не удалось посчитать — проверьте поля');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel fairVerifier">
      <h3>Проверить спин колеса</h3>
      <p className="sectionNote">
        Ставка и nonce входят в HMAC-контекст. Браузер раскладывает первые 8 символов ролла по весам секторов и
        показывает, какой множитель выпал.
      </p>
      <div className="fairVerifierGrid">
        <label className="field"><span>Серверный сид</span><input value={serverSeed} onChange={(event) => setServerSeed(event.target.value)} placeholder="раскрытый seed" /></label>
        <label className="field"><span>Ваш сид</span><input value={clientSeed} onChange={(event) => setClientSeed(event.target.value)} /></label>
        <label className="field"><span>Nonce</span><input type="number" min="0" value={nonce} onChange={(event) => setNonce(event.target.value)} /></label>
        <label className="field"><span>Ставка</span><input type="number" min="1" value={stake} onChange={(event) => setStake(event.target.value)} /></label>
        <label className="field"><span>Хеш сида (необязательно)</span><input value={hashInput} onChange={(event) => setHashInput(event.target.value)} placeholder="sha256 серверного сида" /></label>
      </div>
      <div className="fairVerifierActions">
        <button className="btn btnPrimary" onClick={() => void verify()} disabled={busy}>
          {busy ? 'Считаем…' : 'Проверить'}
        </button>
        {result && (
          <span className={result.hashOk === false ? 'fairBad' : 'fairGood'}>
            {result.hashOk === null ? 'сектор посчитан' : result.hashOk ? 'хеш сида совпал' : 'хеш сида не совпал'}
          </span>
        )}
      </div>
      {error && <p className="fairBad">{error}</p>}
      {result && (
        <>
          <div className="fairDiceResult">
            <b>{result.multiplier > 0 ? `×${result.multiplier.toFixed(2)}` : 'мимо'}</b>
            <span className={result.multiplier > 0 ? 'fairGood' : 'fairBad'}>
              сектор {result.index + 1} · шанс {result.chance}% · HMAC {result.roll.slice(0, 12)}…
            </span>
          </div>
          <div className="wheelFairStrip" aria-hidden="true">
            {wheelSegments(edge).map((segment, index) => (
              <span key={index} className={index === result.index ? 'isHit' : ''}>
                {segment.multiplier > 0 ? `×${segment.multiplier.toFixed(2)}` : '0'}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function CrashVerifier({ edge }: { edge: number }) {
  const [serverSeed, setServerSeed] = useState('');
  const [clientSeed, setClientSeed] = useState('');
  const [nonce, setNonce] = useState('1');
  const [roundId, setRoundId] = useState('');
  const [hashInput, setHashInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ roll: string; crashPoint: number; hashOk: boolean | null } | null>(null);

  const verify = async () => {
    setError('');
    setResult(null);
    const seed = serverSeed.trim();
    const client = clientSeed.trim();
    const index = Math.round(Number(nonce));
    const id = roundId.trim();
    if (!seed || !client) return setError('Нужны оба сида: раскрытый серверный и ваш клиентский');
    if (!Number.isInteger(index) || index < 0) return setError('Nonce — целое число от 0');
    if (!id) return setError('Вставьте id раунда из ответа кэшаута');
    setBusy(true);
    try {
      const roll = await hmacHex(seed, `${client}:${index}:crash:${id}`);
      const expected = hashInput.trim().toLowerCase();
      const hashOk = expected ? (await sha256Hex(seed)) === expected : null;
      setResult({ roll, crashPoint: crashPointFromHex(roll, edge), hashOk });
    } catch {
      setError('Не удалось посчитать — проверьте поля');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel fairVerifier">
      <h3>Проверить точку краша</h3>
      <p className="sectionNote">
        Контекст раунда — его id. HMAC даёт первые 8 hex, из них выводится точка:
        2³² / (int + 1), с маржой {Math.round(edge * 100)} % и потолком ×{CRASH.maxMultiplier}.
      </p>
      <div className="fairVerifierGrid">
        <label className="field"><span>Серверный сид</span><input value={serverSeed} onChange={(event) => setServerSeed(event.target.value)} placeholder="раскрытый seed" /></label>
        <label className="field"><span>Ваш сид</span><input value={clientSeed} onChange={(event) => setClientSeed(event.target.value)} /></label>
        <label className="field"><span>Nonce</span><input type="number" min="0" value={nonce} onChange={(event) => setNonce(event.target.value)} /></label>
        <label className="field"><span>ID раунда</span><input value={roundId} onChange={(event) => setRoundId(event.target.value)} placeholder="uuid из ответа" /></label>
        <label className="field"><span>Хеш сида (необязательно)</span><input value={hashInput} onChange={(event) => setHashInput(event.target.value)} placeholder="sha256 серверного сида" /></label>
      </div>
      <div className="fairVerifierActions">
        <button className="btn btnPrimary" onClick={() => void verify()} disabled={busy}>
          {busy ? 'Считаем…' : 'Проверить'}
        </button>
        {result && (
          <span className={result.hashOk === false ? 'fairBad' : 'fairGood'}>
            {result.hashOk === null ? 'точка посчитана' : result.hashOk ? 'хеш сида совпал' : 'хеш сида не совпал'}
          </span>
        )}
      </div>
      {error && <p className="fairBad">{error}</p>}
      {result && (
        <div className="fairDiceResult">
          <b>×{result.crashPoint.toFixed(2)}</b>
          <span className="fairGood">точка краша · HMAC {result.roll.slice(0, 12)}…</span>
        </div>
      )}
    </div>
  );
}

function RollVerifier() {
  const [cases, setCases] = useState<{ id: string; name: string }[]>([]);
  const [caseId, setCaseId] = useState('');
  const [serverSeed, setServerSeed] = useState('');
  const [clientSeed, setClientSeed] = useState('');
  const [nonce, setNonce] = useState('1');
  const [expectedHash, setExpectedHash] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    roll: string;
    item: CaseItem;
    wear: ReturnType<typeof wearFromFloat>;
    float: number;
    hashOk: boolean | null;
  } | null>(null);

  useEffect(() => {
    void api
      .get<{ cases: { id: string; name: string }[] }>('/api/cases')
      .then((data) => {
        setCases(data.cases);
        setCaseId((current) => current || data.cases[0]?.id || '');
      })
      .catch(() => undefined);
  }, []);

  const verify = async () => {
    setError('');
    setResult(null);
    const seed = serverSeed.trim();
    const client = clientSeed.trim();
    const index = Math.round(Number(nonce));
    if (!seed || !client) return setError('Нужны оба сида: раскрытый серверный и ваш клиентский');
    if (!Number.isInteger(index) || index < 0) return setError('Nonce — целое число от 0');
    if (!caseId) return setError('Выберите кейс');
    setBusy(true);
    try {
      const details = await api.get<CaseDetails>(`/api/cases/${caseId}`);
      const roll = await hmacHex(seed, `${client}:${index}:${caseId}`);
      const item = pickCaseItem(details.contents, roll);
      if (!item) return setError('В кейсе нет предметов для расчёта');
      const float = Math.min(0.9999, Math.max(0.0001, unitFromHex(roll, 2)));
      let hashOk: boolean | null = null;
      if (expectedHash.trim()) {
        hashOk = (await sha256Hex(seed)) === expectedHash.trim().toLowerCase();
      }
      setResult({ roll, item, wear: wearFromFloat(float), float, hashOk });
    } catch (unknownError) {
      setError(unknownError instanceof ApiError ? unknownError.message : 'Не получилось пересчитать');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="section verifySection" aria-labelledby="verify-title">
      <div className="sectionHead">
        <div>
          <span className="eyebrow">Проверка</span>
          <h2 className="sectionTitle" id="verify-title">
            Пересчитайте ролл сами
          </h2>
        </div>
        <p className="sectionHint">HMAC считается в вашем браузере через Web Crypto — сервер не участвует.</p>
      </div>

      <div className="verifyCard">
        <div className="verifyForm">
          <label className="field">
            <span>Кейс</span>
            <select value={caseId} onChange={(event) => setCaseId(event.target.value)}>
              {cases.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Раскрытый серверный сид</span>
            <input
              value={serverSeed}
              onChange={(event) => setServerSeed(event.target.value)}
              placeholder="64 hex-символа"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span>Клиентский сид</span>
            <input
              value={clientSeed}
              onChange={(event) => setClientSeed(event.target.value)}
              placeholder="из профиля или старый"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <label className="field verifyNonce">
            <span>Nonce</span>
            <input inputMode="numeric" value={nonce} onChange={(event) => setNonce(event.target.value)} />
          </label>
          <label className="field">
            <span>sha256(сида) из профиля · необязательно</span>
            <input
              value={expectedHash}
              onChange={(event) => setExpectedHash(event.target.value)}
              placeholder="проверим, что сид ваш"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <button className="btn btnGreen verifyButton" onClick={() => void verify()} disabled={busy}>
            <Search size={15} /> {busy ? 'Считаем…' : 'Пересчитать'}
          </button>
        </div>

        {error && <p className="verifyError">{error}</p>}

        {result && (
          <div className="verifyResult">
            <div className="verifyHash">
              <span>roll = HMAC_SHA256(serverSeed, clientSeed:nonce:caseId)</span>
              <code>{result.roll}</code>
              {result.hashOk !== null && (
                <em className={result.hashOk ? 'verifyOk' : 'verifyBad'}>
                  {result.hashOk ? 'sha256(сида) совпал с указанным' : 'sha256(сида) не совпал — это другой сид'}
                </em>
              )}
            </div>
            <div className="verifyItem">
              <img loading="lazy" decoding="async" src={result.item.skin.image} alt="" />
              <div>
                <b>{result.item.skin.name}</b>
                <span>
                  {result.item.tier} · {result.wear} · float {result.float.toFixed(6)}
                </span>
                <em>{money(result.item.price)} ₽ в каталоге</em>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/** Раскладка: один ролл задаёт множитель, цену цели и, значит, ближайший предмет. */
function ContractVerifier() {
  const economy = useEconomy();
  const [serverSeed, setServerSeed] = useState('');
  const [clientSeed, setClientSeed] = useState('');
  const [nonce, setNonce] = useState('1');
  const [stakeValue, setStakeValue] = useState('');
  const [expectedHash, setExpectedHash] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    roll: string;
    factor: number;
    targetPrice: number;
    hashOk: boolean | null;
  } | null>(null);

  const verify = async () => {
    setError('');
    setResult(null);
    const seed = serverSeed.trim();
    const client = clientSeed.trim();
    const index = Math.round(Number(nonce));
    const stake = Math.round(Number(stakeValue));
    if (!seed || !client) return setError('Нужны оба сида: раскрытый серверный и клиентский');
    if (!Number.isInteger(index) || index < 0) return setError('Nonce — целое число от 0');
    if (!Number.isFinite(stake) || stake <= 0) return setError('Сумма набора — положительное число капель');
    setBusy(true);
    try {
      // contract: provableRoll(secret, clientSeed, nonce, `contract:${stakeValue}`)
      const roll = await hmacHex(seed, `${client}:${index}:contract:${stake}`);
      const factor = contractFactor(unitFromHex(roll, 0), economy.contractBandLow, economy.contractBandHigh);
      const targetPrice = Math.max(1, Math.round(stake * factor));
      let hashOk: boolean | null = null;
      if (expectedHash.trim()) hashOk = (await sha256Hex(seed)) === expectedHash.trim().toLowerCase();
      setResult({ roll, factor, targetPrice, hashOk });
    } catch {
      setError('Не получилось пересчитать');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="section verifySection" id="contract-verify" aria-labelledby="contract-verify-title">
      <div className="sectionHead">
        <div>
          <span className="eyebrow">Раскладки</span>
          <h2 className="sectionTitle" id="contract-verify-title">
            Проверьте множитель раскладки
          </h2>
        </div>
        <p className="sectionHint">
          Сумма набора и nonce из истории профиля дают множитель. Предмет — ближайший по цене к получившейся сумме.
        </p>
      </div>

      <div className="verifyCard">
        <div className="verifyForm">
          <label className="field">
            <span>Раскрытый серверный сид</span>
            <input
              value={serverSeed}
              onChange={(event) => setServerSeed(event.target.value)}
              placeholder="64 hex-символа"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span>Клиентский сид</span>
            <input
              value={clientSeed}
              onChange={(event) => setClientSeed(event.target.value)}
              placeholder="из профиля или старый"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <label className="field verifyNonce">
            <span>Nonce</span>
            <input inputMode="numeric" value={nonce} onChange={(event) => setNonce(event.target.value)} />
          </label>
          <label className="field">
            <span>Сумма набора, ₽</span>
            <input inputMode="numeric" value={stakeValue} onChange={(event) => setStakeValue(event.target.value)} />
          </label>
          <label className="field">
            <span>sha256(сида) · необязательно</span>
            <input
              value={expectedHash}
              onChange={(event) => setExpectedHash(event.target.value)}
              placeholder="проверим, что сид ваш"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <button className="btn btnGreen verifyButton" onClick={() => void verify()} disabled={busy}>
            <Search size={15} /> {busy ? 'Считаем…' : 'Пересчитать'}
          </button>
        </div>

        {error && <p className="verifyError">{error}</p>}

        {result && (
          <div className="verifyResult">
            <div>
              <span className="verifyLabel">HMAC-ролл</span>
              <code className="verifyRoll">{result.roll}</code>
              {result.hashOk !== null && (
                <span className={`verifyHash${result.hashOk ? ' verifyHashOk' : ' verifyHashBad'}`}>
                  {result.hashOk ? <Check size={14} /> : null}
                  {result.hashOk ? 'хеш сида совпал' : 'хеш сида не совпал'}
                </span>
              )}
            </div>
            <div className="verifyItem">
              <div>
                <b>множитель ×{result.factor.toFixed(3)}</b>
                <span>вилка {Math.round(economy.contractBandLow * 100)}–{Math.round(economy.contractBandHigh * 100)}%</span>
                <em>цель ≈ {money(result.targetPrice)} ₽</em>
              </div>
            </div>
          </div>
        )}

        <p className="verifyNote">
          Формула: <code>HMAC_SHA256(seed, clientSeed + ":" + nonce + ":contract:" + сумма)</code>, затем{' '}
          <code>u = int(roll[0..8], 16) / 2^32</code> и <code>factor = 0.6 + 0.6 · u</code>.
        </p>
      </div>
    </section>
  );
}

/**
 * Проверка места в баттле: сервер считает HMAC с ключом-сидом лобби,
 * клиентский сид — id баттла, nonce — индекс места. Тот же код, что в settleBattle.
 */
function BattleVerifier() {
  const [cases, setCases] = useState<{ id: string; name: string }[]>([]);
  const [caseId, setCaseId] = useState('');
  const [battleId, setBattleId] = useState('');
  const [place, setPlace] = useState('0');
  const [serverSeed, setServerSeed] = useState('');
  const [expectedHash, setExpectedHash] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    roll: string;
    item: CaseItem;
    wear: ReturnType<typeof wearFromFloat>;
    float: number;
    hashOk: boolean | null;
  } | null>(null);

  useEffect(() => {
    void api
      .get<{ cases: { id: string; name: string }[] }>('/api/cases')
      .then((data) => {
        setCases(data.cases);
        setCaseId((current) => current || data.cases[0]?.id || '');
      })
      .catch(() => undefined);
  }, []);

  const verify = async () => {
    setError('');
    setResult(null);
    const seed = serverSeed.trim();
    const id = battleId.trim();
    const index = Math.round(Number(place));
    if (!seed || !id) return setError('Нужны сид баттла и его id из адреса страницы');
    if (!Number.isInteger(index) || index < 0 || index > 3) return setError('Место — от 0 до 3');
    if (!caseId) return setError('Выберите кейс баттла');
    setBusy(true);
    try {
      const details = await api.get<CaseDetails>(`/api/cases/${caseId}`);
      // settleBattle: provableRoll(seed, battle.id, index, caseId)
      const roll = await hmacHex(seed, `${id}:${index}:${caseId}`);
      const item = pickCaseItem(details.contents, roll);
      if (!item) return setError('В кейсе нет предметов для расчёта');
      const float = Math.min(0.9999, Math.max(0.0001, unitFromHex(roll, 2)));
      let hashOk: boolean | null = null;
      if (expectedHash.trim()) hashOk = (await sha256Hex(seed)) === expectedHash.trim().toLowerCase();
      setResult({ roll, item, wear: wearFromFloat(float), float, hashOk });
    } catch (unknownError) {
      setError(unknownError instanceof ApiError ? unknownError.message : 'Не получилось пересчитать');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="section verifySection" id="battle-verify" aria-labelledby="battle-verify-title">
      <div className="sectionHead">
        <div>
          <span className="eyebrow">Баттлы</span>
          <h2 className="sectionTitle" id="battle-verify-title">
            Проверьте место в баттле
          </h2>
        </div>
        <p className="sectionHint">
          Сид лобби раскрывается после финала. Id баттла — из адреса <code>/battle/&lt;id&gt;</code>, место — порядок
          игрока в лобби с нуля.
        </p>
      </div>

      <div className="verifyCard">
        <div className="verifyForm">
          <label className="field">
            <span>Кейс баттла</span>
            <select value={caseId} onChange={(event) => setCaseId(event.target.value)}>
              {cases.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Id баттла</span>
            <input
              value={battleId}
              onChange={(event) => setBattleId(event.target.value)}
              placeholder="из /battle/<id>"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <label className="field verifyNonce">
            <span>Место</span>
            <input inputMode="numeric" value={place} onChange={(event) => setPlace(event.target.value)} />
          </label>
          <label className="field">
            <span>Раскрытый сид баттла</span>
            <input
              value={serverSeed}
              onChange={(event) => setServerSeed(event.target.value)}
              placeholder="64 hex-символа"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span>sha256(сида) · необязательно</span>
            <input
              value={expectedHash}
              onChange={(event) => setExpectedHash(event.target.value)}
              placeholder="сверим с seedHash"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <button className="btn btnGreen verifyButton" onClick={() => void verify()} disabled={busy}>
            <Search size={15} /> {busy ? 'Считаем…' : 'Пересчитать место'}
          </button>
        </div>

        {error && <p className="verifyError">{error}</p>}

        {result && (
          <div className="verifyResult">
            <div>
              <span className="verifyLabel">HMAC-ролл</span>
              <code className="verifyRoll">{result.roll}</code>
              {result.hashOk !== null && (
                <span className={`verifyHash${result.hashOk ? ' verifyHashOk' : ' verifyHashBad'}`}>
                  {result.hashOk ? <Check size={14} /> : null}
                  {result.hashOk ? 'хеш сида совпал' : 'хеш сида не совпал'}
                </span>
              )}
            </div>
            <div className="verifyItem">
              <img loading="lazy" decoding="async" src={result.item.skin.image} alt="" referrerPolicy="no-referrer" />
              <div>
                <b>{result.item.skin.name}</b>
                <span>
                  {result.item.tier} · {result.wear} · float {result.float.toFixed(6)}
                </span>
                <em>{money(result.item.price)} ₽ в каталоге</em>
              </div>
            </div>
          </div>
        )}

        <p className="verifyNote">
          Победитель — игрок с самым дорогим скином, при равенстве — со старшим роллом. Формула:{' '}
          <code>HMAC_SHA256(seed, battleId + ":" + place + ":" + caseId)</code>.
        </p>
      </div>
    </section>
  );
}

export function Fair() {
  const economy = useEconomy();
  const { user, setAuthOpen, toast } = useApp();
  const [fair, setFair] = useState<FairState | null>(null);
  const [stats, setStats] = useState<FairStats | null>(null);
  const [seedInput, setSeedInput] = useState('');
  const [revealed, setRevealed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [receiptCheck, setReceiptCheck] = useState<Record<string, 'ok' | 'fail'>>({});
  const [receiptBusy, setReceiptBusy] = useState<string | null>(null);

  useEffect(() => {
    void api.get<FairStats>('/api/fair/stats').then(setStats).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!user) return;
    void api
      .get<FairState>('/api/fair')
      .then((data) => {
        setFair(data);
        setSeedInput(data.clientSeed);
      })
      .catch(() => undefined);
  }, [user]);

  const saveSeed = async () => {
    setBusy(true);
    try {
      const data = await api.post<{ clientSeed: string; nonce: number }>('/api/fair/client-seed', {
        clientSeed: seedInput,
      });
      setFair((current) => (current ? { ...current, ...data } : current));
      toast('Клиентский сид сохранён, nonce сброшен', 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Сид не принят', 'error');
    } finally {
      setBusy(false);
    }
  };

  const rotate = async () => {
    setBusy(true);
    try {
      const data = await api.post<{ revealed: string; hash: string; clientSeed: string; nonce: number }>(
        '/api/fair/rotate',
      );
      setRevealed(data.revealed);
      const archivedHash = await sha256Hex(data.revealed);
      setFair((current) => ({
        serverSeedHash: data.hash,
        clientSeed: data.clientSeed,
        nonce: data.nonce,
        receipts: current?.receipts ?? [],
        seeds: [
          { hash: archivedHash, seed: data.revealed, at: new Date().toISOString() },
          ...(current?.seeds ?? []).filter((entry) => entry.hash !== archivedHash),
        ].slice(0, 20),
      }));
      setReceiptCheck({});
      toast('Сид раскрыт, старые квитанции можно проверить', 'ok');
    } catch {
      toast('Не удалось ротировать сид', 'error');
    } finally {
      setBusy(false);
    }
  };

  const copy = async (value: string) => {
    await navigator.clipboard.writeText(value);
    toast('Скопировано', 'ok');
  };

  const verifyReceipt = async (receipt: FairReceipt) => {
    const seed = seedForReceipt(receipt, fair?.seeds ?? []);
    if (!seed) {
      toast('Сид ещё не раскрыт: нажмите «Ротировать серверный сид» и вернитесь к квитанции', 'error');
      return;
    }
    setReceiptBusy(receipt.id);
    try {
      const [hash, roll] = await Promise.all([
        sha256Hex(seed.seed),
        hmacHex(seed.seed, fairReceiptMessage(receipt)),
      ]);
      const ok = hash === receipt.serverSeedHash && roll === receipt.roll;
      setReceiptCheck((current) => ({ ...current, [receipt.id]: ok ? 'ok' : 'fail' }));
      toast(ok ? 'Ролл совпал: сид, nonce и предмет подтверждены' : 'Ролл не совпал — напишите в поддержку', ok ? 'ok' : 'error');
    } finally {
      setReceiptBusy(null);
    }
  };

  return (
    <div className="container page">
      <span className="eyebrow">Честность</span>
      <h1 style={{ fontSize: 'clamp(1.8rem, 1.3rem + 2vw, 2.8rem)', marginBlock: '0.4rem 0.6rem' }}>
        Проверяемый дроп
      </h1>
      <p style={{ color: 'var(--muted)', maxWidth: '68ch' }}>
        Каждый ролл — HMAC-SHA256 от серверного сида, клиентского сида и nonce. Хеш серверного сида показывается
        заранее, сам сид раскрывается при ротации: так результат нельзя изменить задним числом.
      </p>

      {stats && (
        <section aria-label="Статистика площадки">
          <div className="statTiles fairStats">
            <div className="statTile">
              <span>Открытий всего</span>
              <b>{money(stats.opens)}</b>
            </div>
            <div className="statTile">
              <span>Ставок в кейсах</span>
              <b>{money(stats.wagered)}</b>
            </div>
            <div className="statTile">
              <span>Выдано предметами</span>
              <b>{money(stats.won)}</b>
            </div>
            <div className="statTile">
              <span>Фактический возврат</span>
              <b>{stats.rtp === null ? '—' : `${stats.rtp}%`}</b>
            </div>
            <div className="statTile">
              <span>Лучший дроп</span>
              <b>{money(stats.biggest)}</b>
            </div>
          </div>
          <p className="fairNote">
            Агрегат по {money(stats.users)} профилям ({money(stats.players)} играющим); шкала каждого кейса —{' '}
            {money(stats.ticketSpace ?? 100_000)} билетов, цены —{' '}
            {stats.prices.kind === 'steam' ? 'снимок Steam Market' : 'каталожная оценка по редкости'}. Фактический
            процент публикуется от 100 открытий.
          </p>
          {stats.caseRtp30d && stats.caseRtp30d.length > 0 && (
            <div className="panel" style={{ marginBlockStart: '1rem' }}>
              <h2>Опубликованный и фактический RTP за 30 дней</h2>
              <div className="profitCases">
                {stats.caseRtp30d.map((entry) => (
                  <div className="profitCaseRow" key={entry.id}>
                    <span className="profitCaseName">
                      <b>{entry.name}</b>
                      <small>{money(entry.opens)} открытий</small>
                    </span>
                    <span>каталог {entry.publishedRtp.toFixed(1)}%</span>
                    <b>факт {entry.realizedRtp.toFixed(1)}%</b>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <div className="fairGrid">
        <div className="panel">
          <h2>Ваши сиды</h2>
          {!user ? (
            <>
              <p>Войдите, чтобы увидеть свой хеш, клиентский сид и nonce. Клиентский сид можно менять — он участвует в ролле.</p>
              <button className="btn btnPrimary" style={{ marginBlockStart: '0.8rem' }} onClick={() => setAuthOpen(true)}>
                Войти в профиль
              </button>
            </>
          ) : (
            <>
              <div className="hashLine">
                <span>sha256(server seed) · публикуется до открытий</span>
                {fair?.serverSeedHash ?? '…'}
              </div>
              <div className="hashLine">
                <span>nonce · номер следующего открытия</span>
                {fair?.nonce ?? 0}
              </div>

              <label className="field" style={{ marginBlockStart: '1rem' }}>
                <span>Клиентский сид</span>
                <div className="seedRow">
                  <input
                    value={seedInput}
                    onChange={(event) => setSeedInput(event.target.value)}
                    spellCheck={false}
                    maxLength={32}
                  />
                  <button className="btn btnSm" onClick={() => void saveSeed()} disabled={busy || seedInput === fair?.clientSeed}>
                    Сохранить
                  </button>
                </div>
              </label>

              <button className="btn btnBlock" onClick={() => void rotate()} disabled={busy}>
                <RefreshCw size={15} />
                Ротировать серверный сид и раскрыть старый
              </button>

              {revealed && (
                <div className="hashLine" style={{ marginBlockStart: '0.8rem' }}>
                  <span>раскрытый серверный сид · проверьте прошлые роллы</span>
                  {revealed}
                  <button className="btn btnSm" onClick={() => void copy(revealed)} style={{ justifySelf: 'start' }}>
                    <Copy size={13} />
                    Копировать
                  </button>
                </div>
              )}

              <ul className="noteList">
                <li>
                  <Check size={15} aria-hidden="true" />
                  Ротация сбрасывает nonce: старые роллы остаются проверяемыми со старым сидом.
                </li>
                <li>
                  <Check size={15} aria-hidden="true" />
                  Клиентский сид сбрасывает nonce, чтобы исключить повторение последовательности.
                </li>
              </ul>
            </>
          )}
        </div>

        <div className="panel">
          <h2>Как пересчитать</h2>
          <p>
            Возьмите раскрытый серверный сид, свой клиентский сид и nonce. Строка ролла собирается так же, как на
            сервере:
          </p>
          <pre className="codeBlock">{snippet}</pre>
          <p>
            Предмет внутри редкости выбирается вторым блоком байт, float — третьим. Код расчёта открыт:
            <code>src/shared/catalog.ts</code> и <code>src/shared/rng.ts</code>.
          </p>
          <div className="fairStrip">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>Сервер никогда не хранит сид в открытом виде до ротации — только его хеш.</span>
          </div>
        </div>
      </div>

      {user && (fair?.receipts?.length ?? 0) > 0 && (
        <section className="section" aria-labelledby="fair-receipts-title">
          <div className="sectionHead">
            <div>
              <span className="eyebrow">Ваши открытия</span>
              <h2 className="sectionTitle" id="fair-receipts-title">
                Квитанции для пересчёта
              </h2>
            </div>
            <span className="profileAchCount">{fair?.receipts?.length}</span>
          </div>
          <p className="sectionNote">
            Каждая квитанция хранит nonce, клиентский сид, хеш серверного сида и полный ролл. Пока сид не раскрыт,
            квитанция ждёт; после ротации проверка считается прямо в браузере.
          </p>
          <div className="panel fairReceiptsPanel">
            <ul className="fairReceipts">
              {(fair?.receipts ?? []).slice(0, 12).map((receipt) => {
                const check = receiptCheck[receipt.id];
                const ready = Boolean(seedForReceipt(receipt, fair?.seeds ?? []));
                return (
                  <li className="fairReceiptRow" key={receipt.id}>
                    <div className="fairReceiptWhat">
                      <b>{receipt.itemName}</b>
                      <span>
                        {receipt.caseName} · {money(receipt.itemPrice)} · nonce {receipt.nonce} ·{' '}
                        {new Date(receipt.at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <code title={receipt.roll}>{receipt.roll.slice(0, 12)}…</code>
                    <span className={`fairReceiptState${check ? ` is-${check}` : ready ? ' is-ready' : ''}`}>
                      {check === 'ok' ? (
                        <><Check size={14} /> ролл совпал</>
                      ) : check === 'fail' ? (
                        'не совпал'
                      ) : ready ? (
                        'сид раскрыт'
                      ) : (
                        'ждёт ротации'
                      )}
                    </span>
                    <button
                      className="btn btnSm"
                      onClick={() => void verifyReceipt(receipt)}
                      disabled={receiptBusy === receipt.id || !ready}
                    >
                      {receiptBusy === receipt.id ? 'Считаем…' : 'Проверить'}
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="profileHint">
              Показаны последние {Math.min(fair?.receipts?.length ?? 0, 12)} открытий. Копия ролла и формула — в блоке
              «Как пересчитать» выше.
            </p>
          </div>
        </section>
      )}

      <MinesVerifier />

      <PlinkoVerifier edge={economy.plinkoEdge} />

      <DiceVerifier edge={economy.diceEdge} />

      <WheelVerifier edge={economy.wheelEdge} />

      <CrashVerifier edge={economy.crashEdge} />

      <RollVerifier />

      <BattleVerifier />

      <ContractVerifier />

      <section className="section" aria-labelledby="contract-fair">
        <div className="sectionHead">
          <div>
            <span className="eyebrow">Раскладки</span>
            <h2 className="sectionTitle" id="contract-fair">
              Вилка вместо угадайки
            </h2>
          </div>
          <p className="sectionNote">
            Результат раскладки — предмет из каталога, цена которого ближе всего к доле от суммы набора. Доля
            выбирается одним числом из HMAC, поэтому вилку нельзя «подкрутить» после сборки.
          </p>
        </div>
        <div className="panel">
          <pre className="codeBlock">{contractSnippet(Math.round(economy.contractBandLow * 100), Math.round(economy.contractBandHigh * 100))}</pre>
          <ul className="noteList">
            <li>
              <Check size={15} aria-hidden="true" />
              Средний возврат — {Math.round(economy.contractRtp * 100)}% суммы: остальное заложено в саму вилку, а не спрятано в цене предметов.
            </li>
            <li>
              <Check size={15} aria-hidden="true" />
              В истории профиля у раскладки видно процент, nonce и число предметов — этого достаточно для пересчёта.
            </li>
          </ul>
        </div>
      </section>

      <section className="section" aria-labelledby="upgrade-fair">
        <div className="sectionHead">
          <div>
            <span className="eyebrow">Апгрейд</span>
            <h2 className="sectionTitle" id="upgrade-fair">
              Тот же сид, другой контекст
            </h2>
          </div>
          <p className="sectionNote">
            Апгрейд не отдельная лотерея: честный шанс выводится из цен рынка, из него вычитается маржа {Math.round(economy.upgradeEdge * 100)}% — она и
            есть заработок площадки. Исход считается тем же HMAC, контекст <code>upgrade:targetId</code> не даёт
            переиспользовать ролл кейса.
          </p>
        </div>
        <div className="panel">
          <pre className="codeBlock">{upgradeSnippet(Math.round(economy.upgradeEdge * 100))}</pre>
          <ul className="noteList">
            <li>
              <Check size={15} aria-hidden="true" />
              Цена набора — сумма цен предметов в момент запуска, цена цели — снимок рынка на тот же момент.
            </li>
            <li>
              <Check size={15} aria-hidden="true" />
              nonce растёт на каждом апгрейде, как и на кейсах; повтор с тем же Idempotency-Key возвращает первый результат.
            </li>
            <li>
              <Check size={15} aria-hidden="true" />
              В профиле у результата видны chance, nonce и roll — их можно пересчитать после раскрытия сида.
            </li>
          </ul>
        </div>
      </section>

      <section className="section" aria-labelledby="battle-fair">
        <div className="sectionHead">
          <div>
            <span className="eyebrow">Баттлы</span>
            <h2 className="sectionTitle" id="battle-fair">
              Один сид на лобби, хеш до финала
            </h2>
          </div>
          <p className="sectionNote">
            Сид создаётся при открытии лобби, а его хеш сразу виден в списке баттлов. Каждое место получает свой ролл
            из одного и того же сида — поэтому ни хост, ни последний вошедший не могут повлиять на результат.
          </p>
        </div>
        <div className="panel">
          <pre className="codeBlock">{battleSnippet}</pre>
          <ul className="noteList">
            <li>
              <Check size={15} aria-hidden="true" />
              Ставка списывается при входе в лобби и возвращается целиком, если баттл отменён.
            </li>
            <li>
              <Check size={15} aria-hidden="true" />
              Победитель забирает все скины в инвентарь; в истории профиля у каждого скина видно, чей он был.
            </li>
            <li>
              <Check size={15} aria-hidden="true" />
              Сид раскрывается в карточке завершённого баттла — роллы можно пересчитать по формуле выше.
            </li>
          </ul>
        </div>
      </section>
    </div>
  );
}
