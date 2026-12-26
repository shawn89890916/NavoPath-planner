type Json = Record<string, any>;

export function listHabits(data: Json, { habitId, includeArchived, from, to }: {
  habitId?: string; includeArchived?: boolean; from?: string; to?: string;
}) {
  const habits = (data.habits || []).filter((habit: Json) => (!habitId || habit.id === habitId) && (includeArchived || !habit.archived)).sort((a: Json, b: Json) => (a.order || 0) - (b.order || 0));
  const ids = new Set(habits.map((habit: Json) => habit.id));
  return { habits, dailyStates: (data.habitDailyStates || []).filter((state: Json) => ids.has(state.habitId) && (!from || state.date >= from) && (!to || state.date <= to)) };
}
