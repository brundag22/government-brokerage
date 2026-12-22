import React from 'react';

export function SkeletonCards({ count = 4, height = 128 }) {
  return (
    <div className="catalog-grid">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="glass-card stack-sm" style={{ minHeight: height }}>
          <div className="skeleton" style={{ height: 14, width: '40%' }} />
          <div className="skeleton" style={{ height: 20, width: '78%' }} />
          <div className="skeleton" style={{ height: 12, width: '92%' }} />
          <div className="skeleton" style={{ height: 12, width: '60%' }} />
        </div>
      ))}
    </div>
  );
}

export function SkeletonTable({ rows = 5 }) {
  return (
    <div className="glass-card stack">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton" style={{ height: 28, width: '100%' }} />
      ))}
    </div>
  );
}
