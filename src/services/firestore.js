import { signInProfile } from './profile';
import { db, functions } from '@config/firebase';
import { ROOMS } from '@constants';
import dayjs from 'dayjs';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

const reserve = httpsCallable(functions, 'bookRoom');
const availability = httpsCallable(functions, 'roomAvailability');
const cancel = httpsCallable(functions, 'cancelReservation');
const adjust = httpsCallable(functions, 'adjustBalance');

// 後台查詢
export const firestoreService = {
  // 獲取集合中的所有文檔
  async getAll(collectionName) {
    try {
      const querySnapshot = await getDocs(collection(db, collectionName));
      return querySnapshot.docs.map(doc => ({
        ...doc.data(),
        id: doc.id,
      }));
    } catch (error) {
      console.error('Error getting documents:', error);
      throw error;
    }
  },

  // 根據條件查詢文檔
  async query(
    collectionName,
    conditions = [],
    orderByField = null,
    limitCount = null
  ) {
    try {
      let q = collection(db, collectionName);

      // 添加查詢條件
      if (conditions.length > 0) {
        conditions.forEach(condition => {
          q = query(
            q,
            where(condition.field, condition.operator, condition.value)
          );
        });
      }

      // 添加排序
      if (orderByField) {
        q = query(
          q,
          orderBy(orderByField.field, orderByField.direction || 'asc')
        );
      }

      // 添加限制
      if (limitCount) {
        q = query(q, limit(limitCount));
      }

      const querySnapshot = await getDocs(q);
      return querySnapshot.docs.map(doc => ({
        ...doc.data(),
        id: doc.id,
      }));
    } catch (error) {
      console.error('Error querying documents:', error);
      throw error;
    }
  },
};

// 特定集合的服務
export const roomService = {
  async bookRoomTimeSlots(roomId, date, slots, description) {
    const result = await reserve({
      roomId,
      date: date.format('YYYY-MM-DD'),
      slots,
      description,
    });
    return result.data;
  },

  async getRoomBookingsForDate(roomId, date) {
    const result = await availability({
      roomId,
      date: date.format('YYYY-MM-DD'),
    });
    return result.data;
  },

  // 獲取指定年份和月份的所有房間預訂記錄
  async getRoomBookingsForMonth(roomId, year, month) {
    try {
      const roomRef = doc(db, 'rooms', roomId.toString());

      // 生成該月份的所有日期
      const startDate = dayjs(
        `${year}-${month.toString().padStart(2, '0')}-01`
      );
      const endDate = startDate.endOf('month');
      const allBookings = [];

      // 生成該月份所有日期的陣列
      const dateStrings = [];
      let currentDate = startDate;
      while (
        currentDate.isBefore(endDate) ||
        currentDate.isSame(endDate, 'day')
      ) {
        dateStrings.push(currentDate.format('YYYY-MM-DD'));
        currentDate = currentDate.add(1, 'day');
      }

      // 使用 Promise.allSettled 並行查詢所有日期
      const bookingPromises = dateStrings.map(async dateStr => {
        try {
          const dateRef = doc(roomRef, dateStr, 'timeSlot');
          const docSnap = await getDoc(dateRef);

          if (docSnap.exists()) {
            const timeSlots = docSnap.data();
            return Object.keys(timeSlots).map(timeSlot => ({
              id: `${dateStr}_${timeSlot}`,
              date: dateStr,
              timeSlot: timeSlot,
              ...timeSlots[timeSlot],
            }));
          }
          return [];
        } catch (dateError) {
          console.warn(
            `Error getting bookings for date ${dateStr}:`,
            dateError
          );
          return [];
        }
      });

      // 等待所有查詢完成
      const results = await Promise.allSettled(bookingPromises);

      // 處理結果
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          allBookings.push(...result.value);
        } else {
          console.warn(
            `Failed to get bookings for date ${dateStrings[index]}:`,
            result.reason
          );
        }
      });

      // 按日期和時間排序
      return allBookings.sort((a, b) => {
        const dateComparison = a.date.localeCompare(b.date);
        if (dateComparison !== 0) return dateComparison;
        return a.timeSlot.localeCompare(b.timeSlot);
      });
    } catch (error) {
      console.error('Error getting room bookings for month:', error);
      return [];
    }
  },

  // 獲取所有房間在指定年份和月份的預訂記錄
  async getAllRoomsBookingsForMonth(year, month) {
    try {
      const allBookings = [];
      const rooms = ROOMS;

      for (const room of rooms) {
        const roomBookings = await this.getRoomBookingsForMonth(
          room.id,
          year,
          month
        );
        roomBookings.forEach(booking => {
          allBookings.push({
            ...booking,
            roomId: room.id,
            roomName: room.name,
          });
        });
      }

      // 按日期和時間排序
      return allBookings.sort((a, b) => {
        const dateComparison = a.date.localeCompare(b.date);
        if (dateComparison !== 0) return dateComparison;
        return a.timeSlot.localeCompare(b.timeSlot);
      });
    } catch (error) {
      console.error('Error getting all rooms bookings for month:', error);
      return [];
    }
  },

  // 控制房間開放設定
  async updateRoomOpenSetting(roomId, date, openSettings) {
    try {
      const dateStr = date.format('YYYY-MM-DD');
      const roomRef = doc(db, 'rooms', roomId.toString());
      const openSettingRef = doc(roomRef, dateStr, 'openSetting');

      // 驗證輸入的設定
      const { morning, afternoon, evening } = openSettings;
      if (
        typeof morning !== 'boolean' ||
        typeof afternoon !== 'boolean' ||
        typeof evening !== 'boolean'
      ) {
        throw new Error('開放設定必須是布林值');
      }

      // 更新開放設定
      await setDoc(openSettingRef, {
        morning,
        afternoon,
        evening,
        updatedAt: serverTimestamp(),
      });

      return true;
    } catch (error) {
      console.error('Error updating room open setting:', error);
      throw error;
    }
  },

  // 獲取房間開放設定
  async getRoomOpenSetting(roomId, date) {
    try {
      const dateStr = date.format('YYYY-MM-DD');
      const roomRef = doc(db, 'rooms', roomId.toString());
      const openSettingRef = doc(roomRef, dateStr, 'openSetting');

      const docSnap = await getDoc(openSettingRef);

      if (docSnap.exists()) {
        return docSnap.data();
      } else {
        // 如果沒有設定，返回預設值（全部開放）
        return {
          morning: true,
          afternoon: true,
          evening: true,
        };
      }
    } catch (error) {
      console.error('Error getting room open setting:', error);
      // 發生錯誤時返回預設值
      return {
        morning: true,
        afternoon: true,
        evening: true,
      };
    }
  },
};

export const userService = {
  // 獲取所有使用者
  async getAllUsers() {
    return await firestoreService.getAll('users');
  },

  signInProfile: user => signInProfile(db, user),

  watchProfile(id, onChange, onError) {
    return onSnapshot(
      doc(db, 'users', id),
      snap => {
        if (!snap.exists()) return onError();
        onChange({ ...snap.data(), id });
      },
      onError
    );
  },

  async updateUser(id, { displayName }) {
    await updateDoc(doc(db, 'users', id), {
      displayName,
      updatedAt: serverTimestamp(),
    });
  },

  async updateBalance(targetUserId, amount) {
    const result = await adjust({ targetUserId, amount });
    return result.data.balance;
  },

  async cancelBooking(targetUserId, { roomId, date, startTime, bookingTime }) {
    const result = await cancel({
      targetUserId,
      roomId,
      date,
      startTime,
      bookingTime,
    });
    return result.data;
  },

  // 獲取使用者的預訂記錄
  async getUserBookings(userId, targetMonth = null) {
    try {
      const userRef = doc(db, 'users', userId);
      const userBookingsRef = collection(userRef, 'bookings');

      // 如果沒有指定月份，預設獲取當月
      const monthToFetch = targetMonth || dayjs().format('YYYY-MM');

      // 只獲取指定月份的文檔
      const monthDocRef = doc(userBookingsRef, monthToFetch);
      const monthDocSnap = await getDoc(monthDocRef);

      const bookings = [];

      if (monthDocSnap.exists()) {
        const monthData = monthDocSnap.data();

        // 遍歷每個房型的預訂陣列
        Object.keys(monthData).forEach(roomId => {
          if (Array.isArray(monthData[roomId])) {
            monthData[roomId].forEach(booking => {
              // 為每個預訂添加月份資訊和唯一ID
              bookings.push({
                id: `${monthToFetch}_${roomId}_${booking.bookingTime}`,
                month: monthToFetch, // 月份 (YYYY-MM)
                ...booking,
              });
            });
          }
        });
      }

      // 按日期和時間排序（最新的在前）
      return bookings.sort((a, b) => {
        const dateComparison = b.date.localeCompare(a.date);
        if (dateComparison !== 0) return dateComparison;
        return a.startTime.localeCompare(b.startTime);
      });
    } catch (error) {
      console.error(`Error getting user bookings for ${userId}:`, error);
      return [];
    }
  },
};
