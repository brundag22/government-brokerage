import React from 'react';
import { Check, AlertTriangle } from 'lucide-react';
import { STAGES, STAGE_META } from '../lib/format.js';

export function StageTracker({ stage }) {
  const currentIdx = STAGE_META[stage]?.index ?? 0;

  return (
    <div className="tracker" aria-label="7-stage request tracker">
      {STAGES.map((s, idx) => {
        const isActionFlagged = s.key === 'action_required' && stage === 'action_required';
        const isSkippedAction = s.key === 'action_required' && currentIdx > 3;
        const isDone = idx < currentIdx && !isSkippedAction;
        const isCurrent = idx === currentIdx && !isActionFlagged;

        let cls = 'tracker-step';
        if (isActionFlagged) cls += ' flagged';
        else if (isCurrent) cls += ' current';
        else if (isDone) cls += ' done';

        return (
          <div key={s.key} className={cls} title={s.desc}>
            <div className="tracker-dot mono">
              {isActionFlagged ? <AlertTriangle size={13} /> : isDone ? <Check size={13} /> : idx + 1}
            </div>
            <span className="tracker-label">{s.short}</span>
          </div>
        );
      })}
    </div>
  );
}
