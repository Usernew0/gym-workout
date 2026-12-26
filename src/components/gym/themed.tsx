/**
 * Themed building blocks.
 *
 * A screen calls a block once with its data. The block returns the markup its
 * theme's mockup calls for, so the data layer and the page composition stay
 * single-source: one call site, five shapes.
 */
import { Minus, Plus, RotateCcw } from 'lucide-react';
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

export type NavItem = {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
};

/**
 * The member bottom nav.
 *
 * current    the shipped bar, untouched
 * volt       compact bar, active tab marked by a lime indicator bar
 * calm       a real floating pill: the bar sits inside a padded rail with the
 *            items on one rounded surface
 * scoreboard ruled cells, one per tab, separated by 2px ink rules
 * poster     a flat band strip, the active tab a solid ink block
 */
export function ThemedNav({
  items,
  active,
  onSelect,
  theme,
  className,
}: {
  items: NavItem[];
  active: string;
  onSelect: (id: string) => void;
  theme: ThemeId;
  className?: string;
}) {
  if (theme === 'calm') {
    return (
      <nav className={className}>
        <div className="th-nav-rail">
          <div className="th-nav-pill">
            {items.map((tab) => {
              const on = active === tab.id;
              return (
                <button key={tab.id} type="button" onClick={() => onSelect(tab.id)} className={`th-nav-pill-item ${on ? 'is-on' : ''}`}>
                  <tab.icon className="th-nav-icon" />
                  <span className="th-nav-label">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>
    );
  }

  if (theme === 'scoreboard') {
    return (
      <nav className={className}>
        <div className="th-nav-ruled">
          {items.map((tab) => {
            const on = active === tab.id;
            return (
              <button key={tab.id} type="button" onClick={() => onSelect(tab.id)} className={`th-nav-cell ${on ? 'is-on' : ''}`}>
                <tab.icon className="th-nav-icon" />
                <span className="th-nav-label">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  if (theme === 'poster') {
    return (
      <nav className={className}>
        <div className="th-nav-band">
          {items.map((tab) => {
            const on = active === tab.id;
            return (
              <button key={tab.id} type="button" onClick={() => onSelect(tab.id)} className={`th-nav-block ${on ? 'is-on' : ''}`}>
                <tab.icon className="th-nav-icon" />
                <span className="th-nav-label">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  if (theme === 'cards') {
    return (
      <nav className={className}>
        <div className="th-nav-cards">
          {items.map((tab) => {
            const on = active === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelect(tab.id)}
                aria-current={on ? 'page' : undefined}
                className={`th-nav-cards-item ${on ? 'is-on' : ''}`}
              >
                <tab.icon className="th-nav-icon" />
                <span className="th-nav-label">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  if (theme === 'volt') {
    return (
      <nav className={className}>
        <div className="th-nav-compact">
          {items.map((tab) => {
            const on = active === tab.id;
            return (
              <button key={tab.id} type="button" onClick={() => onSelect(tab.id)} className={`th-nav-compact-item ${on ? 'is-on' : ''}`}>
                <span className="th-nav-mark" aria-hidden="true" />
                <tab.icon className="th-nav-icon" />
                <span className="th-nav-label">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  return (
    <nav className={className}>
      <div className="grid grid-cols-6 px-1">
        {items.map((tab) => {
          const on = active === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelect(tab.id)}
              className="relative flex flex-col items-center gap-0.5 pt-2.5 pb-1.5 font-bold active:scale-95 transition-transform cursor-pointer"
            >
              {on && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-red-500" />}
              <tab.icon className={`w-5 h-5 ${on ? 'text-red-400' : 'text-neutral-500'}`} />
              <span className={`th-nav-label ${on ? 'text-red-300' : 'text-neutral-500'}`}>{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * The theme picker in Profile.
 *
 * current    the shipped radio cards
 * volt       compact rows, swatch on the strip
 * calm       large rounded pills, swatch across the top
 * scoreboard ruled cells with a mono name and a boxed check
 * poster     flat swatch blocks on the band, ink labels, active one outlined
 */
export function ThemePicker({
  options,
  selected,
  adminDefault,
  onSelect,
  theme,
  labels,
}: {
  options: { id: ThemeId; name: string; swatch: [string, string, string, string] }[];
  selected: ThemeId;
  adminDefault: ThemeId;
  onSelect: (id: ThemeId) => void;
  theme: ThemeId;
  labels: { gymDefault: string };
}) {
  const swatch = (meta: { swatch: [string, string, string, string] }) => (
    <span className="th-pick-swatch" aria-hidden="true">
      {meta.swatch.map((c, i) => (
        <span key={i} style={{ background: c }} />
      ))}
    </span>
  );

  if (theme === 'poster') {
    return (
      <div role="radiogroup" className="th-pick th-pick-poster">
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={selected === o.id} onClick={() => onSelect(o.id)} className={`th-pick-block ${selected === o.id ? 'is-on' : ''}`}>
            {swatch(o)}
            <span className="th-pick-name">{o.name}</span>
            {adminDefault === o.id && <span className="th-pick-note">{labels.gymDefault}</span>}
          </button>
        ))}
      </div>
    );
  }

  if (theme === 'scoreboard') {
    return (
      <div role="radiogroup" className="th-pick th-pick-ruled">
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={selected === o.id} onClick={() => onSelect(o.id)} className={`th-pick-cell ${selected === o.id ? 'is-on' : ''}`}>
            <span className="th-pick-mark">{selected === o.id ? '✓' : ''}</span>
            <span className="th-pick-name">{o.name}</span>
            {swatch(o)}
            {adminDefault === o.id && <span className="th-pick-note">{labels.gymDefault}</span>}
          </button>
        ))}
      </div>
    );
  }

  if (theme === 'calm') {
    return (
      <div role="radiogroup" className="th-pick th-pick-calm">
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={selected === o.id} onClick={() => onSelect(o.id)} className={`th-pick-pill ${selected === o.id ? 'is-on' : ''}`}>
            {swatch(o)}
            <span className="th-pick-name">{o.name}</span>
            {adminDefault === o.id && <span className="th-pick-note">{labels.gymDefault}</span>}
          </button>
        ))}
      </div>
    );
  }

  if (theme === 'volt') {
    return (
      <div role="radiogroup" className="th-pick th-pick-rows">
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={selected === o.id} onClick={() => onSelect(o.id)} className={`th-pick-row ${selected === o.id ? 'is-on' : ''}`}>
            {swatch(o)}
            <span className="th-pick-name">{o.name}</span>
            {adminDefault === o.id && <span className="th-pick-note">{labels.gymDefault}</span>}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div role="radiogroup" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
      {options.map((o) => {
        const on = selected === o.id;
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => onSelect(o.id)} className={`min-w-0 text-start rounded-xl border p-2.5 cursor-pointer transition-colors ${on ? 'border-red-500/70 bg-red-500/10' : 'border-white/10 bg-neutral-950/60 hover:border-white/25'}`}>
            {swatch(o)}
            <span className="mt-1.5 flex items-center justify-between gap-1">
              <span className={`th-pick-name min-w-0 break-words ${on ? 'text-white' : 'text-neutral-300'}`}>{o.name}</span>
              {on && <span className="text-[11px] text-red-400">✓</span>}
            </span>
            {adminDefault === o.id && <span className="mt-0.5 block text-[10px] text-neutral-500">{labels.gymDefault}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The water counter: minus, the glass count, plus, and the reset.
 *
 * Handlers and state are the caller's, so the number is the same in every theme;
 * only the shape of the control changes.
 */
/**
 * Volt draws the day's water as a strip of ticks across the whole card: you can
 * count what is left without reading a number, which is how the mockup has it.
 */
export function WaterTicks({ count, target }: { count: number; target: number }) {
  const cells = Math.min(24, Math.max(1, target || 1));
  return (
    <div className="th-water-ticks" role="img" aria-label={`${count} / ${cells}`}>
      {Array.from({ length: cells }).map((_, i) => (
        <span key={i} className={`th-water-tick${i < count ? ' is-on' : ''}`} />
      ))}
      {target > 24 ? <span className="th-water-tick-more">+{target - 24}</span> : null}
    </div>
  );
}

export function WaterCounter({
  theme,
  count,
  unitLabel,
  onDecrease,
  onIncrease,
  onReset,
  canDecrease,
  canIncrease,
  labels,
  target,
}: {
  theme: ThemeId;
  count: number;
  unitLabel: string;
  onDecrease: () => void;
  onIncrease: () => void;
  onReset: () => void;
  canDecrease: boolean;
  canIncrease: boolean;
  labels: { decrease: string; increase: string; reset: string };
  /** Glasses the day asks for, when the theme draws them as a tick strip. */
  target?: number;
}) {
  const reset = count > 0 && (
    <button type="button" onClick={onReset} aria-label={labels.reset} title={labels.reset} className="th-water-reset">
      {labels.reset}
    </button>
  );

  if (theme === 'poster') {
    return (
      <div className="th-water th-water-poster">
        <button type="button" onClick={onDecrease} disabled={!canDecrease} aria-label={labels.decrease} className="th-water-key">-</button>
        <span className="th-water-poster-count">
          <span className="gym-num">{count}</span>
          <span className="th-water-unit">{unitLabel}</span>
        </span>
        <button type="button" onClick={onIncrease} disabled={!canIncrease} aria-label={labels.increase} className="th-water-key th-water-key-ink">+</button>
        {reset}
      </div>
    );
  }

  if (theme === 'scoreboard') {
    return (
      <div className="th-water th-water-ruled">
        <button type="button" onClick={onDecrease} disabled={!canDecrease} aria-label={labels.decrease} className="th-water-cell">-</button>
        <span className="th-water-ruled-count">
          <span className="gym-num">{count}</span>
          <span className="th-water-unit">{unitLabel}</span>
        </span>
        <button type="button" onClick={onIncrease} disabled={!canIncrease} aria-label={labels.increase} className="th-water-cell th-water-cell-ink">+</button>
        {reset}
      </div>
    );
  }

  if (theme === 'calm') {
    return (
      <div className="th-water th-water-calm">
        <button type="button" onClick={onDecrease} disabled={!canDecrease} aria-label={labels.decrease} className="th-water-round">-</button>
        <span className="th-water-calm-count">
          <span className="gym-num">{count}</span>
          <span className="th-water-unit">{unitLabel}</span>
        </span>
        <button type="button" onClick={onIncrease} disabled={!canIncrease} aria-label={labels.increase} className="th-water-round th-water-round-on">+</button>
        {reset}
      </div>
    );
  }

  if (theme === 'volt') {
    return (
      <div className="th-water th-water-compact">
        <div className="th-water-keys">
          <button type="button" onClick={onDecrease} disabled={!canDecrease} aria-label={labels.decrease} className="th-water-key">-</button>
          <span className="th-water-compact-count">
            <span className="gym-num">{count}</span>
            <span className="th-water-unit">{unitLabel}</span>
          </span>
          <button type="button" onClick={onIncrease} disabled={!canIncrease} aria-label={labels.increase} className="th-water-key th-water-key-lime">+</button>
          {reset}
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 self-start sm:self-center shrink-0">
      <button
        type="button"
        onClick={onDecrease}
        disabled={!canDecrease}
        aria-label={labels.decrease}
        className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl bg-neutral-900 hover:bg-neutral-800 disabled:opacity-35 border border-white/20 text-neutral-100 cursor-pointer transition-colors"
      >
        <Minus className="w-4 h-4" />
      </button>
      <div className="min-w-[74px] h-10 px-3 rounded-xl bg-neutral-950 border border-sky-500/30 flex items-center justify-center gap-1.5 font-mono tabular-nums" aria-live="polite">
        <span className="gym-num text-lg font-black text-white">{count}</span>
        <span className="text-[11px] text-neutral-400">{unitLabel}</span>
      </div>
      <button
        type="button"
        onClick={onIncrease}
        disabled={!canIncrease}
        aria-label={labels.increase}
        className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-35 border border-sky-400/50 text-white cursor-pointer transition-colors shadow"
      >
        <Plus className="w-4 h-4" />
      </button>
      {count > 0 && (
        <button
          type="button"
          onClick={onReset}
          aria-label={labels.reset}
          title={labels.reset}
          className="h-10 px-2.5 inline-flex items-center justify-center gap-1 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-neutral-400 hover:text-white cursor-pointer transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{labels.reset}</span>
        </button>
      )}
    </div>
  );
}
