export const ROOM_POLICY = [
  {
    id: 'general-piano-room',
    name: '一般琴房',
    price: 100,
  },
  {
    isDisabled: true,
    id: 'multifunctional-meeting-space',
    name: '多功能會議空間',
    price: 650,
    holidayPrice: 1000,
  },
  {
    isDisabled: true,
    id: 'standard-recording-studio',
    name: '標準錄音室',
    price: 350,
  },
];

// 12 月起，網站僅開放週一至週五此時段；其餘時段改由官方 LINE 預約
export const WEBSITE_BOOKING_POLICY = {
  START_DATE: '2026-12-01',
  START_HOUR: 10,
  END_HOUR: 18,
  END_MINUTE: 30,
};

// 時段配置
export const TIME_SLOT_CONFIG = {
  START_HOUR: 9,
  END_HOUR: 22,
  INTERVAL_MINUTES: 30,
  EXCLUDE_LAST_HALF_HOUR: false, // 包含 21:30
};

export const MTS_TIME_SLOT_CONFIG = {
  START_HOUR: 9,
  END_HOUR: 22,
  INTERVAL_MINUTES: 60,
  EXCLUDE_LAST_HOUR: false,
};

// 時段分類
export const TIME_CATEGORIES = {
  MORNING: { name: '上午時段', startHour: 9, endHour: 12 },
  AFTERNOON: { name: '下午時段', startHour: 12, endHour: 18 },
  EVENING: { name: '晚上時段', startHour: 18, endHour: 22 },
};
