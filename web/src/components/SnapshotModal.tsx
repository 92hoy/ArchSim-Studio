import { useCallback, useEffect, useState } from 'react';
import type { Snapshot } from '@shared/api/contracts';
import type { ArchSpec, Workload } from '@shared/dsl';
import { AlertCircle, CheckCircle2, FolderOpen, Loader2, RefreshCw, Save } from 'lucide-react';
import {
  apiListSnapshots,
  apiLoadSnapshot,
  apiSaveSnapshot,
  describeApiError,
  type SnapshotSummary,
} from '../lib/api';
import { formatDateTime } from '../lib/format';
import { Sheet } from './ui';

interface SnapshotModalProps {
  open: boolean;
  spec: ArchSpec;
  workload: Workload;
  onClose: () => void;
  onLoaded: (snapshot: Snapshot) => void;
}

export function SnapshotModal({ open, spec, workload, onClose, onLoaded }: SnapshotModalProps) {
  const [name, setName] = useState('');
  const [snapshots, setSnapshots] = useState<SnapshotSummary[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<ReturnType<typeof describeApiError> | null>(null);

  const fetchList = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const res = await apiListSnapshots();
      setSnapshots(res.snapshots);
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setName(spec.name);
    setSavedMsg(null);
    void fetchList();
  }, [open, spec.name, fetchList]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError({ title: '설계도 이름을 입력하세요', detail: '1~80자로 입력해 주세요.', issues: [] });
      return;
    }
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const saved = await apiSaveSnapshot(trimmed, spec, workload);
      setSavedMsg(`"${saved.name}"을(를) 저장했습니다.`);
      await fetchList();
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleLoad = async (id: string) => {
    setLoadingId(id);
    setError(null);
    try {
      const snap = await apiLoadSnapshot(id);
      onLoaded(snap);
      onClose();
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <Sheet open={open} title="저장과 불러오기" description="서버에 저장되며, 이 주소를 아는 누구나 목록을 볼 수 있습니다." onClose={onClose} testId="snapshot-modal" width="max-w-lg">
        {/* Save form */}
        <form onSubmit={handleSave} className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor="snapshot-name-input" className="sr-only">
            설계도 이름
          </label>
          <input
            id="snapshot-name-input"
            data-testid="snapshot-name-input"
            type="text"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="설계도 이름 (예: 커머스 캐시 증설안)"
            className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-page px-3 text-xs text-slate-100 placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={saving}
            data-testid="snapshot-save-btn"
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-chalk px-4 text-xs font-bold text-ink hover:bg-chalk-soft disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
            <span>저장</span>
          </button>
        </form>

        {savedMsg && (
          <div className="mt-3 flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <span>{savedMsg}</span>
          </div>
        )}

        {error && (
          <div role="alert" className="mt-3 rounded-lg border border-rose-500/40 bg-rose-950/35 p-3 text-xs text-rose-200">
            <div className="flex items-start gap-1.5 font-semibold">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
              <span>{error.title}</span>
            </div>
            <p className="mt-1 text-2xs text-rose-200/85">{error.detail}</p>
          </div>
        )}

        {/* Saved Snapshots List */}
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">저장된 설계도 {snapshots.length}개</span>
            <button
              type="button"
              onClick={fetchList}
              disabled={loadingList}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-2xs text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              <RefreshCw className={`h-3 w-3 ${loadingList ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>목록 갱신</span>
            </button>
          </div>

          <div className="space-y-1.5 overflow-y-auto pr-1">
            {snapshots.length === 0 && !loadingList && (
              <div className="rounded-xl border border-dashed border-slate-800 py-6 text-center text-xs text-slate-400">
                아직 저장된 설계도가 없습니다. 위에서 이름을 적고 저장해 보세요.
              </div>
            )}
            {snapshots.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-page px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-100">{item.name}</div>
                  <div className="text-2xs text-slate-400 tabular-nums">{formatDateTime(item.createdAt)}</div>
                </div>
                <button
                  type="button"
                  disabled={loadingId === item.id}
                  onClick={() => handleLoad(item.id)}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-xs font-medium text-slate-100 hover:border-sky-500/60"
                >
                  {loadingId === item.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <FolderOpen className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                  )}
                  <span>불러오기</span>
                </button>
              </div>
            ))}
          </div>
        </div>
    </Sheet>
  );
}
