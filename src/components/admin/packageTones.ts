/**
 * One colour per package, so a list of them can be read at a glance.
 *
 * The packages screen used to be one grey card after another, and two packages read as
 * one block of switches. The colour is chosen by the package's position in the list and
 * is never stored: it is a way to tell the cards apart on screen, not part of the
 * package, so renaming or reordering one never changes what it grants.
 *
 * Kept in its own module because two screens use it (the cards and the ledger rows) and
 * a palette copied into both would drift.
 */
export interface PackageTone {
  /** The card's own border and wash. */
  card: string;
  /** A small chip in the same colour, for the number and the package name. */
  chip: string;
  /** The solid bar or dot that carries the colour at a glance. */
  bar: string;
}

export const PACKAGE_TONES: PackageTone[] = [
  { card: 'border-amber-400/35 bg-amber-500/[0.07]', chip: 'border-amber-400/50 bg-amber-500/20 text-amber-100', bar: 'bg-amber-400' },
  { card: 'border-sky-400/35 bg-sky-500/[0.07]', chip: 'border-sky-400/50 bg-sky-500/20 text-sky-100', bar: 'bg-sky-400' },
  { card: 'border-emerald-400/35 bg-emerald-500/[0.07]', chip: 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100', bar: 'bg-emerald-400' },
  { card: 'border-violet-400/35 bg-violet-500/[0.07]', chip: 'border-violet-400/50 bg-violet-500/20 text-violet-100', bar: 'bg-violet-400' },
  { card: 'border-rose-400/35 bg-rose-500/[0.07]', chip: 'border-rose-400/50 bg-rose-500/20 text-rose-100', bar: 'bg-rose-400' },
  { card: 'border-teal-400/35 bg-teal-500/[0.07]', chip: 'border-teal-400/50 bg-teal-500/20 text-teal-100', bar: 'bg-teal-400' },
  { card: 'border-orange-400/35 bg-orange-500/[0.07]', chip: 'border-orange-400/50 bg-orange-500/20 text-orange-100', bar: 'bg-orange-400' },
  { card: 'border-indigo-400/35 bg-indigo-500/[0.07]', chip: 'border-indigo-400/50 bg-indigo-500/20 text-indigo-100', bar: 'bg-indigo-400' },
];

/** The colour for the package at this position. Never negative, never out of range. */
export function toneFor(index: number): PackageTone {
  const size = PACKAGE_TONES.length;
  return PACKAGE_TONES[((index % size) + size) % size];
}
