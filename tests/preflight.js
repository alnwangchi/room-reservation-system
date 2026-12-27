// 手動執行的唯讀相容性檢查。只輸出數量，不寫入資料或輸出會員明細。
import { createRequire } from 'node:module';
import { ROOM_POLICY } from '../functions/policy.js';

const requireFunctions = createRequire(
  new URL('../functions/package.json', import.meta.url)
);
const { initializeApp, deleteApp } = requireFunctions('firebase-admin/app');
const { getFirestore } = requireFunctions('firebase-admin/firestore');
const { getAuth } = requireFunctions('firebase-admin/auth');
const projectId = process.argv[2];
if (
  projectId !== 'room-reservation-fc535' ||
  process.env.FIRESTORE_EMULATOR_HOST ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST
)
  throw Error('請指定正確的專案與環境');
const app = initializeApp({ projectId });
const db = getFirestore(app);
const auth = getAuth(app);
async function audit() {
  const stats = {
    accounts: 0,
    admins: 0,
    disabled: 0,
    authMismatch: 0,
    invalidProfile: 0,
    invalidBalance: 0,
    futureSlots: 0,
    unmatched: 0,
    duplicate: 0,
  };
  const today = new Date(Date.now() + 8 * 3600000);
  const iso = d => d.toISOString().slice(0, 10);
  const end = new Date(today);
  end.setUTCMonth(end.getUTCMonth() + 3, 0);
  const dates = [];
  for (const d = new Date(today); d <= end; d.setUTCDate(d.getUTCDate() + 1))
    dates.push(iso(d));
  const months = [...new Set(dates.map(d => d.slice(0, 7)))];
  const snapshot = await db
    .collection('users')
    .select('uid', 'email', 'role', 'balance', 'isActive', 'displayName')
    .get();
  const uids = new Map();
  const users = [];
  for (const doc of snapshot.docs) {
    const u = doc.data();
    stats.accounts++;
    if (u.isActive === false) stats.disabled++;
    if (u.role === 'admin') stats.admins++;
    if (!Number.isSafeInteger(u.balance ?? 0)) stats.invalidBalance++;
    if (
      !u.uid ||
      !u.email ||
      u.email.split('@')[0] !== doc.id ||
      !['user', 'admin'].includes(u.role) ||
      !u.displayName ||
      u.displayName.length > 128 ||
      uids.has(u.uid)
    ) {
      stats.invalidProfile++;
      continue;
    }
    uids.set(u.uid, u.email);
    users.push(doc.ref);
  }
  const ids = Array.from(uids.keys(), uid => ({ uid }));
  for (let i = 0; i < ids.length; i += 100) {
    const result = await auth.getUsers(ids.slice(i, i + 100));
    stats.authMismatch +=
      result.notFound.length +
      result.users.filter(
        u =>
          u.email !== uids.get(u.uid) ||
          !u.providerData.some(p => p.providerId === 'google.com')
      ).length;
  }
  async function batches(refs, fn) {
    for (let i = 0; i < refs.length; i += 100) {
      for (const doc of await db.getAll(...refs.slice(i, i + 100)))
        if (doc.exists) fn(doc);
    }
  }
  const slots = new Map();
  await batches(
    ROOM_POLICY.flatMap(r =>
      dates.map(d => db.doc('rooms/' + r.id + '/' + d + '/timeSlot'))
    ),
    doc => {
      const [, room, date] = doc.ref.path.split('/');
      for (const [time, slot] of Object.entries(doc.data())) {
        slots.set([room, date, time].join('/'), slot);
        stats.futureSlots++;
      }
    }
  );
  const seen = new Set();
  const profiles = new Map(snapshot.docs.map(doc => [doc.id, doc.data().uid]));
  await batches(
    users.flatMap(ref => months.map(m => ref.collection('bookings').doc(m))),
    doc => {
      const uid = profiles.get(doc.ref.parent.parent.id);
      for (const { id } of ROOM_POLICY)
        for (const b of doc.get(id) ?? []) {
          if (!dates.includes(b.date)) continue;
          const key = [id, b.date, b.startTime].join('/');
          const s = slots.get(key);
          if (seen.has(key)) stats.duplicate++;
          seen.add(key);
          if (
            !s ||
            uid !== s.bookerId ||
            s.cost !== b.cost ||
            !Number.isSafeInteger(s.cost) ||
            !Number.isSafeInteger(b.bookingTime) ||
            (s.bookingTime !== undefined && s.bookingTime !== b.bookingTime)
          )
            stats.unmatched++;
          slots.delete(key);
        }
    }
  );
  stats.unmatched += slots.size;
  console.log(stats);
  if (
    !stats.admins ||
    stats.authMismatch ||
    stats.invalidProfile ||
    stats.invalidBalance ||
    stats.unmatched ||
    stats.duplicate
  )
    process.exitCode = 1;
}
try {
  await audit();
} finally {
  await db.terminate();
  await deleteApp(app);
}
