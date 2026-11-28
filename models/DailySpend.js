import mongoose from 'mongoose';

// What the AI conversation has cost on one day (the id, "2026-11-28"), across every copy of the
// app. Old days are removed by themselves.
const dailySpendSchema = new mongoose.Schema({
  _id: String,
  spent: { type: Number, required: true },
  expiresAt: { type: Date, required: true }
}, { versionKey: false });

dailySpendSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('DailySpend', dailySpendSchema);
