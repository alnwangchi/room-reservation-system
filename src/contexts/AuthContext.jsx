import { auth } from '@config/firebase';
import { userService } from '@services/firestore';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { createContext, useContext, useEffect, useState } from 'react';

const AuthContext = createContext();

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  const [profileError, setProfileError] = useState(null);

  useEffect(() => {
    let active = true;
    let stopWatching;
    const unsubscribe = onAuthStateChanged(auth, async account => {
      stopWatching?.();
      setLoading(true);
      setUser(null);
      setUserProfile(null);
      if (!account) {
        setLoading(false);
        return;
      }
      setProfileError(null);
      try {
        const profile = await userService.signInProfile(account);
        if (!active || auth.currentUser !== account) return;
        setUserProfile(profile);
        stopWatching = userService.watchProfile(
          profile.id,
          updated => {
            if (active && auth.currentUser === account) setUserProfile(updated);
          },
          () => {
            if (active && auth.currentUser === account) {
              setProfileError('無法存取會員資料，請重新登入。');
              signOut(auth);
            }
          }
        );
        setUser(account);
      } catch (error) {
        if (!active || auth.currentUser !== account) return;
        console.error('無法載入會員資料', error);
        setProfileError('無法載入會員資料，請重新登入或聯絡管理員。');
        await signOut(auth);
      } finally {
        if (active && auth.currentUser === account) setLoading(false);
      }
    });

    return () => {
      active = false;
      stopWatching?.();
      unsubscribe();
    };
  }, []);

  // 計算 isAdmin 狀態
  const isAdmin = userProfile?.role === 'admin';
  const isUser = userProfile?.role === 'user';

  const value = {
    user,
    userProfile,
    profileError,
    loading,
    isAuthenticated: !!user,
    isAdmin,
    isUser,
    updateUserProfile: setUserProfile, // 提供更新使用者資料的函數
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
