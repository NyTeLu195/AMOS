import type { ObsMessages } from './en';

export const zhHant: ObsMessages = {
  obs: {
    title: 'OBS 工作區',
    subtitle: '供製作與轉播螢幕使用的唯讀即時畫面。',
    followingCurrent: '正在自動追蹤目前的比賽。',
    pinned: '正在顯示所選的比賽。',
    followCurrent: '追蹤目前比賽',
    otherActive: '目前有另一場比賽進行中。選擇「追蹤目前比賽」即可切換。',
    tabs: {
      live: '即時',
      history: '比賽紀錄',
      schedule: '即將進行的賽程',
    },
    noMatch: {
      title: '目前沒有進行中的比賽',
      description: '比賽準備完成後即時畫面會自動開始。您也可以從賽程或比賽紀錄開啟比賽。',
    },
    stale: {
      title: '資料可能已過時。',
      description: '即時連線中斷。在連線恢復前，請勿將此畫面用於轉播。',
    },
    presentation: {
      enter: '簡報模式',
      exit: '離開簡報模式',
      active: '簡報模式 · 按 Esc 離開',
    },
    notifications: {
      title: '通知',
      pending: '{{n}} 則待確認',
      onlyMatch: '僅限本場比賽',
      empty: '沒有通知。',
    },
    list: {
      code: '比賽',
      teams: '隊伍',
      format: '賽制',
      endedAt: '結束時間',
      scheduledAt: '預定時間',
      view: '檢視',
      emptyHistory: '尚無已結束的比賽。',
      emptySchedule: '尚無已排定的比賽。',
    },
    confirmation: '確認 · 第 {{number}} 局',
    assisted: '由裁判輸入',
    sideChooser: '陣營選擇方',
    pendingOverride: '裁判變更等待對手回應',
    overrideLine: '{{team}} 的變更 · 等待 {{opponent}}',
    lineups: '先發名單',
    substitutedHint: '醒目標示的選手為相較上一局換上場的選手。',
    noSubstitution: '與上一局相比無換人。',
    revealIn: '公開倒數',
    liveDraft: {
      title: '即時禁/選',
      show: '展開',
      hide: '收合',
    },
  },
  errors: {},
};
