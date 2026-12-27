import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { runOperation, BookingError } from './reservations.js';

initializeApp();
const db = getFirestore();

function callable(operation) {
  return onCall({ region: 'asia-east1' }, async ({ auth, data }) => {
    try {
      return await runOperation(
        db,
        operation,
        auth,
        data,
        new Date(),
        process.env.FUNCTIONS_EMULATOR === 'true'
      );
    } catch (error) {
      if (error instanceof BookingError) {
        throw new HttpsError(error.code, error.message);
      }
      throw error;
    }
  });
}

export const bookRoom = callable('book');
export const cancelReservation = callable('cancel');
export const adjustBalance = callable('adjust');
export const roomAvailability = callable('availability');
