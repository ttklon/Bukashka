import { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { useApp } from '../state.tsx';

const upgradeSnippet = `fairChance = stakeValue / target.price
chance     = clamp(fairChance * (1 - EDGE), 0.01, 0.9)   // EDGE = 5%
roll   = HMAC_SHA256(serverSeed, clientSeed + ":" + nonce + ":upgrade:" + targetId)
u      = int(roll[0..8], 16) / 2^32

u < chance -> желаемый предмет падает в инвентарь
иначе      -> предметы из набора списываются`;

const contractSnippet = `roll   = HMAC_SHA256(serverSeed, clientSeed + ":" + nonce + ":contract:" + stakeValue)
u      = int(roll[0..8], 16) / 2^32
factor = 0.6 + 0.6 * u          // 60–120% от суммы набора, в среднем 90%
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

u < 0.7992  -> армейское      79,92%
u < 0.9590  -> запрещённое    15,98%
u < 0.9910  -> засекреченное   3,20%
u < 0.9974  -> тайное          0,64%
u < 1.0000  -> ★ редкое        0,26%`;

interface FairState {
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
}

export function Fair() {
  const { user, setAuthOpen, toast } = useApp();
  const [fair, setFair] = useState<FairState | null>(null);
  const [seedInput, setSeedInput] = useState('');
  const [revealed, setRevealed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      setFair({ serverSeedHash: data.hash, clientSeed: data.clientSeed, nonce: data.nonce });
      toast('Сид раскрыт, новый хеш уже в игре', 'ok');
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
          <pre className="codeBlock">{contractSnippet}</pre>
          <ul className="noteList">
            <li>
              <Check size={15} aria-hidden="true" />
              Средний возврат — 90% суммы: 10% маржи заложены в саму вилку, а не спрятаны в цене предметов.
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
            Апгрейд не отдельная лотерея: честный шанс выводится из цен рынка, из него вычитается маржа 5% — она и
            есть заработок площадки. Исход считается тем же HMAC, контекст <code>upgrade:targetId</code> не даёт
            переиспользовать ролл кейса.
          </p>
        </div>
        <div className="panel">
          <pre className="codeBlock">{upgradeSnippet}</pre>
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
