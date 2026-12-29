import mongoose from "mongoose";
import { getEnv } from "@/lib/env";

// In dev (hot reload) and serverless, modules re-evaluate often. Caching the
// connection promise on `globalThis` stops us opening a new pool every time.
const g = globalThis as unknown as {
  _mongoose?: { promise: Promise<typeof mongoose> | null };
};
const cache = (g._mongoose ??= { promise: null });

export async function connectDb(uri: string = getEnv().MONGODB_URI) {
  // bufferCommands:false => fail fast if not connected, rather than hang 10s.
  cache.promise ??= mongoose.connect(uri, { bufferCommands: false });
  try {
    return await cache.promise;
  } catch (err) {
    cache.promise = null; // allow retry after a failed attempt
    throw err;
  }
}

// Used by tests to switch between in-memory servers.
export async function disconnectDb() {
  cache.promise = null;
  await mongoose.disconnect();
}
