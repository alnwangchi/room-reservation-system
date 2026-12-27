import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';

// 單次交易處理首次註冊與既有帳戶登入，不需要讀取整個 users 集合。
export async function signInProfile(db, user) {
  const id = user.email.split('@')[0];
  const ref = doc(db, 'users', id);
  return runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    const login = {
      lastLoginAt: serverTimestamp(),
      photoURL: user.photoURL ?? null,
    };
    if (snap.exists()) {
      const profile = snap.data();
      if (
        profile.uid !== user.uid ||
        profile.email !== user.email ||
        profile.isActive === false
      ) {
        throw new Error('帳戶資料不符或已停用');
      }
      tx.update(ref, { ...login, updatedAt: serverTimestamp() });
      return { ...profile, id, photoURL: login.photoURL };
    }
    const profile = {
      id,
      uid: user.uid,
      email: user.email,
      displayName: user.displayName || id,
      role: 'user',
      isActive: true,
      provider: 'google',
      balance: 0,
      totalBookings: {
        'general-piano-room': 0,
        'standard-recording-studio': 0,
        'multifunctional-meeting-space': 0,
      },
      photoURL: login.photoURL,
    };
    tx.set(ref, { ...profile, ...login, createdAt: serverTimestamp() });
    return profile;
  });
}
