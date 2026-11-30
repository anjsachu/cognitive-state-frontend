// lib/mongodb.js
// One shared MongoDB connection for all API routes.
// The first connection also prepares the database (see lib/dbSetup.js).

import { MongoClient } from "mongodb";
import { COLLECTIONS, ensureDatabase } from "./dbSetup.js";

export { COLLECTIONS };

const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB || "learner_states";

// In development Next.js reloads modules on every change.
// Keeping the connection on globalThis stops it from opening a new one each time.
const cache =
  globalThis.__mongoCache ?? (globalThis.__mongoCache = { promise: null });

async function connectAndPrepare() {
  const client = new MongoClient(uri, { maxPoolSize: 10 });
  await client.connect();
  try {
    const db = client.db(dbName);
    await ensureDatabase(db);
    return db;
  } catch (err) {
    await client.close().catch(() => {});
    throw err;
  }
}

export async function getDb() {
  if (!uri) {
    throw new Error("MONGODB_URI is not set. Add it to .env.local");
  }

  if (!cache.promise) {
    cache.promise = connectAndPrepare().catch((err) => {
      cache.promise = null; // let the next request try again
      throw err;
    });
  }

  return cache.promise;
}
