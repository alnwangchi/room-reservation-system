import { bookingEmail } from './email.js';
import {
  ROOM_POLICY,
  TIME_CATEGORIES,
  TIME_SLOT_CONFIG,
  MTS_TIME_SLOT_CONFIG,
  WEBSITE_BOOKING_POLICY as policy,
} from './policy.js';

export class BookingError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function check(condition, message = '資料格式錯誤', code = 'invalid-argument') {
  if (!condition) throw new BookingError(code, message);
}

function documentId(id) {
  check(
    typeof id === 'string' &&
      id.length > 0 &&
      id.length <= 256 &&
      !id.includes('/') &&
      id !== '.' &&
      id !== '..'
  );
  return id;
}

function validDate(date) {
  check(typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date));
  const day = new Date(date + 'T00:00:00Z');
  check(
    Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === date
  );
  return day;
}

function category(time) {
  const hour = Number(time.slice(0, 2));
  return Object.keys(TIME_CATEGORIES)
    .find(key => {
      const range = TIME_CATEGORIES[key];
      return hour >= range.startHour && hour < range.endHour;
    })
    ?.toLowerCase();
}

function addPoints(balance = 0, amount) {
  check(
    Number.isSafeInteger(balance) &&
      Number.isSafeInteger(amount) &&
      Number.isSafeInteger(balance + amount),
    '點數異常'
  );
  return balance + amount;
}

const meetingId = 'multifunctional-meeting-space';
const pianoId = 'general-piano-room';
const validTime = time =>
  typeof time === 'string' && /^([01]\d|2[0-3]):(00|30)$/.test(time);

function validateSelection(room, day, today, input) {
  const { date, slots, description = '' } = input;
  const end = validDate(today);
  end.setUTCMonth(end.getUTCMonth() + 3, 0);
  check(
    !room.isDisabled && today < date && day <= end,
    '此教室或日期未開放預訂'
  );
  check(
    typeof description === 'string' && description.length <= 1000,
    '使用說明過長'
  );
  const meeting = room.id === meetingId;
  const config = meeting ? MTS_TIME_SLOT_CONFIG : TIME_SLOT_CONFIG;
  check(
    Array.isArray(slots) &&
      slots.length >= (meeting ? 2 : 1) &&
      slots.length <= 48 &&
      new Set(slots).size === slots.length
  );
  const weekend = [0, 6].includes(day.getUTCDay());
  for (const time of slots) {
    check(validTime(time));
    const [hour, minute] = time.split(':').map(Number);
    check(
      hour >= config.START_HOUR &&
        hour <= config.END_HOUR &&
        minute % config.INTERVAL_MINUTES === 0 &&
        category(time)
    );
    if (date >= policy.START_DATE) {
      check(
        !weekend &&
          hour >= policy.START_HOUR &&
          hour * 60 + minute < policy.END_HOUR * 60 + policy.END_MINUTE,
        '此時段請改由官方 LINE 預約'
      );
    }
  }
  return {
    interval: config.INTERVAL_MINUTES,
    cost: weekend && room.holidayPrice ? room.holidayPrice : room.price,
  };
}

function book(
  tx,
  refs,
  user,
  history,
  occupied,
  settings,
  meetings,
  input,
  room,
  price,
  now,
  emulator
) {
  const { date, roomId, slots, description = '' } = input;
  const { cost, interval } = price;
  const total = cost * slots.length;
  const charged = user.role === 'admin' ? 0 : cost;
  const balance = addPoints(user.balance, -charged * slots.length);
  check(!charged || balance >= 0, '餘額不足', 'failed-precondition');
  const blocked = new Set(Object.keys(meetings).map(category));
  const booker = user.displayName || user.email.split('@')[0];
  const items = history[roomId] ?? [];
  for (const [index, time] of slots.entries()) {
    check(
      !occupied[time] &&
        !items.some(b => b.date === date && b.startTime === time),
      '該時段已被預訂',
      'already-exists'
    );
    const period = category(time);
    check(
      (!settings || settings[period] === true) && !blocked.has(period),
      '此時段已關閉',
      'failed-precondition'
    );
    const end = new Date(date + 'T' + time + ':00Z');
    end.setUTCMinutes(end.getUTCMinutes() + interval);
    const common = {
      roomId,
      date,
      booker,
      description,
      bookedAt: now,
      cost,
      duration: interval / 60,
      bookingTime: now.getTime() + index,
      charged,
    };
    occupied[time] = { ...common, bookerId: user.uid, timeSlot: time };
    items.push({
      ...common,
      startTime: time,
      endTime: end.toISOString().slice(11, 16),
      roomName: room.name,
      roomPrice: cost,
    });
  }
  tx.set(refs.day, occupied);
  tx.set(refs.month, { ...history, [roomId]: items });
  tx.update(refs.user, {
    balance,
    updatedAt: now,
    totalBookings: {
      ...user.totalBookings,
      [roomId]: (user.totalBookings?.[roomId] ?? 0) + slots.length,
    },
  });
  if (!emulator) {
    tx.create(
      refs.email,
      bookingEmail(
        { booker, roomName: room.name, date, slots, total, description },
        now
      )
    );
  }
  return { balance };
}

function cancel(tx, refs, actor, target, history, occupied, input, now) {
  const { roomId, date, startTime, bookingTime, targetUserId } = input;
  const slot = occupied[startTime];
  const items = history[roomId] ?? [];
  const matches = items.filter(
    b => b.date === date && b.startTime === startTime
  );
  const item = matches[0];
  check(
    matches.length === 1 &&
      slot &&
      slot.bookerId === target.uid &&
      slot.cost === item.cost &&
      item.bookingTime === bookingTime &&
      (slot.bookingTime === undefined || slot.bookingTime === bookingTime),
    '找不到符合的預訂，請重新整理',
    'failed-precondition'
  );
  // 舊記錄沒有 charged。沿用原本依帳戶角色判斷的退款規則。
  const refund = slot.charged ?? (target.role === 'admin' ? 0 : slot.cost);
  check(
    Number.isSafeInteger(refund) && refund >= 0 && refund <= slot.cost,
    '退款金額異常'
  );
  const balance = addPoints(target.balance, refund);
  delete occupied[startTime];
  if (Object.keys(occupied).length) tx.set(refs.day, occupied);
  else tx.delete(refs.day);
  tx.update(refs.month, { [roomId]: items.filter(b => b !== item) });
  tx.update(refs.user, {
    balance,
    updatedAt: now,
    totalBookings: {
      ...target.totalBookings,
      [roomId]: Math.max(0, (target.totalBookings?.[roomId] ?? 0) - 1),
    },
  });
  tx.create(refs.record, {
    operatorId: actor.email.split('@')[0],
    operatorEmail: actor.email,
    operatorDisplayName: actor.displayName || null,
    targetUserId,
    refund,
    canceledAt: now,
    createdAt: now,
    updatedAt: now,
    bookingDetail: {
      ...item,
      id: [date.slice(0, 7), roomId, bookingTime].join('_'),
    },
  });
  return { balance, refund };
}

export async function runOperation(
  db,
  action,
  auth,
  input,
  now,
  emulator = false
) {
  const token = auth?.token;
  check(
    auth?.uid &&
      token?.email_verified === true &&
      token.firebase?.sign_in_provider === 'google.com' &&
      typeof token.email === 'string',
    '請先使用 Google 登入',
    'unauthenticated'
  );
  check(input && typeof input === 'object');
  const id = documentId(token.email.split('@')[0]);
  const actorRef = db.doc('users/' + id);
  const today = new Date(now.getTime() + 8 * 3600000)
    .toISOString()
    .slice(0, 10);

  return db.runTransaction(async tx => {
    const read = async ref => (await tx.get(ref)).data();
    const actor = await read(actorRef);
    check(
      actor &&
        actor.uid === auth.uid &&
        actor.email === token.email &&
        actor.isActive !== false &&
        ['user', 'admin'].includes(actor.role),
      '帳戶無權操作',
      'permission-denied'
    );

    const managing = action === 'cancel' || action === 'adjust';
    check(
      !managing || actor.role === 'admin',
      '僅管理員可操作',
      'permission-denied'
    );
    const user = managing
      ? db.doc('users/' + documentId(input.targetUserId))
      : actorRef;
    const target = managing ? await read(user) : actor;
    check(target?.uid, '找不到會員', 'not-found');
    if (action === 'adjust') {
      check(input.amount !== 0);
      const balance = addPoints(target.balance, input.amount);
      tx.update(user, { balance, updatedAt: now });
      return { balance };
    }

    const { roomId, date } = input;
    const day = validDate(date);
    const suffix =
      emulator && typeof roomId === 'string' && roomId.endsWith('-dev')
        ? '-dev'
        : '';
    const room = ROOM_POLICY.find(r => r.id + suffix === roomId);
    check(room, '無效的教室');
    const path = 'rooms/' + roomId + '/' + date;
    const refs = {
      day: db.doc(path + '/timeSlot'),
      user,
      month: user.collection('bookings').doc(date.slice(0, 7)),
    };
    const occupied = (await read(refs.day)) ?? {};
    if (action === 'availability') {
      return Object.keys(occupied)
        .filter(validTime)
        .map(timeSlot => ({
          roomId,
          date,
          timeSlot,
          ...(actor.role === 'admin'
            ? { booker: occupied[timeSlot].booker || '' }
            : {}),
        }));
    }

    const history = (await read(refs.month)) ?? {};
    if (action === 'cancel') {
      check(
        date >= today &&
          validTime(input.startTime) &&
          Number.isSafeInteger(input.bookingTime),
        '只能取消當日或未來的預訂'
      );
      refs.record = db.collection('cancelBookingRecords').doc();
      return cancel(tx, refs, actor, target, history, occupied, input, now);
    }
    check(action === 'book');
    const price = validateSelection(room, day, today, input);
    const settings = await read(db.doc(path + '/openSetting'));
    const meetings =
      room.id === pianoId
        ? await read(
            db.doc('rooms/' + meetingId + suffix + '/' + date + '/timeSlot')
          )
        : null;
    refs.email = db.collection('emails').doc();
    return book(
      tx,
      refs,
      actor,
      history,
      occupied,
      settings,
      meetings ?? {},
      input,
      room,
      price,
      now,
      emulator
    );
  });
}
