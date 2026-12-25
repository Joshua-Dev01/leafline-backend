import mongoose from "mongoose";

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGO_URI!, {
      serverSelectionTimeoutMS: 10000,
    });
    console.log(`✅ MongoDB connected: ${conn.connection.host}`);
  } catch (err: any) {
    console.error("❌ MongoDB connection failed");
    console.error("   Reason:", err?.message || err);
    if (err?.code) console.error("   Code:", err.code);
    process.exit(1);
  }
};

export default connectDB;