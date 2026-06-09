import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
  },
  { timestamps: true }
);

// Never leak the password hash to the client.
userSchema.methods.toJSON = function () {
  return { id: this._id, email: this.email, createdAt: this.createdAt };
};

export const User = mongoose.model('User', userSchema);
