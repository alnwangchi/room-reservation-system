import { ROOM_POLICY } from '../../functions/policy.js';
import m3 from '@/assets/carousel/m3.JPEG';
import m5 from '@/assets/carousel/m5.JPEG';
import m6 from '@/assets/carousel/m6.JPEG';
import m7 from '@/assets/carousel/m7.JPEG';
import p1 from '@/assets/carousel/p1.JPEG';
import p4 from '@/assets/carousel/p4.JPEG';
import r2 from '@/assets/carousel/r2.JPEG';
import r4 from '@/assets/carousel/r4.JPEG';
import { isDev } from '@utils';

// 月份名稱
export const MONTH_NAMES = [
  '一月',
  '二月',
  '三月',
  '四月',
  '五月',
  '六月',
  '七月',
  '八月',
  '九月',
  '十月',
  '十一月',
  '十二月',
];

// 星期名稱
export const WEEK_DAYS = ['日', '一', '二', '三', '四', '五', '六'];

// 房型資料
const roomDetails = {
  'general-piano-room': {
    capacity: 2,
    color: '#3b82f6',
    description: '琴房配備鋼琴和舒適環境，適合個人練習和教學',
    images: [p1, p4],
  },
  'multifunctional-meeting-space': {
    capacity: 30,
    color: '#8b5cf6',
    description:
      '多功能空間租借設備附有投影機、簡報筆、麥克風、白板可容納 30-40 人，若後續時段無人預訂，則可以半小時為臨時單位延長',
    images: [m7, m3, m5, m6],
  },
  'standard-recording-studio': {
    capacity: 4,
    color: '#10b981',
    description: '專業錄音設備和隔音環境，適合音樂錄製和製作',
    images: [r2, r4],
  },
};
export const ROOMS = ROOM_POLICY.map(room => ({
  ...roomDetails[room.id],
  ...room,
  id: isDev() ? `${room.id}-dev` : room.id,
}));

export {
  WEBSITE_BOOKING_POLICY,
  TIME_CATEGORIES,
  TIME_SLOT_CONFIG,
  MTS_TIME_SLOT_CONFIG,
} from '../../functions/policy.js';
