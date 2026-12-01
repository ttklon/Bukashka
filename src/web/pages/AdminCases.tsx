import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  History,
  Eye,
  EyeOff,
  Film,
  Hammer,
  LayoutTemplate,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { useApp } from '../state.tsx';

interface CaseHealthRow {
  id: string;
  name: string;
  price: number;
  ev: number;
  basePrice: number;
  override: number | null;
  rtp: number;
  rtpPercent: number;
  marginPercent: number;
  deltaPp: number;
  status: 'ok' | 'low' | 'high' | 'invalid';
  label: string;
  items: number;
  topPrice: number;
  source: 'manual' | 'target' | 'catalog';
  custom: boolean;
  published: boolean;
}

interface CaseHealthPayload {
  targetRtp: number;
  tolerancePp: number;
  mode: 'catalog' | 'target-rtp';
  priceSource: { kind: string; updatedAt: string | null; source: string };
  overrides: number;
  summary: {
    total: number;
    ok: number;
    high: number;
    low: number;
    invalid: number;
    averageRtp: number;
    averageMargin: number;
    targetRtp: number;
  };
  cases: CaseHealthRow[];
}

interface CustomItem {
  id: string;
  name: string;
  image: string;
  price: number;
  tier: string;
}

interface CustomCaseRow {
  id: string;
  name: string;
  itemIds: string[];
  price: number;
  published: boolean;
  ev: number;
  rtp: number;
  marginPercent: number;
  items: number;
  topPrice: number;
  image: string;
  createdAt: string;
  updatedAt: string;
  revisionCount: number;
  contents: CustomItem[];
}

interface CaseRevisionRow {
  id: string;
  at: string;
  name: string;
  itemIds: string[];
  price: number;
  published: boolean;
  rtp: number;
  items: number;
  available: boolean;
}

interface CustomPayload {
  cases: CustomCaseRow[];
  limits: { max: number; itemsMin: number; itemsMax: number; nameMax: number };
  targetRtp: number;
}

interface CaseTemplateRow {
  id: string;
  name: string;
  itemIds: string[];
  price: number;
  items: CustomItem[];
  count: number;
  ev: number;
  rtp: number;
  missing: number;
}

interface SimulationSample {
  id: string;
  name: string;
  image: string;
  price: number;
  tier: string;
  multiple: number;
}

interface Simulation {
  rolls: number;
  price: number;
  topName: string;
  topPrice: number;
  topChance: number;
  topHits: number;
  topObserved: number;
  topChanceLow: number;
  topChanceHigh: number;
  topChanceMargin: number;
  averageDrop: number;
  medianMultiple: number;
  p90Multiple: number;
  lossRate: number;
  profitRate: number;
  best: SimulationSample | null;
  worst: SimulationSample | null;
  samples: SimulationSample[];
  rtp: number;
}

interface Preview {
  items: number;
  ev: number;
  price: number;
  suggestedPrice: number;
  effectivePrice: number;
  rtp: number;
  marginPercent: number;
  deltaPp: number;
  topPrice: number;
  tiers: { tier: string; count: number; chance: number }[];
  warnings: string[];
}

interface CaseCompareSide extends Simulation {
  name: string;
  suggestedPrice: number;
  warnings?: string[];
  targetRtp?: number;
}

interface CaseComparePayload {
  left: CaseCompareSide;
  right: CaseCompareSide;
  comparison: {
    lean: 'left' | 'right' | 'tie';
    title: string;
    verdict: string;
    reasons: string[];
    deltas: { rtpPp: number; median: number; p90: number; lossPp: number; topMarginPp: number };
  };
}

interface ComparePreset {
  id: string;
  name: string;
  leftName: string;
  rightName: string;
  leftItemIds: string[];
  rightItemIds: string[];
  price: number;
  rolls: number;
  seed: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

interface ImportPreviewRow {
  name: string;
  itemIds: string[];
  items: number;
  price: number;
  rtp: number;
  deltaPp: number;
  warnings: string[];
  willCreate: boolean;
  willUpdate?: boolean;
  action?: 'create' | 'update';
  id?: string;
}

interface ImportPlan {
  ok: boolean;
  dryRun: boolean;
  format: string;
  planned: ImportPreviewRow[];
  wouldCreate: number;
  wouldUpdate?: number;
  importMode?: 'create' | 'merge';
  skipped: { name: string; reason: string }[];
  unresolved: string[];
  errors: string[];
  available: number;
  limit: number;
  targetRtp: number;
}

interface ImportPayload {
  format: 'csv' | 'json';
  data: string;
}

const STATUS_LABEL: Record<CaseHealthRow['status'], string> = {
  ok: 'в норме',
  low: 'ниже цели',
  high: 'выше цели',
  invalid: 'нет данных',
};

const SOURCE_LABEL: Record<CaseHealthRow['source'], string> = {
  manual: 'ручная',
  target: 'от RTP',
  catalog: 'каталог',
};

const EMPTY_FORM = { name: '', price: '', selected: [] as CustomItem[] };

export function AdminCases({ token }: { token: string }) {
  const { toast } = useApp();
  const [data, setData] = useState<CaseHealthPayload | null>(null);
  const [custom, setCustom] = useState<CustomPayload | null>(null);
  const [templates, setTemplates] = useState<CaseTemplateRow[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importPlan, setImportPlan] = useState<ImportPlan | null>(null);
  const [importPayload, setImportPayload] = useState<ImportPayload | null>(null);
  const [importMode, setImportMode] = useState<'create' | 'merge'>('create');
  const [templatePick, setTemplatePick] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const [builderOpen, setBuilderOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editPublished, setEditPublished] = useState(false);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [selected, setSelected] = useState<CustomItem[]>([]);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CustomItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [historyRows, setHistoryRows] = useState<CaseRevisionRow[]>([]);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [simulation, setSimulation] = useState<Simulation | null>(null);
  const [comparison, setComparison] = useState<CaseComparePayload | null>(null);
  const [simBusy, setSimBusy] = useState(false);
  const [presets, setPresets] = useState<ComparePreset[]>([]);
  const [presetName, setPresetName] = useState('');
  const [presetBusy, setPresetBusy] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const [health, customData, templateData, presetData] = await Promise.all([
        api.get<CaseHealthPayload>('/api/admin/cases/health', { 'x-admin-token': token }),
        api.get<CustomPayload>('/api/admin/cases/custom', { 'x-admin-token': token }),
        api.get<{ templates: CaseTemplateRow[] }>('/api/admin/cases/templates', { 'x-admin-token': token }),
        api.get<{ presets: ComparePreset[] }>('/api/admin/cases/custom/compare/presets', { 'x-admin-token': token }),
      ]);
      setData(health);
      setCustom(customData);
      setTemplates(templateData.templates);
      setPresets(presetData.presets);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'RTP-контроль не загрузился', 'error');
    }
  }, [token, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!builderOpen || !token) return;
    const needle = query.trim();
    if (needle.length < 2) {
      setResults([]);
      return;
    }
    let alive = true;
    setSearching(true);
    const timer = setTimeout(() => {
      void api
        .get<{ items: CustomItem[] }>(`/api/admin/cases/targets?q=${encodeURIComponent(needle)}&limit=18`, {
          'x-admin-token': token,
        })
        .then((payload) => {
          if (alive) setResults(payload.items);
        })
        .catch(() => {
          if (alive) setResults([]);
        })
        .finally(() => {
          if (alive) setSearching(false);
        });
    }, 260);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [builderOpen, query, token]);

  useEffect(() => {
    if (!builderOpen || !token || selected.length < (custom?.limits.itemsMin ?? 3)) {
      setPreview(null);
      return;
    }
    let alive = true;
    setPreviewBusy(true);
    const timer = setTimeout(() => {
      void api
        .post<Preview>(
          '/api/admin/cases/custom/preview',
          { itemIds: selected.map((item) => item.id), price: Number(price) || 0 },
          { 'x-admin-token': token },
        )
        .then((payload) => {
          if (alive) setPreview(payload);
        })
        .catch(() => {
          if (alive) setPreview(null);
        })
        .finally(() => {
          if (alive) setPreviewBusy(false);
        });
    }, 320);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [builderOpen, selected, price, token, custom?.limits.itemsMin]);

  const fit = async (row: CaseHealthRow) => {
    setBusy(row.id);
    try {
      await api.post(`/api/admin/cases/${encodeURIComponent(row.id)}/fit-price`, {}, { 'x-admin-token': token });
      await load();
      toast(`${row.name}: цена приведена к цели`, 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Цена не изменилась', 'error');
    } finally {
      setBusy(null);
    }
  };

  const fitAll = async () => {
    setBusy('all');
    try {
      const result = await api.post<{ changed: number; skipped: string[] }>(
        '/api/admin/cases/fit-all',
        {},
        { 'x-admin-token': token },
      );
      await load();
      const skipped = result.skipped.length ? ` · пропущено ${result.skipped.length}` : '';
      toast(`Выровнено кейсов: ${result.changed}${skipped}`, result.changed ? 'ok' : 'info');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось выровнять кейсы', 'error');
    } finally {
      setBusy(null);
    }
  };

  const reset = async () => {
    if (!window.confirm('Снять все ручные цены кейсов? В режиме «каталог» цены вернутся к базовым и RTP может уйти от цели.')) {
      return;
    }
    setBusy('reset');
    try {
      await api.post<{ removed: number }>('/api/admin/cases/reset-prices', {}, { 'x-admin-token': token });
      await load();
      toast('Ручные цены сняты, RTP пересчитан', 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось снять цены', 'error');
    } finally {
      setBusy(null);
    }
  };

  const startCreate = () => {
    setEditId(null);
    setEditPublished(false);
    setName('');
    setPrice('');
    setSelected([]);
    setQuery('');
    setResults([]);
    setPreview(null);
    setComparison(null);
    setBuilderOpen(true);
  };

  const startEdit = (row: CustomCaseRow) => {
    setEditId(row.id);
    setEditPublished(row.published);
    setName(row.name);
    setPrice(String(row.price));
    setSelected(row.contents.map((item) => ({ ...item })));
    setQuery('');
    setResults([]);
    setPreview(null);
    setComparison(null);
    setBuilderOpen(true);
  };

  const closeBuilder = () => {
    setBuilderOpen(false);
    setEditId(null);
    setResults([]);
  };

  const addItem = (item: CustomItem) => {
    setComparison(null);
    setSelected((current) => {
      if (current.some((entry) => entry.id === item.id)) return current;
      if (current.length >= (custom?.limits.itemsMax ?? 40)) {
        toast(`Не больше ${custom?.limits.itemsMax ?? 40} предметов`, 'info');
        return current;
      }
      return [...current, item];
    });
  };

  const removeItem = (id: string) => {
    setComparison(null);
    setSelected((current) => current.filter((item) => item.id !== id));
  };

  const save = async (publishNow: boolean) => {
    if (!name.trim()) {
      toast('Название кейса обязательно', 'info');
      return;
    }
    setSaving(true);
    try {
      const body = {
        name: name.trim(),
        itemIds: selected.map((item) => item.id),
        price: Number(price) || 0,
        published: publishNow || (Boolean(editId) && editPublished),
      };
      const result = editId
        ? await api.put<{ warnings?: string[] }>(`/api/admin/cases/custom/${editId}`, body, { 'x-admin-token': token })
        : await api.post<{ warnings?: string[] }>('/api/admin/cases/custom', body, { 'x-admin-token': token });
      await load();
      const staysPublished = publishNow || (Boolean(editId) && editPublished);
      toast(
        staysPublished
          ? `Кейс «${name.trim()}» сохранён на витрине${result.warnings?.length ? ' — есть предупреждения' : ''}`
          : `Черновик «${name.trim()}» сохранён`,
        'ok',
      );
      closeBuilder();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Кейс не сохранился', 'error');
    } finally {
      setSaving(false);
    }
  };

  const togglePublish = async (row: CustomCaseRow) => {
    setBusy(row.id);
    try {
      const result = await api.post<{ warnings?: string[] }>(
        `/api/admin/cases/custom/${row.id}/publish`,
        { published: !row.published },
        { 'x-admin-token': token },
      );
      await load();
      toast(
        row.published
          ? `«${row.name}» снят с витрины`
          : `«${row.name}» опубликован${result.warnings?.length ? ' с предупреждениями' : ''}`,
        'ok',
      );
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Статус не изменился', 'error');
    } finally {
      setBusy(null);
    }
  };

  const showHistory = async (row: CustomCaseRow) => {
    if (historyId === row.id) {
      setHistoryId(null);
      setHistoryRows([]);
      return;
    }
    setHistoryId(row.id);
    setHistoryRows([]);
    setHistoryBusy(true);
    try {
      const payload = await api.get<{ revisions: CaseRevisionRow[] }>(
        `/api/admin/cases/custom/${row.id}/revisions`,
        { 'x-admin-token': token },
      );
      setHistoryRows(payload.revisions);
    } catch (error) {
      setHistoryId(null);
      toast(error instanceof ApiError ? error.message : 'История не загрузилась', 'error');
    } finally {
      setHistoryBusy(false);
    }
  };

  const rollback = async (row: CustomCaseRow, revision: CaseRevisionRow) => {
    if (!window.confirm(`Вернуть версию от ${new Date(revision.at).toLocaleString('ru-RU')}? Кейс станет черновиком — опубликуете после проверки RTP.`)) return;
    setBusy(row.id);
    try {
      await api.post(`/api/admin/cases/custom/${row.id}/rollback`, { revisionId: revision.id }, { 'x-admin-token': token });
      await load();
      setHistoryId(null);
      setHistoryRows([]);
      toast(`«${row.name}» возвращён к версии ${new Date(revision.at).toLocaleDateString('ru-RU')} · проверьте и опубликуйте`, 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Версия не восстановилась', 'error');
    } finally {
      setBusy(null);
    }
  };

  const duplicate = async (row: CustomCaseRow) => {
    setBusy(row.id);
    try {
      const payload = await api.post<{ case?: { name: string } }>(
        `/api/admin/cases/custom/${row.id}/duplicate`,
        {},
        { 'x-admin-token': token },
      );
      await load();
      setHistoryId(null);
      toast(`Копия «${payload.case?.name ?? row.name}» создана как черновик`, 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Копия не создалась', 'error');
    } finally {
      setBusy(null);
    }
  };

  const saveTemplate = async () => {
    if (selected.length < 3) {
      toast('Сначала добавьте минимум 3 предмета', 'info');
      return;
    }
    const templateName = window.prompt('Название шаблона', name.trim() || 'Шаблон кейса');
    if (!templateName) return;
    setBusy('template');
    try {
      await api.post(
        '/api/admin/cases/templates',
        { name: templateName, itemIds: selected.map((item) => item.id), price: Number(price) || 0 },
        { 'x-admin-token': token },
      );
      await load();
      toast(`Шаблон «${templateName.trim()}» сохранён`, 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Шаблон не сохранился', 'error');
    } finally {
      setBusy(null);
    }
  };

  const applyTemplate = (templateId: string) => {
    setTemplatePick(templateId);
    const template = templates.find((entry) => entry.id === templateId);
    if (!template) return;
    setSelected(template.items.map((item) => ({ ...item })));
    setPrice(template.price ? String(template.price) : '');
    setQuery('');
    setResults([]);
    setSimulation(null);
    setComparison(null);
    toast(`Шаблон «${template.name}» загружен: ${template.count} предметов`, 'ok');
  };

  const runSimulation = async () => {
    if (selected.length < (custom?.limits.itemsMin ?? 3)) return;
    setSimBusy(true);
    try {
      const payload = await api.post<Simulation>(
        '/api/admin/cases/custom/simulate',
        { itemIds: selected.map((item) => item.id), price: Number(price) || 0, rolls: 5000, seed: `case-${editId ?? 'new'}` },
        { 'x-admin-token': token },
      );
      setSimulation(payload);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Симуляция не прошла', 'error');
    } finally {
      setSimBusy(false);
    }
  };

  const runCompare = async () => {
    const template = templates.find((entry) => entry.id === templatePick);
    if (!template || selected.length < (custom?.limits.itemsMin ?? 3)) {
      toast('Выберите шаблон и соберите минимум 3 предмета', 'info');
      return;
    }
    setSimBusy(true);
    try {
      const payload = await api.post<CaseComparePayload>(
        '/api/admin/cases/custom/compare',
        {
          left: {
            name: name.trim() || 'Текущий набор',
            itemIds: selected.map((item) => item.id),
            price: Number(price) || 0,
          },
          right: { name: template.name, itemIds: template.itemIds, price: template.price },
          rolls: 4000,
          seed: `compare-${template.id}`,
        },
        { 'x-admin-token': token },
      );
      setComparison(payload);
      setSimulation(null);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Сравнение не прошло', 'error');
    } finally {
      setSimBusy(false);
    }
  };

  const presetPayload = (preset: ComparePreset) => ({
    left: { name: preset.leftName, itemIds: preset.leftItemIds, price: preset.price },
    right: { name: preset.rightName, itemIds: preset.rightItemIds, price: preset.price },
    rolls: preset.rolls,
    seed: preset.seed,
  });

  const runPreset = async (preset: ComparePreset) => {
    setSimBusy(true);
    try {
      const payload = await api.post<CaseComparePayload>(
        '/api/admin/cases/custom/compare',
        presetPayload(preset),
        { 'x-admin-token': token },
      );
      setComparison(payload);
      setSimulation(null);
      setPresetName(preset.name);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Сравнение не прошло', 'error');
    } finally {
      setSimBusy(false);
    }
  };

  const savePreset = async () => {
    const template = templates.find((entry) => entry.id === templatePick);
    if (!template || selected.length < 3) {
      toast('Для сохранения нужен шаблон и минимум 3 предмета', 'info');
      return;
    }
    setPresetBusy(true);
    try {
      const payload = await api.post<{ presets: ComparePreset[] }>(
        '/api/admin/cases/custom/compare/presets',
        {
          name: presetName.trim() || `${name.trim() || 'Набор'} против ${template.name}`,
          leftName: name.trim() || 'Текущий набор',
          rightName: template.name,
          leftItemIds: selected.map((item) => item.id),
          rightItemIds: template.itemIds,
          price: Number(price) || 0,
          rolls: 4000,
          seed: `compare-${template.id}`,
        },
        { 'x-admin-token': token },
      );
      setPresets(payload.presets);
      toast('Сравнение сохранено — можно повторить одной кнопкой', 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось сохранить сравнение', 'error');
    } finally {
      setPresetBusy(false);
    }
  };

  const deletePreset = async (id: string) => {
    setPresetBusy(true);
    try {
      const payload = await api.post<{ presets: ComparePreset[] }>(
        `/api/admin/cases/custom/compare/presets/${id}/delete`,
        {},
        { 'x-admin-token': token },
      );
      setPresets(payload.presets);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Не удалось удалить', 'error');
    } finally {
      setPresetBusy(false);
    }
  };

  const importFile = async (file: File | null) => {
    if (!file) return;
    setImportBusy(true);
    try {
      const data = await file.text();
      const format = file.name.toLowerCase().endsWith('.json') ? 'json' : 'csv';
      const result = await api.post<ImportPlan>(
        '/api/admin/cases/custom/import',
        { format, data, name: name.trim() || undefined, dryRun: true, mode: importMode },
        { 'x-admin-token': token },
      );
      setImportPlan(result);
      setImportPayload({ format, data });
      const writes = result.wouldCreate + (result.wouldUpdate ?? 0);
      toast(
        writes > 0
          ? `Проверьте импорт: создать ${result.wouldCreate}, обновить ${result.wouldUpdate ?? 0}, замечаний ${result.planned.reduce((sum, row) => sum + row.warnings.length, 0)}`
          : 'Импорт не создаст и не обновит ни одного кейса — смотрите причины',
        writes > 0 ? 'info' : 'error',
      );
    } catch (error) {
      setImportPlan(null);
      setImportPayload(null);
      toast(error instanceof ApiError ? error.message : 'Импорт не прошёл', 'error');
    } finally {
      setImportBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const confirmImport = async () => {
    if (!importPayload) return;
    setImportBusy(true);
    try {
      const result = await api.post<{
        created: { name: string }[];
        updated?: { name: string }[];
        skipped: { name: string; reason: string }[];
      }>(
        '/api/admin/cases/custom/import',
        { ...importPayload, name: name.trim() || undefined, mode: importMode },
        { 'x-admin-token': token },
      );
      await load();
      setImportPlan(null);
      setImportPayload(null);
      const extra = result.skipped.length ? ` · пропущено ${result.skipped.length}` : '';
      const changes = `создано ${result.created.length} · обновлено ${result.updated?.length ?? 0}`;
      toast(`Импорт: ${changes}${extra}`, result.created.length || result.updated?.length ? 'ok' : 'info');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Импорт не прошёл', 'error');
    } finally {
      setImportBusy(false);
    }
  };

  const cancelImport = () => {
    setImportPlan(null);
    setImportPayload(null);
  };

  const renameTemplate = async () => {
    const template = templates.find((entry) => entry.id === templatePick);
    if (!template) {
      toast('Выберите шаблон в списке', 'info');
      return;
    }
    const nextName = window.prompt('Новое имя шаблона', template.name);
    if (!nextName || nextName.trim() === template.name) return;
    setBusy('template');
    try {
      await api.put(
        `/api/admin/cases/templates/${template.id}`,
        { name: nextName.trim() },
        { 'x-admin-token': token },
      );
      await load();
      toast(`Шаблон переименован: «${nextName.trim()}»`, 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Шаблон не переименован', 'error');
    } finally {
      setBusy(null);
    }
  };

  const updateTemplate = async () => {
    const template = templates.find((entry) => entry.id === templatePick);
    if (!template) {
      toast('Выберите шаблон в списке', 'info');
      return;
    }
    if (selected.length < 3) {
      toast('Сначала добавьте минимум 3 предмета', 'info');
      return;
    }
    setBusy('template');
    try {
      await api.put(
        `/api/admin/cases/templates/${template.id}`,
        { itemIds: selected.map((item) => item.id), price: Number(price) || 0 },
        { 'x-admin-token': token },
      );
      await load();
      toast(`Шаблон «${template.name}» обновлён`, 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Шаблон не обновился', 'error');
    } finally {
      setBusy(null);
    }
  };

  const exportCases = async () => {
    setBusy('export');
    try {
      const payload = await api.get<unknown>('/api/admin/cases/custom/export', { 'x-admin-token': token });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `bubs-cases-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast('Экспорт готов: JSON со всеми своими кейсами', 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Экспорт не получился', 'error');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (row: CustomCaseRow) => {
    if (!window.confirm(`Удалить «${row.name}»? Открыть его будет нельзя, старые дропы останутся в инвентаре.`)) return;
    setBusy(row.id);
    try {
      await api.post(`/api/admin/cases/custom/${row.id}/delete`, {}, { 'x-admin-token': token });
      await load();
      toast('Кейс удалён', 'ok');
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Кейс не удалён', 'error');
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    setSimulation(null);
  }, [selected, price]);

  const rows = data ? (showAll ? data.cases : data.cases.filter((row) => row.status !== 'ok' || row.override || row.custom)) : [];
  const attention = data ? data.summary.high + data.summary.low + data.summary.invalid : 0;
  const selectedIds = useMemo(() => new Set(selected.map((item) => item.id)), [selected]);

  return (
    <section className="panel adminCases" id="admin-cases" aria-label="RTP-контроль кейсов">
      <div className="historyHead">
        <div>
          <h2>Кейсы и RTP</h2>
          <span className="historyHint">
            фактический возврат при текущей цене · цель {data?.targetRtp ?? '…'}% · допуск ±
            {data?.tolerancePp ?? 2} п.п.
          </span>
        </div>
        <div className="adminHeadActions">
          <button className="btn btnSm" onClick={startCreate}>
            <Hammer size={14} /> Собрать кейс
          </button>
          <button
            className="btn btnSm"
            onClick={() => void fitAll()}
            disabled={busy !== null || attention === 0}
            title={attention ? `Привести ${attention} кейсов к целевой марже` : 'Все кейсы уже в коридоре'}
          >
            <Sparkles size={14} /> Выровнять {attention || ''}
          </button>
          <button className="btn btnSm" onClick={() => void load()} disabled={busy !== null}>
            <RefreshCw size={14} /> Пересчитать
          </button>
          <button
            className="btn btnSm"
            onClick={() => void reset()}
            disabled={busy !== null || !data?.overrides}
            title={data?.overrides ? 'Снять все ручные цены' : 'Ручных цен нет'}
          >
            Снять ручные
          </button>
        </div>
      </div>

      {!data ? (
        <p className="adminHint">Считаем RTP по каталогу…</p>
      ) : (
        <>
          <div className="statTiles">
            <div className="statTile">
              <span>Всего кейсов</span>
              <b>{data.summary.total}</b>
            </div>
            <div className="statTile">
              <span>В норме</span>
              <b className={data.summary.ok === data.summary.total ? 'moneyPlus' : undefined}>{data.summary.ok}</b>
            </div>
            <div className="statTile">
              <span>Требуют внимания</span>
              <b className={attention > 0 ? 'moneyMinus' : undefined}>{attention}</b>
            </div>
            <div className="statTile">
              <span>Средний RTP</span>
              <b>{data.summary.averageRtp}%</b>
            </div>
            <div className="statTile">
              <span>Средняя маржа</span>
              <b>{data.summary.averageMargin}%</b>
            </div>
            <div className="statTile">
              <span>Своих кейсов</span>
              <b>{custom?.cases.length ?? 0}</b>
            </div>
          </div>

          <div className={`adminCaseMode ${data.mode === 'target-rtp' ? 'isAuto' : 'isManual'}`}>
            {data.mode === 'target-rtp' ? <CheckCircle2 size={15} /> : <ShieldAlert size={15} />}
            <span>
              {data.mode === 'target-rtp'
                ? 'Режим «целевой RTP»: цена пересчитывается от EV на каждый запрос. Ручная цена имеет приоритет.'
                : 'Режим «каталог»: цены фиксированные, RTP может уйти от цели. Подгоняйте кейсы вручную.'}
            </span>
          </div>

          {data.priceSource.kind !== 'steam' && (
            <p className="adminHint adminCaseWarn">
              <TriangleAlert size={14} aria-hidden="true" /> Цены оценочные: снимка Steam Market нет. RTP считается
              по формуле редкости — после `sync-prices` пересчитайте ещё раз.
            </p>
          )}

          {rows.length === 0 ? (
            <div className="adminCaseEmpty">
              <CheckCircle2 size={20} />
              <div>
                <b>Все кейсы в допуске</b>
                <span>Ручных цен и отклонений нет. Полный список — по кнопке ниже.</span>
              </div>
            </div>
          ) : (
            <div className="adminCaseTable" role="table" aria-label="RTP кейсов">
              <div className="adminCaseRow adminCaseHead" role="row">
                <span>кейс</span>
                <span>EV</span>
                <span>цена</span>
                <span>RTP</span>
                <span>маржа</span>
                <span>источник</span>
                <span />
              </div>
              {rows.map((row) => (
                <div className={`adminCaseRow caseHealth-${row.status}`} role="row" key={row.id}>
                  <span className="adminCaseName">
                    <b>
                      {row.name}
                      {row.custom && <em className={`adminCaseBadge ${row.published ? 'isLive' : ''}`}>{row.published ? 'свой' : 'черновик'}</em>}
                    </b>
                    <small>
                      {row.items} предметов · топ {money(row.topPrice)}
                      {row.override ? ` · ручная ${money(row.override)}` : ''}
                    </small>
                  </span>
                  <span>{money(row.ev)}</span>
                  <span>{money(row.price)}</span>
                  <span className={`caseRtpPill caseHealth-${row.status}`}>
                    {row.rtpPercent}%
                    <small>{STATUS_LABEL[row.status]}</small>
                  </span>
                  <span>{row.marginPercent}%</span>
                  <span className="adminCaseSource">{SOURCE_LABEL[row.source]}</span>
                  <span>
                    <button
                      className="btn btnSm"
                      onClick={() => void fit(row)}
                      disabled={busy !== null || row.status === 'invalid'}
                    >
                      <Sparkles size={13} /> К цели
                    </button>
                  </span>
                </div>
              ))}
            </div>
          )}

          <button className="adminCaseToggle" onClick={() => setShowAll((value) => !value)}>
            {showAll ? 'Скрыть кейсы в норме' : `Показать все ${data.summary.total} кейсов`}
          </button>

          {custom && (
            <div className="caseBuilderList">
              <div className="caseBuilderHead">
                <div>
                  <h3>Свои кейсы</h3>
                  <span>
                    {custom.cases.length} из {custom.limits.max} · черновик не виден игрокам
                  </span>
                </div>
                <div className="adminHeadActions">
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".csv,.json,text/csv,application/json"
                    className="visuallyHidden"
                    onChange={(event) => void importFile(event.target.files?.[0] ?? null)}
                  />
                  <button
                    className={`chip${importMode === 'merge' ? ' isOn' : ''}`}
                    onClick={() => {
                      setImportMode((mode) => (mode === 'merge' ? 'create' : 'merge'));
                      setImportPlan(null);
                      setImportPayload(null);
                    }}
                    title="Обновлять свои кейсы с тем же именем, а не создавать копию"
                  >
                    {importMode === 'merge' ? 'обновлять по имени' : 'только создавать'}
                  </button>
                  <button className="btn btnSm" onClick={() => fileRef.current?.click()} disabled={importBusy}>
                    <Upload size={13} /> {importBusy ? 'Импорт…' : 'Импорт'}
                  </button>
                  <button className="btn btnSm" onClick={() => void exportCases()} disabled={busy === 'export' || !custom.cases.length}>
                    <Download size={13} /> Экспорт
                  </button>
                  <button className="btn btnSm" onClick={startCreate}>
                    <Plus size={13} /> Новый
                  </button>
                </div>
              </div>
              {importPlan && (
                <div className="caseImportPreview" aria-label="Предпросмотр импорта">
                  <div className="caseBuilderSubhead">
                    <span>Предпросмотр импорта · {importPlan.format.toUpperCase()} · {importPlan.importMode === 'merge' ? 'merge по имени' : 'только новые'}</span>
                    <b>
                      создать {importPlan.wouldCreate} · обновить {importPlan.wouldUpdate ?? 0}
                    </b>
                  </div>
                  {importPlan.planned.length === 0 ? (
                    <p className="adminHint">Ни одного распознанного кейса. Проверьте формат и id предметов.</p>
                  ) : (
                    <div className="caseImportRows">
                      {importPlan.planned.map((row, index) => (
                        <div className={`caseImportRow ${row.willCreate || row.willUpdate ? '' : 'isBlocked'}`} key={`${row.name}-${index}`}>
                          <b>{row.name}</b>
                          <span>
                            {row.items} предметов · цена {money(row.price)}
                          </span>
                          <em className={Math.abs(row.deltaPp) <= (data?.tolerancePp ?? 2) ? 'isOk' : 'isBad'}>
                            RTP {row.rtp}% ({row.deltaPp > 0 ? '+' : ''}
                            {row.deltaPp} п.п.)
                          </em>
                          {row.warnings.length > 0 && (
                            <small title={row.warnings.join(' · ')}>
                              <TriangleAlert size={11} /> {row.warnings.length}
                            </small>
                          )}
                          <small className="caseImportAction">{row.action === 'update' ? 'обновит' : row.willCreate ? 'создаст' : 'лимит'}</small>
                        </div>
                      ))}
                    </div>
                  )}
                  {(importPlan.unresolved.length > 0 || importPlan.errors.length > 0 || importPlan.skipped.length > 0) && (
                    <p className="adminHint">
                      Не распознано: {importPlan.unresolved.length} · ошибок: {importPlan.errors.length} ·
                      пропущено: {importPlan.skipped.length}
                      {importPlan.skipped[0] ? ` · ${importPlan.skipped[0].name}: ${importPlan.skipped[0].reason}` : ''}
                    </p>
                  )}
                  <div className="caseImportFoot">
                    <span>
                      до подтверждения ничего не пишется · свободно {importPlan.available} из {importPlan.limit}
                    </span>
                    <button className="btn btnSm" onClick={cancelImport} disabled={importBusy}>
                      Отмена
                    </button>
                    <button
                      className="btn btnSm"
                      onClick={() => void confirmImport()}
                      disabled={importBusy || importPlan.wouldCreate + (importPlan.wouldUpdate ?? 0) === 0}
                    >
                      <Upload size={13} /> {importBusy ? 'Импорт…' : `Записать ${importPlan.wouldCreate + (importPlan.wouldUpdate ?? 0)}`}
                    </button>
                  </div>
                </div>
              )}
              {custom.cases.length === 0 ? (
                <p className="adminHint">
                  Соберите кейс из предметов каталога: минимум {custom.limits.itemsMin} предмета, RTP проверяется
                  до публикации.
                </p>
              ) : (
                <div className="caseBuilderRows">
                  {custom.cases.map((row) => (
                    <div className={`caseBuilderRow ${row.published ? 'isLive' : ''}`} key={row.id}>
                      <span className="caseBuilderCover">
                        {row.image ? <img src={row.image} alt="" loading="lazy" /> : <Hammer size={16} />}
                      </span>
                      <div className="caseBuilderInfo">
                        <b>
                          {row.name}
                          <em>{row.published ? 'на витрине' : 'черновик'}</em>
                        </b>
                        <span>
                          {row.items} предметов · EV {money(row.ev)} · цена {money(row.price)} · RTP {row.rtp}%
                          {row.revisionCount > 0 ? ` · версий: ${row.revisionCount}` : ''}
                        </span>
                      </div>
                      <div className="caseBuilderActions">
                        <button className="btn btnSm" onClick={() => startEdit(row)} disabled={busy === row.id}>
                          <Pencil size={12} /> Изменить
                        </button>
                        <button className="btn btnSm" onClick={() => void togglePublish(row)} disabled={busy === row.id}>
                          {row.published ? <EyeOff size={12} /> : <Eye size={12} />}
                          {row.published ? 'Скрыть' : 'Опубликовать'}
                        </button>
                        <button
                          className="iconBtn"
                          aria-label={`История версий ${row.name}`}
                          aria-expanded={historyId === row.id}
                          onClick={() => void showHistory(row)}
                          disabled={busy === row.id || historyBusy}
                          title={`История версий${row.revisionCount ? `: ${row.revisionCount}` : ''}`}
                        >
                          <History size={13} />
                        </button>
                        <button
                          className="iconBtn"
                          aria-label={`Дублировать ${row.name}`}
                          onClick={() => void duplicate(row)}
                          disabled={busy === row.id || custom.cases.length >= custom.limits.max}
                          title="Дублировать в черновик"
                        >
                          <Copy size={13} />
                        </button>
                        <button
                          className="iconBtn"
                          aria-label={`Удалить ${row.name}`}
                          onClick={() => void remove(row)}
                          disabled={busy === row.id}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                      {historyId === row.id && (
                        <div className="caseRevisions">
                          {historyBusy ? (
                            <span className="adminHint">Загружаем историю…</span>
                          ) : historyRows.length === 0 ? (
                            <span className="adminHint">Пока нет сохранённых версий: измените название, цену или состав.</span>
                          ) : (
                            historyRows.map((revision) => (
                              <div className="caseRevisionRow" key={revision.id}>
                                <div>
                                  <b>{new Date(revision.at).toLocaleString('ru-RU')}</b>
                                  <span>
                                    {revision.items} предметов · цена {money(revision.price)} · RTP {revision.rtp}%
                                    {revision.published ? ' · был на витрине' : ''}
                                    {revision.available ? '' : ' · предметы недоступны'}
                                  </span>
                                </div>
                                <button
                                  className="btn btnSm"
                                  onClick={() => void rollback(row, revision)}
                                  disabled={busy === row.id || !revision.available}
                                >
                                  <RotateCcw size={12} /> Вернуть
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {builderOpen && (
        <div className="caseBuilder" aria-label="Конструктор кейса">
          <div className="caseBuilderHead">
            <div>
              <h3>{editId ? 'Изменить кейс' : 'Собрать кейс'}</h3>
              <span>веса задаёт редкость площадки · RTP проверяется до публикации</span>
            </div>
            <button className="iconBtn" onClick={closeBuilder} aria-label="Закрыть конструктор">
              <X size={16} />
            </button>
          </div>

          <div className="caseBuilderForm">
            <label className="field">
              <span>Название</span>
              <input
                value={name}
                maxLength={custom?.limits.nameMax ?? 48}
                onChange={(event) => setName(event.target.value)}
                placeholder="Например, «Ночная смена»"
              />
            </label>
            <label className="field">
              <span>Цена, капли (пусто — от EV)</span>
              <input
                type="number"
                min={0}
                max={1_000_000}
                step={1}
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                placeholder={preview ? String(preview.suggestedPrice) : 'авто'}
              />
            </label>
          </div>

          <div className="caseBuilderTools">
            <label className="caseBuilderTool">
              <LayoutTemplate size={13} />
              <select
                value={templatePick}
                onChange={(event) => (event.target.value ? applyTemplate(event.target.value) : setTemplatePick(''))}
                aria-label="Загрузить шаблон"
              >
                <option value="">Шаблон…</option>
                {templates.map((template) => (
                  <option value={template.id} key={template.id}>
                    {template.name} · {template.count} шт.
                  </option>
                ))}
              </select>
            </label>
            <button className="btn btnSm" onClick={() => void saveTemplate()} disabled={selected.length < 3 || busy === 'template'}>
              Сохранить как шаблон
            </button>
            <button className="btn btnSm" onClick={() => void renameTemplate()} disabled={!templatePick || busy === 'template'}>
              Переименовать
            </button>
            <button
              className="btn btnSm"
              onClick={() => void updateTemplate()}
              disabled={!templatePick || selected.length < 3 || busy === 'template'}
            >
              Обновить шаблон
            </button>
            <button className="btn btnSm" onClick={() => void runSimulation()} disabled={selected.length < 3 || simBusy}>
              <Film size={13} /> {simBusy ? 'Крутим…' : 'Прокрутить 5 000'}
            </button>
            <button
              className="btn btnSm"
              onClick={() => void runCompare()}
              disabled={!templatePick || selected.length < 3 || simBusy}
              title="Сравнить текущий набор с выбранным шаблоном"
            >
              <ArrowLeftRight size={13} /> Сравнить
            </button>
          </div>

          <div className="casePresetBar" aria-label="Сохранённые сравнения">
            <input
              value={presetName}
              onChange={(event) => setPresetName(event.target.value)}
              placeholder="Название сравнения"
              maxLength={60}
              aria-label="Название сохранённого сравнения"
            />
            <button
              className="btn btnSm"
              onClick={() => void savePreset()}
              disabled={presetBusy || !templatePick || selected.length < 3}
              title="Сохранить текущий набор и выбранный шаблон"
            >
              Сохранить сравнение
            </button>
            {presets.length === 0 ? (
              <span>пока нет сохранённых · сравнение можно повторить после перезагрузки</span>
            ) : (
              presets.map((preset) => (
                <span className="casePresetChip" key={preset.id}>
                  <button onClick={() => void runPreset(preset)} disabled={simBusy} title={`${preset.leftItemIds.length} против ${preset.rightItemIds.length} · ${preset.rolls} прокруток`}>
                    {preset.name}
                  </button>
                  <button
                    className="casePresetDelete"
                    onClick={() => void deletePreset(preset.id)}
                    disabled={presetBusy}
                    aria-label={`Удалить сравнение ${preset.name}`}
                  >
                    ×
                  </button>
                </span>
              ))
            )}
          </div>

          <div className="caseBuilderSelected">
            <div className="caseBuilderSubhead">
              <span>Предметы</span>
              <b>
                {selected.length} / {custom?.limits.itemsMax ?? 40}
              </b>
            </div>
            {selected.length === 0 ? (
              <p className="adminHint">Найдите предметы по названию и добавьте их в кейс.</p>
            ) : (
              <div className="caseBuilderChips">
                {selected.map((item) => (
                  <span className="caseBuilderChip" key={item.id}>
                    <img src={item.image} alt="" loading="lazy" />
                    <span>
                      <b>{item.name}</b>
                      <small>
                        {item.tier} · {money(item.price)}
                      </small>
                    </span>
                    <button type="button" onClick={() => removeItem(item.id)} aria-label={`Убрать ${item.name}`}>
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="caseBuilderSearch">
            <Search size={14} aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Поиск: AWP | Dragon Lore, AK-47…"
              aria-label="Поиск предметов для кейса"
            />
            {searching && <span>ищем…</span>}
          </div>
          {results.length > 0 && (
            <div className="caseBuilderResults">
              {results.map((item) => {
                const picked = selectedIds.has(item.id);
                return (
                  <button
                    type="button"
                    className={`caseBuilderResult ${picked ? 'isPicked' : ''}`}
                    key={item.id}
                    onClick={() => (picked ? removeItem(item.id) : addItem(item))}
                  >
                    <img src={item.image} alt="" loading="lazy" />
                    <span>
                      <b>{item.name}</b>
                      <small>
                        {item.tier} · {money(item.price)}
                      </small>
                    </span>
                    {picked ? <CheckCircle2 size={14} /> : <Plus size={14} />}
                  </button>
                );
              })}
            </div>
          )}

          <div className={`caseBuilderPreview ${preview ? `status-${Math.abs(preview.deltaPp) <= (data?.tolerancePp ?? 2) ? 'ok' : 'bad'}` : ''}`}>
            {preview ? (
              <>
                <div>
                  <span>EV</span>
                  <b>{money(preview.ev)}</b>
                </div>
                <div>
                  <span>Цена</span>
                  <b>{money(preview.price)}</b>
                </div>
                <div>
                  <span>RTP</span>
                  <b>{preview.rtp}%</b>
                </div>
                <div>
                  <span>Маржа</span>
                  <b>{preview.marginPercent}%</b>
                </div>
                <div>
                  <span>Δ к цели</span>
                  <b>{preview.deltaPp > 0 ? '+' : ''}{preview.deltaPp} п.п.</b>
                </div>
                <div className="caseBuilderTiers">
                  {preview.tiers.map((tier) => (
                    <span key={tier.tier} title={`${tier.count} предмет(ов)`}>
                      {tier.tier.replace(' Grade', '')} {tier.chance}%
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <span className="adminHint">
                {selected.length < (custom?.limits.itemsMin ?? 3)
                  ? `Добавьте минимум ${custom?.limits.itemsMin ?? 3} предмета${previewBusy ? ' · считаем…' : ''}`
                  : previewBusy
                    ? 'Считаем RTP…'
                    : 'Предпросмотр появится здесь'}
              </span>
            )}
          </div>

          {preview?.warnings.map((warning) => (
            <p className="adminHint adminCaseWarn" key={warning}>
              <TriangleAlert size={14} aria-hidden="true" /> {warning}
            </p>
          ))}

          {comparison && (
            <div className="caseCompare" aria-label="Сравнение двух наборов">
              <div className="caseSimHead">
                <div>
                  <b>{comparison.comparison.title}</b>
                  <span>{comparison.comparison.verdict}</span>
                </div>
                <button className="btn btnSm" onClick={() => setComparison(null)}>
                  Скрыть
                </button>
              </div>
              <div className="caseCompareGrid">
                {[comparison.left, comparison.right].map((side, index) => (
                  <div className={`caseCompareCard${comparison.comparison.lean === (index === 0 ? 'left' : 'right') ? ' isBetter' : ''}`} key={`${side.name}-${index}`}>
                    <span>{index === 0 ? 'Текущий' : 'Шаблон'}</span>
                    <b>{side.name}</b>
                    <dl>
                      <div><dt>RTP</dt><dd>{side.rtp}%</dd></div>
                      <div><dt>медиана</dt><dd>×{side.medianMultiple}</dd></div>
                      <div><dt>p90</dt><dd>×{side.p90Multiple}</dd></div>
                      <div><dt>без выигрыша</dt><dd>{side.lossRate}%</dd></div>
                      <div><dt>топ-шанс</dt><dd>{side.topObserved}% ± {side.topChanceMargin}</dd></div>
                    </dl>
                    <small>{side.rolls.toLocaleString('ru-RU')} прокруток · цена {money(side.price)} · интервал топ-дропа {side.topChanceLow}–{side.topChanceHigh}%</small>
                    {side.warnings?.map((warning) => (
                      <small className="caseCompareWarning" key={warning}>
                        {warning}
                      </small>
                    ))}
                  </div>
                ))}
              </div>
              <ul className="caseCompareReasons">
                {comparison.comparison.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
              <p className="adminHint">
                Разница RTP — прямой возврат игроку; медиана и доля пустых прокруток — ощущение кейса. Если интервалы
                топ-дропа пересекаются, разница может быть шумом: увеличьте число прокруток.
              </p>
            </div>
          )}

          {simulation && (
            <div className="caseSim" aria-label="Предпросмотр рила">
              <div className="caseSimHead">
                <div>
                  <b>Рил на {simulation.rolls.toLocaleString('ru-RU')} открытий</b>
                  <span>
                    топ «{simulation.topName}» — {simulation.topChance}% · выпал {simulation.topHits} раз · по прогону{' '}
                    {simulation.topObserved}% ± {simulation.topChanceMargin} п.п.
                  </span>
                </div>
                <button className="btn btnSm" onClick={() => void runSimulation()} disabled={simBusy}>
                  {simBusy ? 'Крутим…' : 'Ещё прогон'}
                </button>
              </div>
              <div className="caseSimReel">
                {simulation.samples.map((sample, index) => (
                  <div className={`caseSimDrop ${sample.multiple >= 1 ? 'isProfit' : ''}`} key={`${sample.id}-${index}`} title={`${sample.name} · ${money(sample.price)}`}>
                    <img src={sample.image} alt="" loading="lazy" />
                    <span>×{sample.multiple}</span>
                  </div>
                ))}
              </div>
              <div className="caseSimStats">
                <span>
                  медиана <b>×{simulation.medianMultiple}</b>
                </span>
                <span>
                  p90 <b>×{simulation.p90Multiple}</b>
                </span>
                <span>
                  без выигрыша <b>{simulation.lossRate}%</b>
                </span>
                <span>
                  в плюсе <b>{simulation.profitRate}%</b>
                </span>
                <span>
                  средний дроп <b>{money(simulation.averageDrop)}</b>
                </span>
                <span>
                  RTP <b>{simulation.rtp}%</b>
                </span>
              </div>
              <p className="adminHint">
                Детерминированный прогон: одинаковый состав и сид дают тот же результат. Лучший дроп{' '}
                {simulation.best ? `${simulation.best.name} (${money(simulation.best.price)})` : '—'}, худший{' '}
                {simulation.worst ? `${simulation.worst.name} (${money(simulation.worst.price)})` : '—'}. Рилы не
                выплачиваются — это проверка ощущения кейса до публикации.
              </p>
            </div>
          )}

          <div className="caseBuilderFoot">
            <p className="adminHint">
              Дешёвые Consumer/Industrial предметы попадают в полосу «армейское»: в движке пять полос редкости.
              Опубликовать можно только кейс в допуске ±{data?.tolerancePp ?? 2} п.п.
            </p>
            <div className="adminHeadActions">
              <button className="btn btnSm" onClick={() => void save(false)} disabled={saving}>
                {editId ? (editPublished ? 'Сохранить изменения' : 'Сохранить черновик') : 'Сохранить черновик'}
              </button>
              <button className="btn btnSm btnGreen" onClick={() => void save(true)} disabled={saving || !preview}>
                <ChevronDown size={13} /> Опубликовать
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
