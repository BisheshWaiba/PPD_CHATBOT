// The app on Vercel. Vercel serves public/ itself and sends every other request here (see
// vercel.json). Each copy builds the app once and connects to the database when its first request
// arrives. Anywhere else, `npm start` (server.js) runs the app.
import 'dotenv/config';
import connectDB from '../config/db.js';
import { createApp } from '../app.js';
import { initUserStore } from '../util/userStore.js';
import { assertJwtConfig } from '../util/jwt.js';

// This file only runs when hosted, so it is production unless something says otherwise
process.env.NODE_ENV ||= 'production';
// Vercel's proxy writes X-Forwarded-For itself, replacing anything a visitor sends, so it can be
// trusted for the visitor's address. The sign-in limits depend on it.
process.env.TRUST_PROXY ||= 'true';

let app;
let connecting = null;

function connect() {
  // MONGODB_URI is the name Vercel's MongoDB Atlas integration adds by itself
  const address = process.env.MONGO_URI || process.env.MONGODB_URI;
  connecting ||= connectDB(address, { maxPoolSize: 10 }).then(connected => {
    // Without a database, production signs nobody in (it never falls back to the local file)
    initUserStore({ mongoConnected: connected });
    if (!connected) connecting = null; // try again on the next request
  }, error => {
    connecting = null;
    throw error;
  });
  return connecting;
}

export default async function handler(req, res) {
  try {
    if (!app) {
      assertJwtConfig(); // fail loudly, in the logs, if JWT_SECRET is missing
      app = createApp();
    }
    await connect();
  } catch (error) {
    console.error(`The app could not start: ${error.message}`);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ success: false, message: 'The service is temporarily unavailable. Please try again in a moment.' }));
    return;
  }
  app(req, res);
}
