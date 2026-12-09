/**
 * Themed building blocks.
 *
 * A screen calls a block once with its data. The block returns the markup its
 * theme's mockup calls for, so the data layer and the page composition stay
 * single-source: one call site, five shapes.
 */
import type { ThemeId } from '../../lib/theme';

export type StatItem = {
  label: string;
  value: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
};

/**
 * The four dashboard counters.
 *
 * current    the shipped tiles, untouched
 * volt       compact rows, one per stat, value right-aligned in the accent
 * calm       large soft cards, two per row, number over label
 * scoreboard boxed cells on a hard-ruled 2x2 grid, mono numerals
 * poster     a single flat ink strip, label over poster-scale number
 */
export function StatGrid({ items, theme }: { items: StatItem[]; theme: ThemeId }) {
  if (theme === 'poster') {
    return (
      <div className="th-strip">
        {items.map((s) => (
          <div key={s.label} className="th-strip-cell">
            <span className="th-strip-label">{s.label}</span>
            <span className="gym-num th-strip-value">{s.value}</span>
          </div>
        ))}
      </div>
    );
  }

  if (theme === 'scoreboard') {
    return (
      <div className="th-boxes">
        {items.map((s) => (
          <div key={s.label} className="th-box">
            <span className="th-box-label">{s.label}</span>
            <span className="gym-num th-box-value">{s.value}</span>
          </div>
        ))}
      </div>
    );
  }

  if (theme === 'calm') {
    return (
      <div className="th-big">
        {items.map((s) => (
          <div key={s.label} className="th-big-card">
            <s.icon className="th-big-icon" />
            <span className="gym-num th-big-value">{s.value}</span>
            <span className="th-big-label">{s.label}</span>
          </div>
        ))}
      </div>
    );
  }

  if (theme === 'volt') {
    return (
      <div className="th-rows">
        {items.map((s) => (
          <div key={s.label} className="th-row">
            <s.icon className="th-row-icon" />
            <span className="th-row-label">{s.label}</span>
            <span className="gym-num th-row-value">{s.value}</span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
      {items.map((s) => (
        <div key={s.label} className="rounded-xl border border-white/10 bg-black/40 px-3 py-2 min-w-[78px]">
          <div className={`flex items-center gap-1.5 text-[10px] text-neutral-400 font-semibold`}>
            <s.icon className="w-3.5 h-3.5 text-red-500" /> {s.label}
          </div>
          <div className={`gym-num gym-num-md text-lg font-black text-white mt-0.5 ${String(s.value).endsWith('%') ? 'gym-num-accent' : ''}`}>{s.value}</div>
        </div>
      ))}
    </div>
  );
}

/**
 * The bar above the dashboard hero.
 *
 * current, volt and calm render nothing here: their hero is one card. Scoreboard
 * gets the mockup's black header bar; poster gets a band label.
 */
export function TodayBar({ theme, label }: { theme: ThemeId; label: string }) {
  if (theme === 'scoreboard') return <div className="th-today-bar">{label}</div>;
  if (theme === 'poster') return <div className="th-band-label">{label}</div>;
  return null;
  // current, volt and calm have no bar: their hero carries the label itself.
}
