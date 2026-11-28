import express from 'express';
import { createHash, timingSafeEqual } from 'crypto';
import { sweepHistory } from '../util/historyStore.js';

// Work a host runs on a schedule. `npm start` does this by itself; on Vercel, where nothing runs
// between visits, vercel.json calls this address once a day with "Authorization: Bearer
// CRON_SECRET". Without CRON_SECRET the address does not exist.
const router = express.Router();

const digest = text => createHash('sha256').update(text).digest();

router.get('/cleanup', (req, res, next) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return next();
  if (!timingSafeEqual(digest(req.headers.authorization || ''), digest(`Bearer ${secret}`))) {
    return res.status(401).json({ success: false, message: 'Not authorised' });
  }
  // Deletes saved chats older than CHAT_HISTORY_DAYS. Nothing to do when that is not set.
  sweepHistory()
    .then(removed => res.json({ success: true, removed }))
    .catch(next);
});

export default router;
