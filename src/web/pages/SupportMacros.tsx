import { useCallback, useEffect, useState } from 'react';
import { Plus, Save, Settings2, Trash2, Zap } from 'lucide-react';
import { DEFAULT_SUPPORT_MACROS, type SupportMacro, SUPPORT_MACRO_LIMIT } from '../../shared/support.ts';
import { api, ApiError } from '../lib/api.ts';
import { useApp } from '../state.tsx';

export function SupportMacros({ token, onPick }: { token: string; onPick: (text: string) => void }) {
  const { toast } = useApp();
  const [macros, setMacros] = useState<SupportMacro[]>([]);
  const [draft, setDraft] = useState<SupportMacro[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const payload = await api.get<{ macros: SupportMacro[] }>('/api/admin/support/macros', {
        'x-admin-token': token,
      });
      setMacros(payload.macros);
      setDraft(payload.macros);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Шаблоны не загрузились', 'error');
    }
  }, [token, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const patch = (index: number, key: 'label' | 'text', value: string) => {
    setDraft((current) => current.map((macro, at) => (at === index ? { ...macro, [key]: value } : macro)));
  };

  const add = () => {
    if (draft.length >= SUPPORT_MACRO_LIMIT) {
      toast(`Не больше ${SUPPORT_MACRO_LIMIT} шаблонов`, 'info');
      return;
    }
    setDraft((current) => [...current, { id: `macro-${Date.now().toString(36)}`, label: 'Новый шаблон', text: '' }]);
  };

  const save = async () => {
    setBusy(true);
    try {
      const payload = await api.put<{ macros: SupportMacro[] }>(
        '/api/admin/support/macros',
        { macros: draft },
        { 'x-admin-token': token },
      );
      setMacros(payload.macros);
      setDraft(payload.macros);
      setOpen(false);
      toast('Шаблоны сохранены', 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Шаблоны не сохранились', 'error');
    } finally {
      setBusy(false);
    }
  };

  const resetDefaults = () => {
    setDraft(DEFAULT_SUPPORT_MACROS.map((macro) => ({ ...macro })));
  };

  return (
    <div className="supportMacros" aria-label="Быстрые ответы поддержки">
      <div className="supportMacroBar">
        <span className="supportMacroLabel">
          <Zap size={12} aria-hidden="true" /> Быстрый ответ
        </span>
        <div className="supportMacroChips">
          {(macros.length ? macros : DEFAULT_SUPPORT_MACROS).map((macro) => (
            <button
              type="button"
              className="chip"
              key={macro.id}
              onClick={() => onPick(macro.text)}
              title={macro.text.slice(0, 140)}
            >
              {macro.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="supportMacroEdit"
          onClick={() => {
            setDraft(macros);
            setOpen((value) => !value);
          }}
          aria-expanded={open}
        >
          <Settings2 size={13} /> {open ? 'Скрыть' : 'Настроить'}
        </button>
      </div>

      {open && (
        <div className="supportMacroEditor">
          <p className="supportMacroHint">
            Шаблон вставляет готовый текст, но не отправляет его. Споры по KYC, чарджбэкам и блокировкам
            остаются ручными решениями.
          </p>
          {draft.map((macro, index) => (
            <div className="supportMacroRow" key={macro.id}>
              <input
                value={macro.label}
                maxLength={40}
                aria-label={`Название шаблона ${index + 1}`}
                onChange={(event) => patch(index, 'label', event.target.value)}
              />
              <textarea
                rows={2}
                value={macro.text}
                maxLength={600}
                aria-label={`Текст шаблона ${index + 1}`}
                onChange={(event) => patch(index, 'text', event.target.value)}
              />
              <button
                type="button"
                className="iconBtn"
                aria-label="Удалить шаблон"
                onClick={() => setDraft((current) => current.filter((_, at) => at !== index))}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <div className="supportMacroActions">
            <button type="button" className="btn btnSm" onClick={add}>
              <Plus size={13} /> Добавить
            </button>
            <button type="button" className="btn btnSm" onClick={resetDefaults}>
              Вернуть базовые
            </button>
            <button
              type="button"
              className="btn btnSm btnGreen"
              onClick={() => void save()}
              disabled={busy || draft.some((macro) => macro.label.trim().length < 2 || macro.text.trim().length < 2)}
            >
              <Save size={13} /> {busy ? 'Сохраняем…' : 'Сохранить'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
