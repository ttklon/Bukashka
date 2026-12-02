import { useMemo, useState } from 'react';
import { ArrowRight, Info, Layers, X } from 'lucide-react';
import type { ContractResult, InventoryItem } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { money, RARITY_RU, RARITY_TINT, shortName } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { useEconomy } from '../lib/economy.ts';
import { Coins } from '../components/Coins.tsx';
import { ItemRoundBar } from '../components/RoundMoneyBar.tsx';

const MIN_ITEMS = 3;
const MAX_ITEMS = 10;
const BAND_SCALE = 1.4;

export function Contract() {
  const { user, refresh, toast, setAuthOpen } = useApp();
  const economy = useEconomy();
  const BAND_LOW = economy.contractBandLow;
  const BAND_HIGH = economy.contractBandHigh;
  const BAND_MEAN = economy.contractRtp;
  const [stake, setStake] = useState<InventoryItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ContractResult | null>(null);

  const stakeValue = useMemo(() => stake.reduce((sum, entry) => sum + entry.item.price, 0), [stake]);
  const low = Math.round(stakeValue * BAND_LOW);
  const high = Math.round(stakeValue * BAND_HIGH);
  const inv = user?.inventory ?? [];

  const toggle = (entry: InventoryItem) => {
    setStake((current) => {
      if (current.some((item) => item.uid === entry.uid)) {
        return current.filter((item) => item.uid !== entry.uid);
      }
      if (current.length >= MAX_ITEMS) {
        toast(`В раскладке максимум ${MAX_ITEMS} предметов`, 'error');
        return current;
      }
      return [...current, entry];
    });
  };

  const build = async () => {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    if (stake.length < MIN_ITEMS) {
      toast(`Нужно минимум ${MIN_ITEMS} предмета`, 'error');
      return;
    }
    setBusy(true);
    try {
      const payload = await api.post<ContractResult>(
        '/api/contract',
        { stakeUids: stake.map((entry) => entry.uid) },
        { 'Idempotency-Key': crypto.randomUUID() },
      );
      setResult(payload);
      setStake([]);
      void refresh();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'unauthorized') {
        setAuthOpen(true);
        void refresh();
      } else {
        toast(error instanceof ApiError ? error.message : 'Сервер не ответил', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container page">
      <div className="upgradeHead modeHeroBand">
        <img className="modeHeroArt" src="/art/modes/contract.jpg" alt="" loading="eager" decoding="async" />
        <div className="modeHeroCopy">
          <span className="eyebrow">Контракт</span>
          <h1>Один крупный скин из нескольких</h1>
          <p>
            От {MIN_ITEMS} до {MAX_ITEMS} предметов из инвентаря превращаются в один скин в вилке{' '}
            {Math.round(BAND_LOW * 100)}–{Math.round(BAND_HIGH * 100)}% от суммы набора (средний возврат{' '}
            {Math.round(BAND_MEAN * 100)}%).
          </p>
        </div>
        <Link className="btn btnSm" to="/fair">
          Проверить ролл
        </Link>
      </div>

      {!user && (
        <div className="noticeBar">
          <span>Раскладки собираются из вашего инвентаря — нужен профиль.</span>
          <button className="btn btnSm" onClick={() => setAuthOpen(true)}>
            Войти
          </button>
        </div>
      )}

      <div className="contractLayout">
        <section className="panel contractMain">
          <div className="contractSlots" role="list" aria-label="Предметы в раскладке">
            {stake.map((entry) => (
              <button
                className="contractSlot"
                key={entry.uid}
                style={{ ['--tier' as string]: RARITY_TINT[entry.item.rarity] }}
                onClick={() => toggle(entry)}
                aria-label={`Убрать ${entry.item.name}`}
              >
                <img loading="lazy" decoding="async" src={entry.item.image} alt="" referrerPolicy="no-referrer" />
                <span>{shortName(entry.item.name)}</span>
                <i aria-hidden="true">
                  <X size={11} />
                </i>
              </button>
            ))}
            {stake.length < MIN_ITEMS &&
              Array.from({ length: MIN_ITEMS - stake.length }).map((_, index) => (
                <span className="contractSlot contractSlotEmpty" key={`need-${index}`} aria-hidden="true">
                  <Layers size={16} />
                  <span>нужен предмет</span>
                </span>
              ))}
          </div>

          <div className="contractPickerHead">
            <h2>Инвентарь</h2>
            <span>
              выбрано {stake.length} из {MAX_ITEMS}
            </span>
          </div>

          {inv.length === 0 ? (
            <div className="empty small">
              <p>Пока пусто — откройте кейс, и предметы появятся здесь.</p>
              <Link className="btn btnSm" to="/">
                В каталог
              </Link>
            </div>
          ) : (
            <div className="invPicker contractPicker">
              {inv.map((entry) => {
                const active = stake.some((item) => item.uid === entry.uid);
                return (
                  <button
                    key={entry.uid}
                    className={`pickItem${active ? ' active' : ''}`}
                    style={{ ['--tier' as string]: RARITY_TINT[entry.item.rarity] }}
                    onClick={() => toggle(entry)}
                    aria-pressed={active}
                  >
                    <img src={entry.item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    <span>{shortName(entry.item.name)}</span>
                    <Coins value={entry.item.price} size={9} />
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <aside className="panel contractSide">
          <span className="eyebrow">Раскладка</span>
          <div className="contractSum">
            <b>
              <Coins value={stakeValue} size={14} />
            </b>
            <span>сумма набора</span>
          </div>

          <div className="band" aria-hidden="true">
            <div className="bandTrack">
              <span
                className="bandRange"
                style={{ left: `${(BAND_LOW / BAND_SCALE) * 100}%`, width: `${((BAND_HIGH - BAND_LOW) / BAND_SCALE) * 100}%` }}
              />
              <span className="bandMean" style={{ left: `${(BAND_MEAN / BAND_SCALE) * 100}%` }} />
            </div>
            <div className="bandLabels">
              <span style={{ left: `${(BAND_LOW / BAND_SCALE) * 100}%` }}>{Math.round(BAND_LOW * 100)}%</span>
              <span className="bandMeanLabel" style={{ left: `${(BAND_MEAN / BAND_SCALE) * 100}%` }}>
                в среднем {Math.round(BAND_MEAN * 100)}%
              </span>
              <span style={{ left: `${(BAND_HIGH / BAND_SCALE) * 100}%` }}>{Math.round(BAND_HIGH * 100)}%</span>
            </div>
          </div>

          <dl className="contractFacts">
            <div>
              <dt>Вилка результата</dt>
              <dd>{stakeValue > 0 ? `${money(low)} – ${money(high)}` : '—'}</dd>
            </div>
            <div>
              <dt>Предметов</dt>
              <dd>
                {stake.length}/{MAX_ITEMS}
              </dd>
            </div>
          </dl>

          <button className="btn btnPrimary btnBlock" onClick={() => void build()} disabled={busy || stake.length < MIN_ITEMS}>
            {busy ? 'Считаем…' : 'Собрать раскладку'}
          </button>
          <p className="upgradeHint">
            {stake.length < MIN_ITEMS
              ? `Добавьте ещё ${MIN_ITEMS - stake.length}`
              : 'Результат фиксируется сервером в момент сборки.'}
          </p>
        </aside>
      </div>

      <div className="contractNotes">
        <div className="panel">
          <h2>
            <Info size={15} aria-hidden="true" /> Что происходит с предметами
          </h2>
          <ol className="upgradeSteps">
            <li>Выбранные предметы списываются из инвентаря в момент сборки.</li>
            <li>Сервер выбирает долю от суммы в вилке {Math.round(BAND_LOW * 100)}–{Math.round(BAND_HIGH * 100)}%.</li>
            <li>Из каталога берётся предмет с ближайшей ценой к этой доле.</li>
            <li>Результат сразу попадает в инвентарь: его можно продать или вывести.</li>
          </ol>
        </div>
        <div className="panel">
          <h2>
            <Layers size={15} aria-hidden="true" /> Зачем это нужно
          </h2>
          <p>
            Раскладка убирает «хвосты»: десяток мелких скинов превращается в один, который уже проходит минимум на
            вывод или тянет на цель в апгрейде. Вилка возврата видна до нажатия.
          </p>
          <div className="inlineActions">
            <Link className="btn btnSm" to="/upgrade">
              В апгрейд <ArrowRight size={13} />
            </Link>
            <Link className="btn btnSm" to="/inventory">
              Инвентарь
            </Link>
          </div>
        </div>
      </div>

      {result && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Результат раскладки"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setResult(null);
          }}
        >
          <div className="modalCard resultModal won">
            <div className="modalHead">
              <div>
                <h2>Раскладка собрана</h2>
                <p className="modalSub">
                  вилка {money(result.stakeValue)} → {Math.round(result.factor * 100)}%
                </p>
              </div>
              <button className="closeBtn" onClick={() => setResult(null)} aria-label="Закрыть">
                <X size={17} />
              </button>
            </div>
            <div
              className="resultItem"
              style={{ ['--tier' as string]: RARITY_TINT[result.item.item.rarity] }}
            >
              <img loading="lazy" decoding="async" src={result.item.item.image} alt={result.item.item.name} referrerPolicy="no-referrer" />
              <div>
                <span className="resultKicker">{RARITY_RU[result.item.item.rarity]}</span>
                <b>{shortName(result.item.item.name)}</b>
                <Coins value={result.item.item.price} size={12} />
              </div>
            </div>
            <ItemRoundBar
              spent={result.stakeValue}
              itemValue={result.item.item.price}
              sellbackRate={economy.sellbackRate}
              spentLabel="вложили"
              gotLabel="скином"
            />
            <p className="modalNote">
              Предмет уже в инвентаре. Отсюда можно сразу отправить его в апгрейд или вывести в Steam.
            </p>
            <div className="resultActions">
              <Link className="btn btnGreen btnSm" to="/inventory" onClick={() => setResult(null)}>
                В инвентарь
              </Link>
              <Link className="btn btnSm" to="/upgrade" onClick={() => setResult(null)}>
                В апгрейд
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
