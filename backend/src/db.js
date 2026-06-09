import mongoose from 'mongoose';
import { config } from './config.js';

export async function connectDb() {
  mongoose.set('strictQuery', true);
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
  // Hide any credentials when logging the connection string.
  console.log(`mongo connected: ${config.mongoUri.replace(/\/\/[^@]*@/, '//***@')}`);
}
