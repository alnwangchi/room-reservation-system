import { auth, googleProvider } from '@config/firebase';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { useEffect, useState } from 'react';

// 認證服務
export const authService = {
  // Google 登入
  async loginWithGoogle() {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  },

  // 登出
  async logout() {
    try {
      await signOut(auth);
    } catch (error) {
      console.error('Error logging out:', error);
      throw error;
    }
  },

  // 監聽認證狀態變化
  onAuthStateChanged(callback) {
    return onAuthStateChanged(auth, callback);
  },
};

// 這邊只有登入的用戶訊息 主要會用 context 的 useAuth 才有他專案的中使用的資訊
export const useAuthFromGoogle = () => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = authService.onAuthStateChanged(user => {
      setUser(user);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  return {
    user,
    loading,
    isAuthenticated: !!user,
  };
};
