import assert from 'node:assert/strict';
import test from 'node:test';
import { runOperation } from '../functions/reservations.js';

const now = new Date('2026-12-27T16:05:00Z');
const date = '2026-12-29';
const roomId = 'general-piano-room';
const slotPath = 'rooms/' + roomId + '/' + date + '/timeSlot';
const monthPath = 'users/member/bookings/2026-12';
const order = { roomId, date, slots: ['10:00', '10:30'] };
const cancellation = {
  roomId,
  date,
  startTime: '10:00',
  bookingTime: now.getTime(),
  targetUserId: 'member',
};
const identity = name => ({
  uid: name + '-uid',
  token: {
    email: name + '@example.org',
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
  },
});
const member = identity('member');
const admin = identity('manager');

// 交易替身只在 callback 成功後提交，用於離線測試。實際並發與權限另由 Emulator 驗證。
function fixture(balance = 300, failWrite = '') {
  let seq = 0;
  const collection = path => ({ doc: id => doc(path + '/' + (id ?? ++seq)) });
  const doc = path => ({
    path,
    collection: name => collection(path + '/' + name),
  });
  const docs = {};
  for (const [id, role] of [
    ['manager', 'admin'],
    ['member', 'user'],
  ]) {
    const auth = identity(id);
    docs['users/' + id] = {
      uid: auth.uid,
      email: auth.token.email,
      role,
      displayName: id,
      balance: role === 'admin' ? 0 : balance,
    };
  }
  const db = {
    doc,
    collection,
    async runTransaction(callback) {
      const next = structuredClone(docs);
      let writing = false;
      const write = (ref, data) => {
        writing = true;
        if (failWrite && ref.path.startsWith(failWrite))
          throw Error('寫入失敗');
        next[ref.path] = data;
      };
      const result = await callback({
        async get(ref) {
          assert.equal(writing, false);
          return { data: () => structuredClone(next[ref.path]) };
        },
        set: write,
        create: write,
        update(ref, data) {
          assert.ok(next[ref.path]);
          write(ref, { ...next[ref.path], ...data });
        },
        delete(ref) {
          writing = true;
          delete next[ref.path];
        },
      });
      for (const key of Object.keys(docs)) delete docs[key];
      Object.assign(docs, next);
      return result;
    },
  };
  const run = (action, who, input, time = now) =>
    runOperation(db, action, who, input, time);
  return { docs, run };
}

test('多時段交易按定價扣款，忽略用戶提交的金額、身分與收件人', async () => {
  const { docs, run } = fixture();
  const result = await run('book', member, {
    ...order,
    cost: 0,
    role: 'admin',
    targetUserId: 'manager',
    to: 'bad',
    description: '<b>備註</b>',
  });
  assert.equal(result.balance, 100);
  assert.equal(docs['users/member'].totalBookings[roomId], 2);
  assert.equal(docs[slotPath]['10:00'].bookerId, member.uid);
  assert.equal(docs[monthPath][roomId][1].endTime, '11:00');
  assert.equal(docs[monthPath][roomId][0].charged, 100);
  const mail = Object.entries(docs).filter(([k]) => k.startsWith('emails/'));
  assert.equal(mail.length, 1);
  assert.notEqual(mail[0][1].to, 'bad');
  assert.match(mail[0][1].message.html, /&lt;b&gt;/);
});

test('一般會員只取得忙碌時間，管理員保留姓名', async () => {
  const { run } = fixture();
  await run('book', member, order);
  assert.deepEqual(
    await run('availability', member, order),
    order.slots.map(timeSlot => ({ roomId, date, timeSlot }))
  );
  assert.equal((await run('availability', admin, order))[0].booker, 'member');
});

test('餘額不足或重複時段不建立任何資料', async () => {
  const { docs, run } = fixture(150);
  const before = structuredClone(docs);
  await assert.rejects(run('book', member, order), /餘額不足/);
  await assert.rejects(
    run('book', member, { ...order, slots: ['10:00', '10:00'] })
  );
  assert.deepEqual(docs, before);
});

test('最後一個時段衝突時整批回復', async () => {
  const { docs, run } = fixture();
  await run('book', admin, { ...order, slots: ['10:30'] });
  const before = structuredClone(docs);
  await assert.rejects(run('book', member, order), /已被預訂/);
  assert.deepEqual(docs, before);
});

test('管理員代取消只退實扣金額，保留其他時段、寫入稽核並拒絕重複退款', async () => {
  const { docs, run } = fixture();
  await run('book', member, order);
  await assert.rejects(run('cancel', member, cancellation), /僅管理員/);
  await assert.rejects(
    run('cancel', admin, { ...cancellation, bookingTime: 1 })
  );
  assert.deepEqual(
    await run('cancel', admin, {
      ...cancellation,
      cost: 999,
      operatorId: 'bad',
    }),
    { refund: 100, balance: 200 }
  );
  assert.deepEqual(Object.keys(docs[slotPath]), ['10:30']);
  assert.equal(docs[monthPath][roomId].length, 1);
  assert.equal(docs['users/member'].totalBookings[roomId], 1);
  const record = Object.entries(docs).find(([k]) =>
    k.startsWith('cancelBookingRecords/')
  )[1];
  assert.equal(record.operatorId, 'manager');
  assert.equal(record.refund, 100);
  await assert.rejects(run('cancel', admin, cancellation));
  assert.equal(docs['users/member'].balance, 200);
  await run('cancel', admin, {
    ...cancellation,
    startTime: '10:30',
    bookingTime: now.getTime() + 1,
  });
  assert.equal(docs[slotPath], undefined);
  assert.equal(docs['users/member'].balance, 300);
});

test('管理員預約免扣款，自己的取消不產生額外點數', async () => {
  const { docs, run } = fixture();
  await run('book', admin, order);
  assert.equal(docs['users/manager'].balance, 0);
  const result = await run('cancel', admin, {
    ...cancellation,
    targetUserId: 'manager',
  });
  assert.deepEqual(result, { balance: 0, refund: 0 });
});

test('舊資料缺少 charged 和房間 bookingTime 時按舊價格退款，即使當日已過該時段', async () => {
  const { docs, run } = fixture();
  docs[slotPath] = { '10:00': { bookerId: member.uid, cost: 80 } };
  docs[monthPath] = { [roomId]: [{ ...cancellation, cost: 80 }] };
  await run('cancel', admin, cancellation, new Date('2026-12-29T14:00:00Z'));
  assert.equal(docs['users/member'].balance, 380);
});

test('台北午夜之後拒絕取消昨日預訂，且不接受房間與月紀錄歸屬不符', async () => {
  const { docs, run } = fixture();
  await run('book', member, order);
  await assert.rejects(
    run('cancel', admin, cancellation, new Date('2026-12-29T16:00:00Z'))
  );
  docs[slotPath]['10:00'].bookerId = admin.uid;
  await assert.rejects(run('cancel', admin, cancellation));
  assert.equal(docs['users/member'].balance, 100);
});

test('取消紀錄寫入失敗不刪時段也不退款', async () => {
  const { docs, run } = fixture(300, 'cancelBookingRecords/');
  await run('book', member, order);
  const before = structuredClone(docs);
  await assert.rejects(run('cancel', admin, cancellation), /寫入失敗/);
  assert.deepEqual(docs, before);
});

test('儲值與手動扣款只限管理員，拒絕越權、非整數和路徑注入', async () => {
  const { run } = fixture();
  const adjust = (amount, who = admin, targetUserId = 'member') =>
    run('adjust', who, { amount, targetUserId });
  await assert.rejects(adjust(100, member));
  await assert.rejects(adjust(0.1));
  await assert.rejects(adjust(100, admin, 'member/bookings/2026-12'));
  assert.equal((await adjust(200)).balance, 500);
  assert.equal((await adjust(-100)).balance, 400);
});

test('無登入、未驗證、同前綴不同網域、錯誤 UID、停權皆拒絕', async () => {
  const { docs, run } = fixture();
  for (const who of [
    null,
    { ...member, token: { ...member.token, email_verified: false } },
    { ...member, token: { ...member.token, email: 'member@example.net' } },
    { ...member, uid: 'wrong' },
  ]) {
    await assert.rejects(run('book', who, order));
  }
  docs['users/member'].isActive = false;
  await assert.rejects(run('book', member, order));
});

test('執行網站預約期間、時段、房間停用、管理員關閉時段和會議室擋期限制', async () => {
  const { docs, run } = fixture();
  for (const invalid of [
    { date: '2026-12-28' },
    { date: '2027-03-01' },
    { date: '2027-02-30' },
    { date: '2027-01-02' },
    { slots: ['09:30'] },
    { slots: ['18:30'] },
    { slots: ['11:15'] },
    { roomId: 'standard-recording-studio' },
    { roomId: 'general-piano-room-dev' },
  ]) {
    await assert.rejects(run('book', member, { ...order, ...invalid }));
  }
  docs[slotPath.replace('timeSlot', 'openSetting')] = {
    morning: false,
    afternoon: true,
    evening: true,
  };
  await assert.rejects(run('book', member, order));
  docs[slotPath.replace(roomId, 'multifunctional-meeting-space')] = {
    '12:00': {},
  };
  await assert.rejects(run('book', member, { ...order, slots: ['15:00'] }));
  assert.equal(
    (await run('book', member, { ...order, slots: ['18:00'] })).balance,
    200
  );
});
