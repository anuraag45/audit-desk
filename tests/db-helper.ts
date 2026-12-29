import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { connectDb, disconnectDb } from "@/lib/db";

// Real mongod (downloaded binary) in memory: indexes and TTL behave like production.
let server: MongoMemoryServer;

export async function startDb() {
  server = await MongoMemoryServer.create();
  await connectDb(server.getUri());
}

export async function stopDb() {
  await disconnectDb();
  await server.stop();
}

// Build indexes for every registered model so unique/TTL tests are meaningful.
export async function syncAllIndexes() {
  for (const m of Object.values(mongoose.models)) await m.syncIndexes();
}

export async function clearAll() {
  for (const m of Object.values(mongoose.models)) await m.deleteMany({});
}
