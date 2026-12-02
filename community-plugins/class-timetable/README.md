# Class Timetable / 课表

Imports a JSON array of {title,date,startTime,endTime,location?}. Dates use YYYY-MM-DD, times HH:mm. Courses and self-study are stored as fixed CalendarEvent records and rendered as independent, non-interactive timeline backgrounds. Tasks retain the host's native creation, move, resize, edit, and completion interactions and may overlap classes. Repeated imports skip matching date/time/title entries. Repeat weekly is on by default, without an end date or holiday exceptions. Turn it off for one-week imports.

课程与自习保存在固定 CalendarEvent 记录中，并作为独立、可穿透的时间轴背景显示。所有课程使用统一低饱和暖纸色实底。任务仍使用 NavoPath 原生交互，可在课程上方安排、拖动、编辑和调整时间；课程不参与任务冲突分栏。

插件设置中的“重叠任务透明度”只影响与课程时间实际重叠的任务，默认 100% 不透明，可在 80%–100% 之间调整。未发生时间重叠的任务始终保持原生实底。透明度只改变显示，不修改课程事件、任务排程或执行记录。

默认每周重复，不设结束日期，节假日不自动跳过。停用插件只隐藏课程背景，不删除已导入数据；重新启用即可恢复。导入不发送到外部服务，沿用宿主账户同步。

The opacity setting changes presentation only; it does not modify course events, task schedules, or execution records.

Requires NavoPath >= 1.7.0-beta.13 for the calendar background capability and extension settings API. This source and its package contain no personal timetable or credentials. JSON/PDF recognition and automatic elective inference are outside this package; prepare a personal JSON timetable before import.
