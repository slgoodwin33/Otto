// Body module calculations (no DOM, no requests): how much each muscle was worked and how fresh that is.
// The 13 keys are the values of exercises.primary_muscle and the names of the meshes in models/body-male.glb.
export const MUSCLES = [
  { key: 'chest', label: 'Chest', side: 'front' }, { key: 'back', label: 'Back', side: 'back' }, { key: 'shoulders', label: 'Shoulders', side: 'front' },
  { key: 'biceps', label: 'Biceps', side: 'front' }, { key: 'triceps', label: 'Triceps', side: 'back' }, { key: 'forearms', label: 'Forearms', side: 'front' },
  { key: 'core', label: 'Core', side: 'front' }, { key: 'glutes', label: 'Glutes', side: 'back' }, { key: 'quads', label: 'Quads', side: 'front' },
  { key: 'hamstrings', label: 'Hamstrings', side: 'back' }, { key: 'calves', label: 'Calves', side: 'back' }, { key: 'traps', label: 'Traps', side: 'back' },
  { key: 'lower_back', label: 'Lower back', side: 'back' }
];
export const WINDOWS = [7, 30, 90];
const FULL_SETS = 8;        // this many sets in the window = full colour (TD-00078)
const SECONDARY = 0.25;     // a set that only helps a muscle counts this much

export const dayGap = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);

// sets = [{ performed_on, is_warmup, exercise: { name, primary_muscle, secondary_muscles } }]. For each muscle:
// { key, label, side, lastOn, since, main, helped, exercises: [{ name, sets, helped }], heat 0…1 }; warm-ups don't count,
// lastOn / since look at everything logged, the rest only at the last `days` days.
export function muscleWork(sets, today, days) {
  const by = new Map(MUSCLES.map(m => [m.key, { ...m, lastOn: null, since: null, main: 0, helped: 0, lastMain: null, lastIn: null, ex: new Map() }]));
  const later = (a, b) => (!a || b > a ? b : a);
  for (const s of sets) {
    const e = s.exercise;
    if (s.is_warmup || !e || s.performed_on > today) continue;
    const inside = dayGap(s.performed_on, today) < days;
    const hit = (key, main) => {
      const m = by.get(key);
      if (!m) return;
      m.lastOn = later(m.lastOn, s.performed_on);
      if (!inside) return;
      m.lastIn = later(m.lastIn, s.performed_on);
      if (main) { m.main++; m.lastMain = later(m.lastMain, s.performed_on); } else m.helped++;
      const x = m.ex.get(e.name) || { name: e.name, sets: 0, helped: !main };
      x.sets++; m.ex.set(e.name, x);
    };
    hit(e.primary_muscle, true);
    for (const k of e.secondary_muscles || []) if (k !== e.primary_muscle) hit(k, false);
  }
  return [...by.values()].map(({ ex, lastMain, lastIn, ...m }) => {
    const on = lastMain || lastIn;
    return { ...m, since: m.lastOn ? dayGap(m.lastOn, today) : null, exercises: [...ex.values()].sort((a, b) => b.sets - a.sets),
      heat: on ? Math.min(1, (m.main + SECONDARY * m.helped) / FULL_SETS) * Math.max(0, 1 - dayGap(on, today) / days) : 0 };
  });
}

// What needs work first: never logged, then the longest ago, then the least work.
export const needsWork = list => [...list].sort((a, b) => (b.since ?? Infinity) - (a.since ?? Infinity) || a.heat - b.heat || a.label.localeCompare(b.label));

// The shortest window that has something in it (the longest one when nothing does).
export const bestWindow = (sets, today) => WINDOWS.find(d => sets.some(s => !s.is_warmup && s.performed_on <= today && dayGap(s.performed_on, today) < d)) || WINDOWS[0];

// Strength workouts in the window with no sets logged: Apple Watch says when, not which muscles.
export function unlogged(workouts, sets, today, days, dayOf) {
  const have = new Set(sets.map(s => s.workout_id));
  return workouts.filter(w => /strength/.test(w.activity_type || '') && !have.has(w.id) && dayGap(dayOf(w.started_at), today) < days).length;
}

// '#rrggbb' at t (0…1) along a list of '#rrggbb' steps
export function ramp(steps, t) {
  const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const at = Math.min(1, Math.max(0, t)) * (steps.length - 1), i = Math.min(steps.length - 2, Math.floor(at));
  const a = rgb(steps[i]), b = rgb(steps[i + 1]);
  return `#${a.map((x, k) => Math.round(x + (b[k] - x) * (at - i)).toString(16).padStart(2, '0')).join('')}`;
}
