import { inspectSkinPattern } from '../../shared/skin-changer.ts';

export function WearFloatBar({
  uid,
  name,
  floatValue,
  compact = false,
}: {
  uid: string;
  name: string;
  floatValue: number;
  compact?: boolean;
}) {
  const info = inspectSkinPattern(uid, floatValue, name);
  const pct = Math.min(99.2, Math.max(0.8, info.floatClamped * 100));

  return (
    <div className={`wearInspector${compact ? ' isCompact' : ''}`} aria-label={`Износ ${info.wearCode}, float ${info.floatClamped.toFixed(4)}, паттерн ${info.paintSeed}`}>
      <div className="wearInspectorTop">
        <span className="wearCodeBadge">{info.wearCode}</span>
        <span className="wearFloatVal">float {info.floatClamped.toFixed(4)}</span>
        <span className="wearSeedVal">паттерн #{info.paintSeed}</span>
        {info.specialTag && <em className="wearSpecialTag">{info.specialTag}</em>}
      </div>
      <div className="wearSpectrum" aria-hidden="true">
        <span className="wearSeg isFn" style={{ width: '7%' }} />
        <span className="wearSeg isMw" style={{ width: '8%' }} />
        <span className="wearSeg isFt" style={{ width: '23%' }} />
        <span className="wearSeg isWw" style={{ width: '7%' }} />
        <span className="wearSeg isBs" style={{ width: '55%' }} />
        <i className="wearPointer" style={{ left: `${pct}%` }} />
      </div>
    </div>
  );
}
