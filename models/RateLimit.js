import mongoose from 'mongoose';

// How often something has been tried lately (see util/rateLimit.js). The id is a keyed hash, so
// the collection holds no email or network address. MongoDB deletes each entry once resetAt passes.
const rateLimitSchema = new mongoose.Schema({
  _id: String,
  count: { type: Number, required: true },
  resetAt: { type: Date, required: true }
}, { versionKey: false });

rateLimitSchema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('RateLimit', rateLimitSchema);
