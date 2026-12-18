// ═══════════════════════════════════════════
// NavoPath i18n — centralized translation dictionary
// ═══════════════════════════════════════════

export type Language = "en" | "zh";

/** Detect user's system language. Returns "zh" only for zh-CN/zh-SG/zh-* etc.; everything else → "en". */
export function detectSystemLanguage(): Language {
  const nav = (typeof navigator !== "undefined" && navigator.language) || "";
  return /^zh\b/i.test(nav) ? "zh" : "en";
}

// ── Date Helpers ─────────────────────────────

const EN_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ZH_WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function weekdayName(lang: Language, index: number): string {
  return lang === "zh" ? ZH_WEEKDAYS[index] : EN_WEEKDAYS[index];
}

export function formatDateTitle(lang: Language, year: number, month: number, day: number): string {
  const wd = weekdayName(lang, new Date(year, month - 1, day).getDay());
  if (lang === "zh") {
    return `${month}月${day}日 ${wd}`;
  }
  const enMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${enMonths[month - 1]} ${day} ${wd}`;
}

export function monthTitle(lang: Language, year: number, month: number): string {
  if (lang === "zh") return `${year}年${month}月`;
  const enMonths = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return `${enMonths[month - 1]} ${year}`;
}

export function shortDateStr(lang: Language, dateStr: string): string {
  if (!dateStr) return lang === "zh" ? "未定" : "N/A";
  const d = new Date(dateStr + "T00:00:00");
  if (isNaN(d.getTime())) return dateStr;
  if (lang === "zh") return `${d.getMonth() + 1}/${d.getDate()}`;
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function nowLabel(lang: Language): string {
  return lang === "zh" ? "现在" : "Now";
}

// ── Translation Dictionary ──────────────────

export const TR = {

  // ── Categories ──────────────────────────
  categories: {
    zh: ["考试", "英国申请", "美国申请", "文书", "材料", "项目", "个人"],
    en: ["Exams", "UK App", "US App", "Essays", "Materials", "Projects", "Personal"],
  },

  // ── Priority labels ─────────────────────
  priorities: {
    zh: ["必须做", "应该做", "有空做"],
    en: ["Must Do", "Should Do", "Could Do"],
  },

  // ── View mode labels ────────────────────
  views: {
    zh: { daily: "天", "3day": "3天", weekly: "周", month: "月" },
    en: { daily: "Day", "3day": "3-Day", weekly: "Week", month: "Month" },
  },

  // ── Header / Modes ─────────────────────
  header: {
    zh: { execute: "执行", planning: "规划", settings: "设置" },
    en: { execute: "Execute", planning: "Planning", settings: "Settings" },
  },

  // ── AuthGate ────────────────────────────
  auth: {
    zh: {
      login: "登录",
      register: "注册",
      username: "用户名",
      email: "电子邮箱",
      password: "密码",
      confirmPassword: "确认密码",
      showPassword: "显示密码",
      passwordMismatch: "两次输入的密码不一致。",
      checkInbox: "请先验证邮箱",
      emailSent: "确认邮件已发送至",
      resend: "重新发送确认邮件",
      confirmedGoLogin: "我已验证，前往登录",
      processing: "正在处理…",
      enterApp: "进入 NavoPath",
      createAccount: "创建账号",
      afterConfirm: "邮箱确认完成后，请直接登录。",
      forgotPassword: "忘记密码？",
      resetPassword: "重置密码",
      resetEmailPrompt: "输入注册时使用的邮箱地址。",
      registrationEmail: "注册邮箱",
      sendResetEmail: "发送重置链接",
      resendResetEmail: "重新发送重置链接",
      resetEmailDesc: "如果该邮箱已注册，你会收到重置链接。请查看收件箱和垃圾邮件。",
      resetEmailError: "暂时无法发送重置邮件，请稍后重试。",
      newPassword: "新密码",
      setNewPassword: "设置新密码",
      passwordStrength: "密码需至少 8 位，包含字母和数字",
      resetSuccess: "密码已更新，请使用新密码登录。",
      resetPasswordError: "暂时无法更新密码，请稍后重试。",
      checkingResetLink: "正在验证重置链接…",
      resetLinkExpired: "重置链接已过期或无效",
      resetLinkExpiredDesc: "请重新发起密码重置请求。",
      backToLogin: "返回登录",

      confirmNewPassword: "确认新密码",
      confirmationSuffix: "。完成验证后再登录。",
    },
    en: {
      login: "Sign in",
      register: "Sign up",
      username: "Username",
      email: "Email",
      password: "Password",
      confirmPassword: "Confirm password",
      showPassword: "Show password",
      passwordMismatch: "Passwords do not match.",
      checkInbox: "Please confirm your email",
      emailSent: "A confirmation email has been sent to",
      resend: "Resend confirmation email",
      confirmedGoLogin: "I've confirmed, continue to sign in",
      processing: "Processing...",
      enterApp: "Enter NavoPath",
      createAccount: "Create Account",
      afterConfirm: "After confirming your email, sign in with your password.",
      forgotPassword: "Forgot password?",
      resetPassword: "Reset Password",
      resetEmailPrompt: "Enter the email address you used to sign up.",
      registrationEmail: "Sign-up email",
      sendResetEmail: "Send reset link",
      resendResetEmail: "Resend reset link",
      resetEmailDesc: "If an account exists for this address, you'll receive a reset link. Check your inbox and spam folder.",
      resetEmailError: "We couldn't send the reset email. Try again in a moment.",
      newPassword: "New Password",
      setNewPassword: "Set New Password",
      passwordStrength: "Password must be at least 8 characters with letters and numbers",
      resetSuccess: "Your password has been updated. Sign in with your new password.",
      resetPasswordError: "We couldn't update your password. Try again in a moment.",
      checkingResetLink: "Checking your reset link…",
      resetLinkExpired: "Reset link expired or invalid",
      resetLinkExpiredDesc: "Please request a new password reset.",
      backToLogin: "Back to login",

      confirmNewPassword: "Confirm Password",
      confirmationSuffix: ". Please confirm your email before signing in.",
    },
  },

  // ── Candidate Panel ─────────────────────
  candidate: {
    zh: {
      title: "任务",
      hideCompleted: "隐藏已完成",
      showCompleted: "显示已完成",
      ungroup: "取消分组",
      groupByProject: "按项目分组",
      pickFromPlanning: "从规划选择",
      emptyTitle: "没有待安排的任务",
      demoEmptyTitle: "今天还没有任务",
      unassigned: "未归属",
      deletedTask: "已删除任务",
      addPlaceholder: "添加任务 #项目",
      add: "添加",
      collapse: "收起面板",
      expand: "展开面板",
      simpleView: "简洁显示",
      fullscreen: "全屏",
    },
    en: {
      title: "Tasks",
      hideCompleted: "Hide Done",
      showCompleted: "Show Done",
      ungroup: "Ungroup",
      groupByProject: "Group by Project",
      pickFromPlanning: "Pick from Planning",
      emptyTitle: "No tasks to schedule",
      demoEmptyTitle: "No tasks yet today",
      unassigned: "Unassigned",
      deletedTask: "Deleted task",
      addPlaceholder: "Add task #project",
      add: "Add",
      collapse: "Collapse Panel",
      expand: "Expand Panel",
      simpleView: "Simple View",
      fullscreen: "Fullscreen",
    },
  },

  // ── Timeline ────────────────────────────
  timeline: {
    zh: {
      prevSegment: "前一段",
      nextSegment: "后一段",
      aiPlanToday: "AI 安排今天",
      aiPlanningSettings: "AI 安排设置",
      analyzing: "分析中...",
      adopting: "应用中...",
      regenerate: "重新生成",
      planningSuggestion: "安排建议",
      adoptAll: "应用全部安排",
      cancelPreview: "取消全部预览",
      source: "任务来源",
      fromCandidates: "任务",
      allUnfinished: "全部未完成",
      scope: "安排范围",
      strategy: "规划策略",
      alternateByProject: "按项目交替",
      scheduleByProject: "按项目安排",
      alternateLongShort: "长短任务交替",
      random: "随机安排",
      previewPlan: "预览 X 个安排",
      backToToday: "回到今天",
      allDay: "全天",
      timeAdjusted: "已调整时间",
      addedToTimeline: "已添加到时间轴",
      taskAdded: "已添加任务",
      dragHere: "拖任务到这里安排时间",
      switchView: "切换时间视图",
    },
    en: {
      prevSegment: "Previous",
      nextSegment: "Next",
      aiPlanToday: "Schedule Today with AI",
      aiPlanningSettings: "AI Schedule Settings",
      analyzing: "Analyzing...",
      adopting: "Applying...",
      regenerate: "Regenerate",
      planningSuggestion: "Schedule Suggestions",
      adoptAll: "Apply all",
      cancelPreview: "Cancel All Previews",
      source: "Task Source",
      fromCandidates: "Tasks",
      allUnfinished: "All Incomplete",
      scope: "Scheduling Range",
      strategy: "Strategy",
      alternateByProject: "Alternate by Project",
      scheduleByProject: "Schedule by Project",
      alternateLongShort: "Alternate Long/Short",
      random: "Random",
      previewPlan: "Preview X plans",
      backToToday: "Back to Today",
      allDay: "All Day",
      timeAdjusted: "Time Adjusted",
      addedToTimeline: "Added to Timeline",
      taskAdded: "Task Added",
      dragHere: "Drag tasks here to schedule",
      switchView: "Switch Time View",
    },
  },

  // ── TaskCard ────────────────────────────
  taskCard: {
    zh: {
      dragHint: "拖到时间轴进行安排",
      recurringHint: "重复任务请点开详情调整安排",
      markIncomplete: "标记未完成",
      markComplete: "标记完成",
      recurring: "重复",
      adjustDuration: "修改时长",
      openScheduling: "打开时间安排",
      expandMore: "更多",
      collapseMore: "收起更多",
      expectedAt: "预计放到 ...",
      autoFocused: "已自动对焦到时间轴",
      addToQueue: "安排",
      cancel: "取消",
      unassigned: "# 未归属",
      notes: "备注",
      editNotes: "编辑备注",
      cancelEdit: "取消编辑",
      noNotes: "暂无备注",
      addNotePlaceholder: "添加备注...",
      saveNote: "保存备注",
      project: "归属",
      delete: "删除",
      duplicate: "重复",
    },
    en: {
      dragHint: "Drag to timeline to schedule",
      recurringHint: "Recurring task — open details to adjust",
      markIncomplete: "Mark Incomplete",
      markComplete: "Mark Complete",
      recurring: "Recurring",
      adjustDuration: "Adjust Duration",
      openScheduling: "Open Scheduling",
      expandMore: "More",
      collapseMore: "Less",
      expectedAt: "Expected at ...",
      autoFocused: "Auto-focused on timeline",
      addToQueue: "Schedule",
      cancel: "Cancel",
      unassigned: "# Unassigned",
      notes: "Notes",
      editNotes: "Edit Notes",
      cancelEdit: "Cancel",
      noNotes: "No notes yet",
      addNotePlaceholder: "Add a note...",
      saveNote: "Save",
      project: "Project",
      delete: "Delete",
      duplicate: "Duplicate",
    },
  },

  // ── TimeBlock ───────────────────────────
  timeBlock: {
    zh: {
      returnedHint: "已回到规划，可重新安排",
      recurringHint: "重复任务请通过编辑调整时间",
      pending: "待确认",
      adjustStart: "调整开始时间",
      adjustEnd: "调整结束时间",
      markIncomplete: "标记未完成",
      markComplete: "标记完成",
      adopt: "应用",
      cancel: "取消",
      nextStep: "下一步",
      unassigned: "# 未归属",
      newProjectPlaceholder: "新项目名",
      newProjectColor: "新项目颜色",
    },
    en: {
      returnedHint: "Returned to planning — reschedule",
      recurringHint: "Recurring task — adjust via edit",
      pending: "Needs Review",
      adjustStart: "Adjust Start Time",
      adjustEnd: "Adjust End Time",
      markIncomplete: "Mark Incomplete",
      markComplete: "Mark Complete",
      adopt: "Apply",
      cancel: "Cancel",
      nextStep: "Next",
      unassigned: "# Unassigned",
      newProjectPlaceholder: "New Project Name",
      newProjectColor: "New Project Color",
    },
  },

  // ── EditDrawer — Detail View (TrevorAI-style) ──
  drawer: {
    zh: {
      todayUnscheduled: "今天 · 未安排具体时间",
      unscheduled: "未安排",
      completed: "已完成",
      unfinishedReturned: "未完成 · 已回到候选",
      scheduledOnTimeline: "已安排到时间轴",
      candidateStatus: "任务",
      titlePlaceholder: "未命名任务",
      complete: "完成",
      unfinished: "未完成",
      remove: "移除",
      quickReschedule: "快速改期",
      cancelSchedule: "取消安排",
      setRepeat: "设置重复",
      duplicate: "复制",
      assignProject: "归属项目",
      unassigned: "# 未归属",
      newProjectPlaceholder: "新项目名",
      duration: "任务时长",
      startDate: "开始日期",
      startTime: "开始时间",
      frequency: "频率",
      subtasks: "子任务",
      addSubtask: "添加",
      notes: "备注",
      cancel: "取消",
      edit: "编辑",
      addNotePlaceholder: "添加备注...",
      save: "保存",
      endDate: "结束日期",
      endTime: "结束时间",
    },
    en: {
      todayUnscheduled: "Today · No specific time",
      unscheduled: "Unscheduled",
      completed: "Done",
      unfinishedReturned: "Incomplete · Returned to Candidates",
      scheduledOnTimeline: "Scheduled on Timeline",
      candidateStatus: "Tasks",
      titlePlaceholder: "Untitled Task",
      complete: "Complete",
      unfinished: "Incomplete",
      remove: "Remove",
      quickReschedule: "Quick Reschedule",
      cancelSchedule: "Unschedule",
      setRepeat: "Set Repeat",
      duplicate: "Duplicate",
      assignProject: "Assign Project",
      unassigned: "# Unassigned",
      newProjectPlaceholder: "New Project Name",
      duration: "Duration",
      startDate: "Start Date",
      startTime: "Start Time",
      frequency: "Frequency",
      subtasks: "Subtasks",
      addSubtask: "Add",
      notes: "Notes",
      cancel: "Cancel",
      edit: "Edit",
      addNotePlaceholder: "Add a note...",
      save: "Save",
      endDate: "End Date",
      endTime: "End Time",
    },
  },

  // ── EditDrawer — New/Edit Form (Compact) ──
  form: {
    zh: {
      edit: "编辑",
      add: "添加",
      close: "关闭",
      task: "任务",
      project: "项目",
      completed: "已完成",
      name: "名称",
      projectLabel: "项目",
      date: "日期",
      unassigned: "# 未归属",
      newProjectPlaceholder: "新项目名",
      projectNotes: "项目说明",
      color: "颜色",
      startDate: "开始日期",
      startTime: "开始时间",
      endDate: "结束日期",
      endTime: "结束时间",
      collapseAdvanced: "收起高级",
      expandAdvanced: "展开高级",
      estimatedTime: "预计用时",
      notes: "备注",
      delete: "删除",
      clarifyNext: "明确下一步",
      saveChanges: "保存修改",
    },
    en: {
      edit: "Edit",
      add: "Add",
      close: "Close",
      task: "Task",
      project: "Project",
      completed: "Done",
      name: "Name",
      projectLabel: "Project",
      date: "Date",
      unassigned: "# Unassigned",
      newProjectPlaceholder: "New Project Name",
      projectNotes: "Project Notes",
      color: "Color",
      startDate: "Start Date",
      startTime: "Start Time",
      endDate: "End Date",
      endTime: "End Time",
      collapseAdvanced: "Hide Advanced",
      expandAdvanced: "Show Advanced",
      estimatedTime: "Est. Time",
      notes: "Notes",
      delete: "Delete",
      clarifyNext: "Clarify Next Step",
      saveChanges: "Save Changes",
    },
  },

  // ── Settings / Utility Panel ────────────
  settings: {
    zh: {
      settings: "设置",
      aboutNavo: "关于 NavoPath",
      close: "关闭",
      usernamePlaceholder: "用户名",
      freePlan: "免费版",
      uiMode: "界面模式",
      dark: "深色",
      light: "浅色",
      executeAccent: "执行页主色",
      planningAccent: "规划页主色",
      defaultView: "默认视图",
      hideCompleted: "隐藏已完成任务",
      allowAiContext: "允许 AI 使用任务上下文",
      hideAllAi: "隐藏所有 AI 功能",
      language: "语言",
      account: "当前账号",
      about: "关于NavoPath",
      logout: "退出登录",
      lastUpdated: "最新版本时间：2026-11-05",
    },
    en: {
      settings: "Settings",
      aboutNavo: "About NavoPath",
      close: "Close",
      usernamePlaceholder: "Display Name",
      freePlan: "Free Plan",
      uiMode: "Interface Mode",
      dark: "Dark",
      light: "Light",
      executeAccent: "Execute Accent",
      planningAccent: "Planning Accent",
      defaultView: "Default View",
      hideCompleted: "Hide Done Tasks",
      allowAiContext: "Allow AI to Use Task Context",
      hideAllAi: "Hide All AI Features",
      language: "Language",
      account: "Account",
      about: "About NavoPath",
      logout: "Log Out",
      lastUpdated: "Last updated: 2026-11-05",
    },
  },

  // ── Cloud Sync ───────────────────────────
  sync: {
    zh: {
      heading: "云端同步",
      frequency: "自动同步频率",
      manual: "仅手动",
      every15m: "每 15 分钟",
      every1h: "每 1 小时",
      every6h: "每 6 小时",
      every24h: "每 24 小时",
      lastSynced: "上次同步",
      never: "尚未同步",
      syncNow: "立即同步",
      syncing: "正在同步…",
      success: "同步完成",
      failure: "同步失败，请稍后重试",
      requiresAccount: "登录云端账户后可使用自动同步。",
      push: "推送到云端",
      pull: "从云端拉取",
      pushHint: "将本机数据推送到云端（其他端可随后拉取）",
      pullHint: "用云端数据覆盖本机（适用于从其他端同步过来）",
    },
    en: {
      heading: "Cloud sync",
      frequency: "Auto-sync frequency",
      manual: "Manual only",
      every15m: "Every 15 minutes",
      every1h: "Every hour",
      every6h: "Every 6 hours",
      every24h: "Every 24 hours",
      lastSynced: "Last synced",
      never: "Not synced yet",
      syncNow: "Sync now",
      syncing: "Syncing…",
      success: "Sync complete",
      failure: "Sync failed, please try again",
      requiresAccount: "Sign in to a cloud account to use auto-sync.",
      push: "Push to cloud",
      pull: "Pull from cloud",
      pushHint: "Upload this device's data to the cloud (other devices can pull it later)",
      pullHint: "Overwrite this device with cloud data (use after syncing from another device)",
    },
  },

  // ── AI Panel ────────────────────────────
  aiPanel: {
    zh: {
      close: "关闭",
      message: "消息",
      thinking: "思考中",
      send: "发送",
      createScheduled: "创建已安排任务",
      adopt: "应用",
      cancel: "取消",
      adopted: "已应用",
    },
    en: {
      close: "Close",
      message: "Message",
      thinking: "Thinking...",
      send: "Send",
      createScheduled: "Create scheduled tasks",
      adopt: "Apply",
      cancel: "Cancel",
      adopted: "Applied",
    },
  },

  // ── FAB ─────────────────────────────────
  fab: {
    zh: { add: "添加", askNavo: "问Navo" },
    en: { add: "Add", askNavo: "Ask Navo" },
  },

  // ── Toast Notifications ─────────────────
  toast: {
    zh: {
      addedToToday: "已加入今日执行",
      addedToWeek: "已加入本周计划",
      addedToCandidates: "已加入任务列表",
      projectCreated: "已创建项目",
      projectSelected: "已选择已有项目",
      createdAndAssigned: "已创建并归属项目",
      assignedToProject: "已归属到已有项目",
      newTaskName: "新任务名称",
      addedToProject: "已添加到项目",
      addedToAllDay: "已添加到全天任务",
      addedToTimeline: "已添加到时间轴",
      allDayTaskAdded: "已添加全天任务",
      setToAllDay: "已设为全天任务",
      draggedBackToCandidates: "松开放回任务列表",
      noSlotFound: "没有找到可放置的空档",
      noSlotToday: "今天没有足够的空档。",
      noSlotOnDate: "所选日期没有足够的空档。",
      cancelledPlan: "已取消本次安排",
      oneTimeCandidateCreated: "已生成一次性候选任务",
      futureRecurringCleared: "已清空未来重复安排",
      clearedSchedule: "已清除安排",
      putBackToPlanning: "已放回规划",
      movedBackToCandidates: "已移回任务列表",
      durationAdjusted: "已调整时长",
      taskDuplicated: "已复制任务",
      clarifyTask: "请帮我明确「%TITLE%」的下一步行动。",
      analyzingRequest: "正在分析你的请求...",
      planGenerated: "已生成安排",
      networkError: "网络异常，请稍后重试。",
      requestFailed: "请求失败",
      created: "已创建「%TITLE%」",
      undo: "撤回",
      adopted: "已应用",
      scheduledToDate: "已安排任务到 %DATE%",
      noTaskToSchedule: "没有可安排的任务。",
      noCandidateYet: "今天还没有候选任务。请先从规划中选择任务，或快速添加一个任务。",
      noContinuousSlot: "没有连续空档可安排 %COUNT% 个任务",
      adoptedOne: "已应用 1 个安排",
      adoptedMany: "已应用 %COUNT% 个安排",
      undone: "已撤回",
      clarifyPrompt: "帮我明确这个任务的下一步具体行动",
      clarifyHint: "先打开相关材料，完成 %TITLE% 的最小可检查版本。",
      clarifyHintGeneric: "先打开相关材料，完成的最小可检查版本。",
      loading: "NavoPath 加载中...",
    },
    en: {
      addedToToday: "Added to Today's Execution",
      addedToWeek: "Added to This Week's Plan",
      addedToCandidates: "Added to Tasks",
      projectCreated: "Project Created",
      projectSelected: "Existing Project Selected",
      createdAndAssigned: "Created and Assigned to Project",
      assignedToProject: "Assigned to Existing Project",
      newTaskName: "New Task Name",
      addedToProject: "Added to Project",
      addedToAllDay: "Added to All-Day Tasks",
      addedToTimeline: "Added to Timeline",
      allDayTaskAdded: "All-Day Task Added",
      setToAllDay: "Set to All-Day",
      draggedBackToCandidates: "Returned to Tasks",
      noSlotFound: "No available time slot found",
      noSlotToday: "Today has no free slot long enough.",
      noSlotOnDate: "The selected date has no free slot long enough.",
      cancelledPlan: "Schedule Cancelled",
      oneTimeCandidateCreated: "One-Time Candidate Created",
      futureRecurringCleared: "Future Recurring Tasks Cleared",
      clearedSchedule: "Schedule Cleared",
      putBackToPlanning: "Returned to Planning",
      movedBackToCandidates: "Moved back to Tasks",
      durationAdjusted: "Duration Adjusted",
      taskDuplicated: "Task Duplicated",
      clarifyTask: "Help me clarify the next action for \"%TITLE%\".",
      analyzingRequest: "Analyzing your request...",
      planGenerated: "Plan Generated",
      networkError: "Network error, please try again later.",
      requestFailed: "Request Failed",
      created: "Created \"%TITLE%\"",
      undo: "Undo",
      adopted: "Applied",
      scheduledToDate: "Scheduled task to %DATE%",
      noTaskToSchedule: "No tasks to schedule.",
      noCandidateYet: "No candidate tasks for today. Pick tasks from Planning first, or quickly add a task.",
      noContinuousSlot: "No continuous slot available for %COUNT% tasks",
      adoptedOne: "Applied 1 schedule",
      adoptedMany: "Applied %COUNT% schedules",
      undone: "Undone",
      clarifyPrompt: "Help me clarify the next concrete action for this task",
      clarifyHint: "Open the relevant materials and complete the minimum checkable version of %TITLE%.",
      clarifyHintGeneric: "Open the relevant materials and complete the minimum checkable version.",
      loading: "Loading NavoPath...",
    },
  },

  // ── Planning View ───────────────────────
  planning: {
    zh: {
      markIncomplete: "标记未完成",
      markComplete: "标记完成",
      moveToPlanning: "移到规划",
      more: "更多",
      editName: "编辑名称",
      setDate: "设置日期",
      moveToProject: "移动到项目",
      delete: "删除",
      expandSubtasks: "展开子任务",
      collapseSubtasks: "折叠子任务",
      addToCandidate: "加入任务列表",
      planned: "已加入任务列表",
      addTask: "添加任务",
      addSubtask: "添加子任务",
      expandProject: "展开项目",
      collapseProject: "折叠项目",
      unassigned: "未归属",
      selectingTasks: "正在从规划中选择任务",
      selectInstruction: "点击任务旁的 → 加入候选框，确认后加入执行列表。",
      exit: "退出",
      unassignedTasks: "未归属任务",
      candidateTasks: "候选任务",
      countItems: " X 项",
      selectPrompt: "从左侧选择几个今天想做的任务",
      none: "暂无",
      remove: "移除",
      addToToday: "加入今日执行",
      addToWeek: "加入本周计划",
      clearCandidates: "清空候选",
      showAdded: "显示已添加",
    },
    en: {
      markIncomplete: "Mark Incomplete",
      markComplete: "Mark Complete",
      moveToPlanning: "Move to Planning",
      more: "More",
      editName: "Edit Name",
      setDate: "Set Date",
      moveToProject: "Move to Project",
      delete: "Delete",
      expandSubtasks: "Expand Subtasks",
      collapseSubtasks: "Collapse Subtasks",
      addToCandidate: "Add to Tasks",
      planned: "In Tasks",
      addTask: "Add Task",
      addSubtask: "Add Subtask",
      expandProject: "Expand Project",
      collapseProject: "Collapse Project",
      unassigned: "Unassigned",
      selectingTasks: "Selecting Tasks from Planning",
      selectInstruction: "Click → next to a task to add it to the candidate box, then confirm to add to execution list.",
      exit: "Exit",
      unassignedTasks: "Unassigned Tasks",
      candidateTasks: "Candidate Tasks",
      countItems: " item(s)",
      selectPrompt: "Pick a few tasks you want to work on today from the left",
      none: "None",
      remove: "Remove",
      addToToday: "Add to Today's Execution",
      addToWeek: "Add to Weekly Plan",
      clearCandidates: "Clear Candidates",
      showAdded: "Show Added",
    },
  },

} as const;

// ── Convenience Accessor ──────────────────

/**
 * Main translation function.
 * Usage: t(lang, "header.execute") or t(lang, "toast.addedToToday")
 *
 * Path uses dot notation: "section.key" or "section.sub.key"
 * For nested objects like priorities/categories, returns the array directly.
 */
export function t(lang: Language, path: string): string {
  const keys = path.split(".");
  let node: any = TR;

  for (let i = 0; i < keys.length; i++) {
    if (node === undefined || node === null) return path;

    // If the current node has language keys (zh / en), step into the lang layer first
    if (_isLangLayer(node)) {
      node = node[lang];
      if (node === undefined || node === null) return path;
    }

    node = node[keys[i]];
  }

  // After consuming all path keys, if the final node is a lang layer, unwrap it
  if (_isLangLayer(node)) {
    const leaf = node[lang];
    if (typeof leaf === "string") return leaf;
    return path; // not a translatable string leaf
  }

  if (typeof node === "string") return node;
  return path;
}

function _isLangLayer(obj: any): boolean {
  return typeof obj === "object" && obj !== null && "zh" in obj && "en" in obj;
}

/** Get category label array for the given language. */
export function catLabels(lang: Language): string[] {
  return [...TR.categories[lang]];
}

/** Get priority label array for the given language. */
export function priLabels(lang: Language): string[] {
  return [...TR.priorities[lang]];
}

/** Get view mode label for the given language. */
export function viewLabel(lang: Language, key: "daily" | "3day" | "weekly" | "month"): string {
  return TR.views[lang][key];
}
