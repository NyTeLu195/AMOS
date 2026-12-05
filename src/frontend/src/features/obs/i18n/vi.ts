import type { ObsMessages } from './en';

export const vi: ObsMessages = {
  obs: {
    title: 'Khu vực OBS',
    subtitle: 'Màn hình theo dõi trực tiếp chỉ đọc dành cho đội ngũ sản xuất và phát sóng.',
    followingCurrent: 'Đang tự động theo dõi trận hiện tại.',
    pinned: 'Đang hiển thị trận đã chọn.',
    followCurrent: 'Theo dõi trận hiện tại',
    otherActive: 'Đang có một trận khác diễn ra. Chọn “Theo dõi trận hiện tại” để chuyển sang trận đó.',
    tabs: {
      live: 'Trực tiếp',
      history: 'Lịch sử trận đấu',
      schedule: 'Lịch thi đấu sắp tới',
    },
    noMatch: {
      title: 'Chưa có trận đấu',
      description: 'Màn hình trực tiếp sẽ tự động hiển thị khi một trận được chuẩn bị. Bạn cũng có thể mở trận từ lịch thi đấu hoặc lịch sử.',
    },
    stale: {
      title: 'DỮ LIỆU CÓ THỂ ĐÃ CŨ.',
      description: 'Mất kết nối thời gian thực. Không dùng màn hình này để phát sóng cho đến khi kết nối được khôi phục.',
    },
    presentation: {
      enter: 'Chế độ trình chiếu',
      exit: 'Thoát trình chiếu',
      active: 'Chế độ trình chiếu · nhấn Esc để thoát',
    },
    notifications: {
      title: 'Thông báo',
      pending: '{{n}} cần xác nhận đã xem',
      onlyMatch: 'Chỉ trận này',
      empty: 'Không có thông báo.',
    },
    list: {
      code: 'Trận',
      teams: 'Đội',
      format: 'Thể thức',
      endedAt: 'Kết thúc',
      scheduledAt: 'Thời gian dự kiến',
      view: 'Xem',
      emptyHistory: 'Chưa có trận nào kết thúc.',
      emptySchedule: 'Chưa có trận nào được lên lịch.',
    },
    confirmation: 'Xác nhận · Ván {{number}}',
    assisted: 'Do trọng tài nhập',
    sideChooser: 'Được chọn phe',
    pendingOverride: 'Thay đổi của trọng tài đang chờ đội liên quan phản hồi',
    overrideLine: 'Thay đổi cho {{team}} · đang chờ đội này phản hồi',
    lineups: 'Đội hình xuất phát',
    substitutedHint: 'Tuyển thủ được tô sáng là người vào sân thay so với ván trước.',
    noSubstitution: 'Không thay người so với ván trước.',
    revealIn: 'Công bố sau',
    liveDraft: {
      title: 'Cấm/Chọn trực tiếp',
      show: 'Mở rộng',
      hide: 'Thu gọn',
    },
  },
  errors: {},
};
