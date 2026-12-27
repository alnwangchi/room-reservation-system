import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getFirestore,
  connectFirestoreEmulator,
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  terminate,
  query,
  orderBy,
  limit,
} from 'firebase/firestore';
import { signInProfile } from '../src/services/profile.js';
import { runOperation } from '../functions/reservations.js';

const projectId = 'demo-room-system';
const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(
  host ?? '',
  /^(127\.0\.0\.1|localhost):8080$/,
  '只允許操作本機 Firestore 模擬器'
);
const requireFunctions = createRequire(
  new URL('../functions/package.json', import.meta.url)
);
const adminApp = requireFunctions('firebase-admin/app');
const adminDb = requireFunctions('firebase-admin/firestore');
const now = new Date('2026-12-28T02:00Z');
const date = '2026-12-29';
const roomId = 'general-piano-room';
const path = 'rooms/' + roomId + '/' + date;
const denied = request =>
  assert.rejects(request, { code: 'permission-denied' });

test('以 Firebase SDK 驗證會員與管理員權限、並發交易及退款', async t => {
  const app = adminApp.initializeApp({ projectId });
  const db = adminDb.getFirestore(app);
  t.after(async () => {
    await db.terminate();
    await adminApp.deleteApp(app);
  });

  function client(id, email = id + '@example.org') {
    const instance = initializeApp({ projectId }, id);
    const store = getFirestore(instance);
    const uid = id + '-uid';
    const token = {
      sub: uid,
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    };
    connectFirestoreEmulator(
      store,
      '127.0.0.1',
      8080,
      id === 'guest' ? {} : { mockUserToken: token }
    );
    t.after(async () => {
      await terminate(store);
      await deleteApp(instance);
    });
    return {
      store,
      auth: { uid, token },
      user: { uid, email, displayName: id },
    };
  }
  const member = client('alice'),
    other = client('bob'),
    manager = client('manager');
  const alice = member.store,
    admin = manager.store;
  const account = doc(alice, 'users/alice');
  const month = 'users/alice/bookings/2026-12';
  const run = (action, who, input) =>
    runOperation(db, action, who.auth, input, now, true);
  const guest = client('guest');
  await denied(getDoc(doc(guest.store, 'users/alice')));
  await denied(
    setDoc(account, { ...member.user, role: 'admin', balance: 500 })
  );
  for (const c of [member, other, manager])
    await signInProfile(c.store, c.user);
  await db.doc('users/manager').update({ role: 'admin' });
  assert.equal((await signInProfile(admin, manager.user)).role, 'admin');
  await signInProfile(alice, member.user);
  await updateDoc(account, {
    displayName: '琴友',
    updatedAt: serverTimestamp(),
  });
  assert.equal((await getDoc(account)).data().displayName, '琴友');
  await denied(
    getDoc(doc(client('imposter', 'alice@example.net').store, 'users/alice'))
  );
  await denied(getDocs(collection(alice, 'users')));
  assert.equal((await getDocs(collection(admin, 'users'))).size, 3);
  for (const patch of [
    { balance: 100 },
    { role: 'admin' },
    { uid: 'fake' },
    { totalBookings: {} },
    { isActive: false },
  ])
    await denied(
      updateDoc(account, { ...patch, updatedAt: serverTimestamp() })
    );
  await denied(updateDoc(doc(admin, 'users/alice'), { balance: 100 }));
  for (const key of [
    month,
    path + '/timeSlot',
    'cancelBookingRecords/fake',
    'emails/fake',
    'unknown/fake',
  ])
    await denied(setDoc(doc(alice, key), { value: 1 }));
  const settings = {
    morning: true,
    afternoon: false,
    evening: true,
    updatedAt: serverTimestamp(),
  };
  await denied(setDoc(doc(alice, path + '/openSetting'), settings));
  await setDoc(doc(admin, path + '/openSetting'), settings);
  assert.equal(
    (await getDoc(doc(alice, path + '/openSetting'))).data().afternoon,
    false
  );
  await run('adjust', manager, { targetUserId: 'alice', amount: 300 });
  const order = { roomId, date, slots: ['10:00', '10:30'] };
  const race = await Promise.allSettled([
    run('book', member, order),
    run('book', member, order),
  ]);
  assert.equal(race.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((await getDoc(account)).data().balance, 100);
  assert.equal((await getDoc(doc(alice, month))).data()[roomId].length, 2);
  await denied(getDoc(doc(other.store, month)));
  await denied(getDoc(doc(alice, path + '/timeSlot')));
  await denied(deleteDoc(doc(admin, path + '/timeSlot')));
  assert.equal(
    (await getDoc(doc(admin, path + '/timeSlot'))).data()['10:00'].cost,
    100
  );
  const item = (await getDoc(doc(admin, month))).data()[roomId][0];
  const cancel = () =>
    run('cancel', manager, { ...item, targetUserId: 'alice' });
  const refunds = await Promise.allSettled([cancel(), cancel()]);
  assert.equal(refunds.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((await getDoc(account)).data().balance, 200);
  await denied(getDocs(collection(alice, 'cancelBookingRecords')));
  const logs = await getDocs(
    query(
      collection(admin, 'cancelBookingRecords'),
      orderBy('canceledAt', 'desc'),
      limit(12)
    )
  );
  assert.equal(logs.size, 1);
  assert.equal(logs.docs[0].data().refund, 100);
  await db.doc('users/alice').update({ isActive: false });
  await denied(getDoc(account));
});
