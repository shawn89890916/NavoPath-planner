import type { Category, Habit, Language, NullablePriority, PlannerData, Project, Task } from "../types";
import { updateHabit } from "./habits";
import { uid } from "./ids";

export type EntityConversionForm = {
  title: string;
  projectId: string;
  projectColor: string;
  dueDate: string;
  category: Category;
  priority: NullablePriority;
  importance: NullablePriority;
  urgency: NullablePriority;
  estimatedHours: number;
  details: string;
};

export type EntityConversionResult = {
  next: PlannerData;
  title: string;
  toast?: string;
};

function detachProject(base: PlannerData, projectId: string, now: string): PlannerData {
  return {
    ...base,
    projects: base.projects.filter((project) => project.id !== projectId),
    tasks: base.tasks.map((task) => task.projectId === projectId ? { ...task, projectId: undefined, updatedAt: now } : task),
    habits: base.habits?.map((habit) => habit.projectId === projectId ? { ...habit, projectId: undefined, updatedAt: now } : habit),
  };
}

function detachParentTask(base: PlannerData, taskId: string, now: string): PlannerData {
  return {
    ...base,
    tasks: base.tasks
      .filter((task) => task.id !== taskId)
      .map((task) => task.parentTaskId === taskId ? { ...task, parentTaskId: undefined, updatedAt: now } : task),
  };
}

export function convertEditingEntity(
  current: PlannerData,
  editingId: string,
  addType: "task" | "project" | "habit",
  form: EntityConversionForm,
  now: string,
  lang: Language,
  defaultColor: (category: Category) => string,
  slotMinutes: number,
): EntityConversionResult | null {
  const editingTask = current.tasks.find((task) => task.id === editingId);
  const editingProject = current.projects.find((project) => project.id === editingId);
  const editingHabit = (current.habits || []).find((habit) => habit.id === editingId);
  const buildHabit = (source: { title: string; createdAt: string; order?: number }, excludedProjectId?: string): Habit => ({
    id: uid("habit"),
    title: form.title.trim(),
    projectId: form.projectId && form.projectId !== excludedProjectId ? form.projectId : undefined,
    notes: form.details,
    defaultDurationMinutes: Math.max(Math.round((form.estimatedHours || 0.5) * 60), slotMinutes),
    frequencyRule: "daily",
    activeWeekdays: [1, 2, 3, 4, 5],
    order: source.order ?? Date.now(),
    createdAt: source.createdAt,
    updatedAt: now,
  });

  if (editingProject && addType === "task") {
    const converted: Task = {
      id: uid("task"),
      title: form.title.trim(),
      dueDate: form.dueDate,
      category: form.category,
      priority: form.priority,
      notes: form.details,
      goalId: "",
      completed: editingProject.completed,
      projectId: form.projectId && form.projectId !== editingProject.id ? form.projectId : undefined,
      estimatedHours: Math.max(form.estimatedHours || 0.25, 0.25),
      importance: form.importance,
      urgency: form.urgency,
      order: editingProject.order,
      subtasks: [],
      timelineRecords: [],
      createdAt: editingProject.createdAt,
      updatedAt: now,
    };
    const detached = detachProject(current, editingProject.id, now);
    return {
      next: { ...detached, tasks: [...detached.tasks, converted] },
      title: converted.title,
      toast: lang === "zh" ? "已将项目转换为任务" : "Project converted to task",
    };
  }
  if (editingTask && addType === "project") {
    const converted: Project = {
      id: uid("project"),
      title: form.title.trim(),
      category: form.category,
      color: form.projectColor || defaultColor(form.category),
      notes: form.details,
      completed: editingTask.completed,
      importance: form.importance,
      urgency: form.urgency,
      order: editingTask.order,
      createdAt: editingTask.createdAt,
      updatedAt: now,
    };
    const detached = detachParentTask(current, editingTask.id, now);
    return {
      next: { ...detached, projects: [...detached.projects, converted] },
      title: converted.title,
      toast: lang === "zh" ? "已将任务转换为项目" : "Task converted to project",
    };
  }
  if (editingTask && addType === "habit") {
    const converted = buildHabit(editingTask);
    const detached = detachParentTask(current, editingTask.id, now);
    return {
      next: { ...detached, habits: [...(detached.habits || []), converted] },
      title: converted.title,
      toast: lang === "zh" ? "已将任务转换为习惯" : "Task converted to habit",
    };
  }
  if (editingProject && addType === "habit") {
    const converted = buildHabit(editingProject, editingProject.id);
    const detached = detachProject(current, editingProject.id, now);
    return {
      next: { ...detached, habits: [...(detached.habits || []), converted] },
      title: editingProject.title,
      toast: lang === "zh" ? "已将项目转换为习惯" : "Project converted to habit",
    };
  }
  if (editingHabit && addType === "task") {
    const converted: Task = {
      id: uid("task"),
      title: form.title.trim(),
      dueDate: form.dueDate,
      category: form.category,
      priority: form.priority,
      notes: form.details,
      goalId: "",
      completed: false,
      projectId: form.projectId || undefined,
      estimatedHours: Math.max(form.estimatedHours || 0.25, 0.25),
      importance: form.importance,
      urgency: form.urgency,
      order: editingHabit.order,
      subtasks: [],
      timelineRecords: [],
      createdAt: editingHabit.createdAt,
      updatedAt: now,
    };
    return {
      next: {
        ...current,
        tasks: [...current.tasks, converted],
        habits: (current.habits || []).filter((habit) => habit.id !== editingHabit.id),
        habitDailyStates: (current.habitDailyStates || []).filter((day) => day.habitId !== editingHabit.id),
      },
      title: converted.title,
      toast: lang === "zh" ? "已将习惯转换为任务" : "Habit converted to task",
    };
  }
  if (editingHabit && addType === "project") {
    const converted: Project = {
      id: uid("project"),
      title: form.title.trim(),
      category: form.category,
      color: form.projectColor || defaultColor(form.category),
      notes: form.details,
      completed: false,
      dueDate: form.dueDate || undefined,
      importance: form.importance,
      order: editingHabit.order,
      createdAt: editingHabit.createdAt,
      updatedAt: now,
    };
    return {
      next: {
        ...current,
        projects: [...current.projects, converted],
        habits: (current.habits || []).filter((habit) => habit.id !== editingHabit.id),
        habitDailyStates: (current.habitDailyStates || []).filter((day) => day.habitId !== editingHabit.id),
      },
      title: converted.title,
      toast: lang === "zh" ? "已将习惯转换为项目" : "Habit converted to project",
    };
  }
  if (editingProject && addType === "project") {
    return {
      next: {
        ...current,
        projects: current.projects.map((project) => project.id === editingId
          ? {
            ...project,
            title: form.title.trim(),
            dueDate: form.dueDate || undefined,
            category: form.category,
            color: form.projectColor || defaultColor(form.category),
            notes: form.details,
            importance: form.importance,
            updatedAt: now,
          }
          : project),
      },
      title: form.title.trim(),
    };
  }
  if (editingHabit && addType === "habit") {
    return {
      next: updateHabit(current, editingId, {
        title: form.title.trim(),
        projectId: form.projectId || undefined,
        notes: form.details,
        defaultDurationMinutes: Math.max(Math.round((form.estimatedHours || 0.5) * 60), slotMinutes),
      }, now),
      title: form.title.trim(),
    };
  }
  return null;
}
