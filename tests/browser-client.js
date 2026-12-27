// 僅供 Vite 開發伺服器上的端到端測試載入，正式站不匯入此模組。
import { auth, functions } from '../src/config/firebase.js';
import { signInWithCredential, GoogleAuthProvider } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';

if (
  !import.meta.env.DEV ||
  auth.app.options.projectId !== 'demo-room-system' ||
  auth.emulatorConfig?.host !== '127.0.0.1'
)
  throw Error('請先啟動模擬器');

export async function login(name) {
  const token = JSON.stringify({
    sub: name,
    email: name + '@example.org',
    email_verified: true,
    name,
  });
  await signInWithCredential(auth, GoogleAuthProvider.credential(token));
}
export async function call(name, data) {
  try {
    return (await httpsCallable(functions, name)(data)).data;
  } catch (error) {
    return { code: error.code };
  }
}
