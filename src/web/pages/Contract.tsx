import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Layers, Sparkles, X } from 'lucide-react';
import type { ContractResult, InventoryItem } from '../../shared/types.ts';
import type { ContractDistribution, Cs2TradeUpFloatPrediction as Cs2FloatPrediction } from '../../shared/contract-solver.ts';
import { api, ApiError } from '../lib/api.ts';
import { money, RARITY_RU, RARITY_TINT, shortName } from '../lib/format.ts';
import { Link, navigate } from '../lib/router.tsx';
import { useApp } from '../state.tsx';
import { useEconomy } from '../lib/economy.ts';
import { Coins } from '../components/Coins.tsx';
import { ItemRoundBar } from '../components/RoundMoneyBar.tsx';
import { inspectSkinPattern } from '../../shared/cs2-pattern.ts';

const MIN_ITEMS = 3;
const MAX_ITEMS = 10;

export function Contract() {
  const { user, refresh, toast, setAuthOpen } = useApp();
  const economy = useEconomy();
  const [stake, setStake] = useState<InventoryItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ContractResult | null>(null);
  const [preview, setPreview] = useState<{ distribution: ContractDistribution; floatPrediction?: Cs2FloatPrediction } | null>(null);

  const stakeValue = useMemo(() => stake.reduce((sum, entry) => sum + entry.item.price, 0), [stake]);
  const inv = user?.inventory ?? [];

  useEffect(() => {
    if (stakeValue <= 0) {
      setPreview(null);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      void api
        .post<{ distribution: ContractDistribution; floatPrediction?: Cs2FloatPrediction }>('/api/contract/preview', {
          stakeUids: stake.map((s) => s.uid),
          stakeValue,
        })
        .then((res) => {
          if (alive) setPreview({ distribution: res.distribution, floatPrediction: res.floatPrediction });
        })
        .catch(() => undefined);
    }, 120);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [stake, stakeValue]);

  const toggle = (entry: InventoryItem) => {
    setStake((current) => {
      if (current.some((item) => item.uid === entry.uid)) {
        return current.filter((item) => item.uid !== entry.uid);
      }
      if (current.length >= MAX_ITEMS) {
        toast(`В контракте максимум ${MAX_ITEMS} предметов`, 'error');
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
      toast(`Добавьте минимум ${MIN_ITEMS} скина`, 'error');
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

  const minDrop = preview?.distribution.minOutcomeRub ?? Math.max(1, Math.round(stakeValue * 0.25));
  const maxDrop = preview?.distribution.maxOutcomeRub ?? Math.round(stakeValue * 4);

  return (
    <div className="container page">
      <div className="upgradeHead modeHeroBand">
        <img className="modeHeroArt" src="/art/modes/contract.jpg" alt="" loading="eager" decoding="async" />
        <div className="modeHeroCopy">
          <span className="eyebrow">Контракт обмена CS2 · до ×4.0</span>
          <h1>Скрафти 1 топовый скин из 3–10 предметов</h1>
          <p>
            Объединяйте ненужные дропы со склада в один редкий предмет каталога CS2 стоимостью до{' '}
            <b>×4</b> от суммы вложенных скинов с открытыми билетами 1–100 000.
          </p>
        </div>
        <Link className="btn btnSm" to="/fair">
          Проверка билетов
        </Link>
      </div>

      {!user && (
        <div className="noticeBar">
          <span>Контракты собираются из предметов вашего склада — войдите в профиль.</span>
          <button className="btn btnSm" onClick={() => setAuthOpen(true)}>
            Войти
          </button>
        </div>
      )}

      <div className="contractLayout">
        <section className="panel contractMain">
          <div className="contractSlots" role="list" aria-label="Предметы в контракте">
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
                  <span>слот #{stake.length + index + 1}</span>
                </span>
              ))}
          </div>

          {preview && preview.distribution.slots.length > 0 && (
            <div style={{ margin: '14px 0 16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span className="eyebrow" style={{ margin: 0 }}>
                  <Sparkles size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                  Возможный крафт из каталога ({preview.distribution.slots.length} скинов · билеты 1–100 000)
                </span>
                <span style={{ fontSize: 12, color: 'var(--gold)', fontWeight: 700 }}>
                  от {money(preview.distribution.minOutcomeRub)} ₽ до {money(preview.distribution.maxOutcomeRub)} ₽
                </span>
              </div>
              {preview.floatPrediction && (
                <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>
                  Прогноз float крафта (CS2 Source 2): <b style={{ color: 'var(--text)' }}>{preview.floatPrediction.outputFloat.toFixed(4)}</b> · {preview.floatPrediction.outputWear} ({preview.floatPrediction.outputWearCode})
                </div>
              )}
              <div className="peekDropsGrid">
                {[...preview.distribution.slots]
                  .sort((a, b) => b.item.price - a.item.price)
                  .slice(0, 8)
                  .map((slot) => (
                    <div
                      key={slot.item.id}
                      className="peekDropTile"
                      style={{ ['--tier' as string]: RARITY_TINT[slot.item.rarity] }}
                    >
                      <img src={slot.item.image} alt={slot.item.name} loading="lazy" referrerPolicy="no-referrer" />
                      <b>{shortName(slot.item.name)}</b>
                      <div className="peekDropMeta">
                        <span title={`Билеты ${slot.ticketFrom}–${slot.ticketTo}`}>
                          {slot.chancePct.toFixed(slot.chancePct < 1 ? 2 : 1)}%
                        </span>
                        <Coins value={slot.item.price} size={10} />
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          <div className="contractPickerHead">
            <h2>Склад скинов ({inv.length})</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {inv.length >= MIN_ITEMS && (
                <button
                  type="button"
                  className="btn btnSm"
                  onClick={() => {
                    const cheapest = [...inv].sort((a, b) => a.item.price - b.item.price).slice(0, Math.min(5, inv.length));
                    setStake(cheapest);
                  }}
                >
                  Автовыбор {Math.min(5, inv.length)} дешёвых
                </button>
              )}
              {inv.length >= MAX_ITEMS && (
                <button
                  type="button"
                  className="btn btnSm"
                  onClick={() => {
                    const ten = [...inv].sort((a, b) => a.item.price - b.item.price).slice(0, MAX_ITEMS);
                    setStake(ten);
                  }}
                >
                  Максимум 10 шт.
                </button>
              )}
              {stake.length > 0 && (
                <button type="button" className="btn btnSm" onClick={() => setStake([])}>
                  Сбросить ({stake.length})
                </button>
              )}
            </div>
          </div>

          {inv.length === 0 ? (
            <div className="empty small">
              <p>Склад пуст — откройте любой кейс, чтобы отправить дропы в крафт.</p>
              <Link className="btn btnSm btnPrimary" to="/">
                К кейсам CS2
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
          <span className="eyebrow">Параметры крафта</span>
          <div className="contractSum">
            <b>
              <Coins value={stakeValue} size={14} />
            </b>
            <span>вложено в контракт</span>
          </div>

          <dl className="contractFacts">
            <div>
              <dt>Потенциал дропа</dt>
              <dd style={{ color: 'var(--mint)', fontWeight: 700 }}>
                {stakeValue > 0 ? `до ${money(maxDrop)} ₽` : '—'}
              </dd>
            </div>
            <div>
              <dt>Коридор пула</dt>
              <dd>{stakeValue > 0 ? `${money(minDrop)} – ${money(maxDrop)} ₽` : '—'}</dd>
            </div>
            <div>
              <dt>Слотов занято</dt>
              <dd>
                {stake.length} из {MAX_ITEMS}
              </dd>
            </div>
          </dl>

          <button className="btn btnGreen btnBlock" onClick={() => void build()} disabled={busy || stake.length < MIN_ITEMS}>
            {busy ? 'Крафтим скин…' : stakeValue > 0 ? `Подписать контракт · ${money(stakeValue)} ₽` : 'Выберите 3+ скина'}
          </button>
          <p className="upgradeHint">
            {stake.length < MIN_ITEMS
              ? `Добавьте ещё ${MIN_ITEMS - stake.length} шт. или нажмите «Автовыбор»`
              : 'Выигрышный билет из 100 000 вычисляется по вашему клиентскому сиду HMAC-SHA256.'}
          </p>
        </aside>
      </div>

      {result && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Результат контракта"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setResult(null);
          }}
        >
          <div className="modalCard resultModal won">
            <div className="modalHead">
              <div>
                <h2>Контракт выполнен!</h2>
                <p className="modalSub">
                  вложено {money(result.stakeValue)} ₽ → получен скин за {money(result.item.item.price)} ₽ (×
                  {result.factor.toFixed(2)})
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
              <span className="resultKicker">{RARITY_RU[result.item.item.rarity]}</span>
              {(() => {
                const pat = inspectSkinPattern({
                  name: result.item.item.name,
                  float: result.item.item.float,
                });
                return pat.kind !== 'standard' ? (
                  <div style={{ margin: '4px 0' }}>
                    <span className={`cs2PatternBadge is-${pat.tierTone}`}>{pat.label}</span>
                  </div>
                ) : null;
              })()}
              <b>{shortName(result.item.item.name)}</b>
              <Coins value={result.item.item.price} size={14} />
              {result.floatPrediction && (
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                  float {result.floatPrediction.outputFloat.toFixed(4)} · {result.floatPrediction.outputWear}
                </span>
              )}
              <ItemRoundBar spent={result.stakeValue} itemValue={result.item.item.price} sellbackRate={economy.sellbackRate} />
            </div>
            <div className="modalActions">
              <button className="btn btnSm" onClick={() => setResult(null)}>
                Новый контракт
              </button>
              <button
                className="btn btnGreen btnSm"
                onClick={() => {
                  setResult(null);
                  navigate('/upgrade');
                }}
              >
                В Апгрейд <ArrowRight size={14} />
              </button>
              <Link className="btn btnSm" to="/inventory" onClick={() => setResult(null)}>
                На склад
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
