import type { ObsMessages } from './en';

export const zhHans: ObsMessages = {
  obs: {
    title: 'OBS 工作区',
    subtitle: '供制作和导播屏幕使用的只读实时画面。',
    followingCurrent: '正在自动跟踪当前比赛。',
    pinned: '正在显示所选比赛。',
    followCurrent: '跟踪当前比赛',
    otherActive: '当前有另一场比赛正在进行。选择“跟踪当前比赛”即可切换。',
    tabs: {
      live: '实时',
      history: '比赛记录',
      schedule: '即将进行的赛程',
    },
    noMatch: {
      title: '暂无进行中的比赛',
      description: '比赛准备完成后实时画面会自动开始。也可以从赛程或比赛记录中打开比赛。',
    },
    stale: {
      title: '数据可能已过期。',
      description: '实时连接已断开。连接恢复前请勿将此画面用于直播。',
    },
    presentation: {
      enter: '演示模式',
      exit: '退出演示模式',
      active: '演示模式 · 按 Esc 退出',
    },
    notifications: {
      title: '通知',
      pending: '{{n}} 条待确认',
      onlyMatch: '仅本场比赛',
      empty: '暂无通知。',
    },
    list: {
      code: '比赛',
      teams: '战队',
      format: '赛制',
      endedAt: '结束时间',
      scheduledAt: '计划时间',
      view: '查看',
      emptyHistory: '暂无已结束的比赛。',
      emptySchedule: '暂无已安排的比赛。',
    },
    confirmation: '确认 · 第 {{number}} 局',
    assisted: '由裁判录入',
    sideChooser: '阵营选择方',
    pendingOverride: '裁判修改等待对手回应',
    overrideLine: '{{team}} 的修改 · 等待 {{opponent}}',
    lineups: '首发阵容',
    substitutedHint: '高亮的选手为相比上一局换上场的选手。',
    noSubstitution: '与上一局相比无换人。',
    revealIn: '公开倒计时',
    liveDraft: {
      title: '实时禁/选',
      show: '展开',
      hide: '收起',
    },
  },
  errors: {},
};
