import mongoose, { Schema, type InferSchemaType } from "mongoose";

const userSchema = new Schema(
  {
    // Lowercased + trimmed so "A@x.com" and "a@x.com" are the same account.
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // bcrypt hash only; the plain password is never stored.
    passwordHash: { type: String, required: true },
    // Shown in the account menu. Empty by default.
    displayName: { type: String, default: "", trim: true, maxlength: 60 },
    // JWT claim "sv" must equal this. Incrementing it signs out every other session.
    sessionVersion: { type: Number, default: 0 },
    passwordChangedAt: { type: Date },
  },
  { timestamps: true },
);
// INDEX: unique email -> login lookup by email is O(log n) and duplicates are impossible.
// (declared by `unique: true` above)

export type UserDoc = InferSchemaType<typeof userSchema>;
export const User = mongoose.models.User ?? mongoose.model("User", userSchema);
