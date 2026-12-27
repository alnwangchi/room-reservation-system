import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import dayjs from 'dayjs';

const button = (page, name) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const tab = (page, name) => page.getByRole('tab', { name }).click();
async function confirm(page, title) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: title, exact: true }).waitFor();
  await button(dialog, '確定').click();
}
const invoke = (page, name, data) =>
  page.evaluate(
    async ([n, d]) => (await import('/tests/browser-client.js')).call(n, d),
    [name, data]
  );

test(
  'Google 測試會員與管理員透過實際介面及四支 callable 函式完成預約和退款',
  { timeout: 180000 },
  async t => {
    assert.match(
      process.env.FIRESTORE_EMULATOR_HOST ?? '',
      /^(localhost|127\.0\.0\.1):8080$/
    );
    assert.match(
      process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '',
      /^(localhost|127\.0\.0\.1):9099$/
    );
    const requireFunctions = createRequire(
      new URL('../functions/package.json', import.meta.url)
    );
    const adminApp = requireFunctions('firebase-admin/app');
    const app = adminApp.initializeApp({ projectId: 'demo-room-system' });
    const db = requireFunctions('firebase-admin/firestore').getFirestore(app);
    t.after(() => adminApp.deleteApp(app));
    const server = await createServer({
      server: { host: '127.0.0.1', port: 5678, strictPort: true, open: false },
    });
    await server.listen();
    t.after(() => server.close());
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const errors = [];
    async function login(name) {
      const page = await browser.newPage({
        baseURL: 'http://127.0.0.1:5678',
        timezoneId: 'Asia/Taipei',
      });
      page.setDefaultTimeout(25000);
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => {
        if (m.type() === 'error') console.error(m.text().slice(0, 250));
      });
      await page.goto('/');
      await page
        .getByRole('link', { name: '登入', exact: true })
        .first()
        .waitFor();
      await page.evaluate(
        async n => (await import('/tests/browser-client.js')).login(n),
        name
      );
      await button(page, '登出').waitFor();
      return page;
    }
    const member = await login('student');
    const manager = await login('staff');
    const student = db.doc('users/student');
    const balance = async () => (await student.get()).data().balance;
    assert.equal(await balance(), 0);
    await db.doc('users/staff').update({ role: 'admin' });
    await manager.goto('/admin');
    const adjust = async amount => {
      await button(manager, '儲值').click();
      await manager.getByRole('spinbutton').fill(String(amount));
      await button(manager, amount > 0 ? '確認儲值' : '確認扣款').click();
      await confirm(manager, amount > 0 ? '儲值成功' : '扣款成功');
      await manager.getByRole('dialog').waitFor({ state: 'hidden' });
    };
    await adjust(400);
    assert.equal(await balance(), 400);
    await adjust(-100);
    assert.equal(await balance(), 300);
    assert.equal(
      (
        await invoke(member, 'adjustBalance', {
          targetUserId: 'student',
          amount: 500,
        })
      ).code,
      'functions/permission-denied'
    );
    t.diagnostic('管理員加扣點與越權拒絕通過');
    const today = dayjs();
    let target = today.add(1, 'day');
    while ([0, 6].includes(target.day())) target = target.add(1, 'day');
    const roomId = 'general-piano-room-dev';
    const date = target.format('YYYY-MM-DD');
    const month = date.slice(0, 7);
    const room = db.doc('rooms/' + roomId + '/' + date + '/timeSlot');
    const history = student.collection('bookings').doc(month);
    const request = { date, roomId, slots: ['10:00', '10:30'] };
    async function chooseDate(page) {
      const calendar = page
        .locator('main')
        .locator('h2')
        .filter({ hasText: today.format('YYYY') })
        .first();
      await calendar.waitFor();
      if (!today.isSame(target, 'month'))
        await calendar.locator('..').getByRole('button').last().click();
      await page
        .locator('main button:enabled')
        .filter({ hasText: new RegExp('^' + target.date() + '$') })
        .click();
    }
    await tab(manager, '教室管理');
    await chooseDate(manager);
    const morning = manager.getByRole('switch').first();
    const toggle = () => morning.click();
    const setting = db.doc('rooms/' + roomId + '/' + date + '/openSetting');
    const waitSetting = async value => {
      const deadline = Date.now() + 10000;
      do {
        if ((await setting.get()).data()?.morning === value) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      } while (Date.now() < deadline);
      assert.fail('開關未寫入 Firestore');
    };
    await toggle();
    await waitSetting(false);
    assert.equal(
      (await invoke(member, 'bookRoom', request)).code,
      'functions/failed-precondition'
    );
    assert.equal(await balance(), 300);
    await toggle();
    await waitSetting(true);
    t.diagnostic('時段關閉與重新開放通過');
    await member.goto('/booking/' + roomId);
    await chooseDate(member);
    await button(member, '10:00 - 10:30').click();
    await button(member, '10:30 - 11:00').click();
    await button(member, /開啟預訂表單/).click();
    await button(member, '確認預訂').click();
    await confirm(member, '確認預訂');
    await confirm(member, '預訂成功');
    assert.equal(await balance(), 100);
    const items = (await history.get()).data()[roomId];
    assert.equal(items.length, 2);
    assert.equal((await room.get()).data()['10:00'].charged, 100);
    assert.equal(
      (
        await invoke(member, 'bookRoom', {
          ...request,
          slots: ['11:00', '11:30'],
        })
      ).code,
      'functions/failed-precondition'
    );
    assert.equal((await room.get()).data()['11:00'], undefined);
    assert.equal(
      (await invoke(member, 'bookRoom', { ...request, slots: ['10:00'] })).code,
      'functions/already-exists'
    );
    assert.equal(await balance(), 100);
    const busy = await invoke(member, 'roomAvailability', { roomId, date });
    assert.equal(busy.length, 2);
    assert.ok(busy.every(b => !('booker' in b) && !('description' in b)));
    const cancel = {
      roomId,
      date,
      startTime: '10:00',
      bookingTime: items[0].bookingTime,
      targetUserId: 'student',
    };
    assert.equal(
      (await invoke(member, 'cancelReservation', cancel)).code,
      'functions/permission-denied'
    );
    t.diagnostic('兩時段扣款、衝突、餘額不足、隱私及會員權限通過');
    await tab(manager, '預約管理');
    if (!today.isSame(target, 'month')) {
      await button(manager, today.format('YYYYMM')).click();
      await manager
        .getByRole('option', { name: target.format('YYYYMM') })
        .click();
    }
    const row = manager.getByRole('row').filter({ hasText: '10:00' });
    await button(row, '取消預訂').click();
    await confirm(manager, '確認取消預訂');
    await confirm(manager, '取消成功');
    assert.equal(await balance(), 200);
    assert.equal((await history.get()).data()[roomId].length, 1);
    assert.deepEqual(Object.keys((await room.get()).data()), ['10:30']);
    assert.equal(
      (await invoke(manager, 'cancelReservation', cancel)).code,
      'functions/failed-precondition'
    );
    assert.equal(await balance(), 200);
    const logs = await db.collection('cancelBookingRecords').get();
    assert.equal(logs.size, 1);
    assert.equal(logs.docs[0].get('refund'), 100);
    assert.equal(logs.docs[0].get('operatorId'), 'staff');
    await tab(manager, '取消記錄');
    await manager.getByRole('cell', { name: '10:00 - 10:30' }).waitFor();
    const free = await invoke(manager, 'bookRoom', {
      ...request,
      slots: ['10:00'],
    });
    assert.equal(free.balance, 0);
    const booked = (await room.get()).data()['10:00'];
    assert.equal(booked.charged, 0);
    assert.deepEqual(
      await invoke(manager, 'cancelReservation', {
        ...cancel,
        targetUserId: 'staff',
        bookingTime: booked.bookingTime,
      }),
      { balance: 0, refund: 0 }
    );
    assert.equal((await db.collection('emails').get()).size, 0);
    assert.deepEqual(errors, []);
    t.diagnostic('代取消、只退款一次、稽核紀錄及管理員免扣款通過');
  }
);
