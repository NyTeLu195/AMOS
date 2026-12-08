import type { DiscordMessages } from './en';

export const vi: DiscordMessages = {
  discord: {
    subtitle: 'Bot Discord của server giải đấu: kênh của mỗi đội nhận nhắc hạn và kết quả duyệt vật dụng, kèm tag manager của đội.',
    bot: {
      title: 'Bot',
      notConfigured: 'Bot đang tắt trên máy chủ này: đặt DISCORD_BOT_TOKEN (Discord:BotToken) rồi khởi động lại backend.',
      connected: 'Đã kết nối: {{name}}',
      disconnected: 'Chưa kết nối được Discord',
      invite: 'Mời bot vào server',
      inviteHint: 'Quyền cần: Xem kênh, Gửi tin nhắn, Nhúng liên kết.',
      servers: 'Server ({{count}})',
      noServers: 'Bot chưa ở server nào.',
      noPublicUrl: 'Chưa đặt Discord:PublicBaseUrl: tin nhắn không có nút "Mở trên AMOS".',
    },
    tournament: 'Giải đấu',
    pickTournament: 'Chọn giải đấu',
    columns: {
      team: 'Đội',
      channel: 'Server · kênh',
      language: 'Ngôn ngữ',
      mentions: 'Tag',
      status: 'Trạng thái',
      lastDelivered: 'Lần gửi cuối',
    },
    language: { en: 'English', vi: 'Tiếng Việt' },
    status: { Active: 'Hoạt động', Error: 'Lỗi', none: 'Chưa kết nối', codePending: 'Mã còn hạn đến {{time}}' },
    noMentions: 'Không tag ai',
    removeMention: 'Bỏ tag {{name}}',
    actions: {
      code: 'Tạo mã',
      newCode: 'Mã mới',
      test: 'Gửi thử',
      disconnect: 'Ngắt kết nối',
    },
    code: {
      title: 'Mã liên kết – {{team}}',
      intro: 'Trong kênh của đội trên server Discord, thành viên có quyền Manage Channels gõ:',
      copy: 'Sao chép lệnh',
      copied: 'Đã sao chép lệnh.',
      expires: 'Dùng một lần, hết hạn lúc {{time}}. Tạo mã mới thì mã này hết hiệu lực.',
      steps: 'Sau đó: /amos mention add để tag thêm người hoặc role · /amos status · /amos test · /amos language · /amos disconnect.',
    },
    done: {
      test: 'Đã xếp tin nhắn thử: tin sẽ hiện trong kênh sau vài giây.',
      disconnected: 'Đã ngắt kênh của {{team}}.',
      mentionRemoved: 'Đã bỏ tag {{name}}.',
    },
    confirmDisconnect: {
      title: 'Ngắt kết nối {{team}}?',
      message: 'Kênh #{{channel}} sẽ không nhận thông báo AMOS nữa. Đội có thể kết nối lại bằng mã mới.',
    },
    emptyTeams: 'Giải này chưa có đội nào.',
  },
  errors: {
    DISCORD_TEAM_NOT_IN_TOURNAMENT: 'Đội không thi đấu trong giải này.',
    DISCORD_LINK_NOT_FOUND: 'Kênh không còn được kết nối.',
  },
};
