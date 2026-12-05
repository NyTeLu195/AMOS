import type { ObsMessages } from './en';

export const id: ObsMessages = {
  obs: {
    title: 'Ruang OBS',
    subtitle: 'Tampilan langsung hanya-baca untuk monitor produksi dan siaran.',
    followingCurrent: 'Mengikuti pertandingan saat ini secara otomatis.',
    pinned: 'Menampilkan pertandingan yang dipilih.',
    followCurrent: 'Ikuti pertandingan saat ini',
    otherActive: 'Ada pertandingan lain yang sedang aktif. Pilih “Ikuti pertandingan saat ini” untuk beralih.',
    tabs: {
      live: 'Langsung',
      history: 'Riwayat pertandingan',
      schedule: 'Jadwal mendatang',
    },
    noMatch: {
      title: 'Tidak ada pertandingan aktif',
      description: 'Tampilan langsung dimulai otomatis saat pertandingan disiapkan. Anda juga dapat membuka pertandingan dari jadwal atau riwayat.',
    },
    stale: {
      title: 'DATA MUNGKIN SUDAH USANG.',
      description: 'Koneksi realtime terputus. Jangan gunakan layar ini untuk siaran sampai koneksi pulih.',
    },
    presentation: {
      enter: 'Mode presentasi',
      exit: 'Keluar dari presentasi',
      active: 'Mode presentasi · tekan Esc untuk keluar',
    },
    notifications: {
      title: 'Notifikasi',
      pending: '{{n}} perlu dikonfirmasi',
      onlyMatch: 'Hanya pertandingan ini',
      empty: 'Tidak ada notifikasi.',
    },
    list: {
      code: 'Pertandingan',
      teams: 'Tim',
      format: 'Format',
      endedAt: 'Selesai',
      scheduledAt: 'Jadwal',
      view: 'Lihat',
      emptyHistory: 'Belum ada pertandingan yang selesai.',
      emptySchedule: 'Belum ada pertandingan terjadwal.',
    },
    confirmation: 'Konfirmasi · Game {{number}}',
    assisted: 'Dimasukkan oleh wasit',
    sideChooser: 'Pemilih sisi',
    pendingOverride: 'Perubahan wasit menunggu tim terkait',
    overrideLine: 'Perubahan untuk {{team}} · menunggu jawaban tim tersebut',
    lineups: 'Susunan pemain utama',
    substitutedHint: 'Pemain yang disorot adalah pemain pengganti dibandingkan game sebelumnya.',
    noSubstitution: 'Tidak ada pergantian pemain dari game sebelumnya.',
    revealIn: 'Dibuka dalam',
    liveDraft: {
      title: 'Ban/Pick langsung',
      show: 'Buka',
      hide: 'Ciutkan',
    },
  },
  errors: {},
};
