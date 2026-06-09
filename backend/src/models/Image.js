import mongoose from 'mongoose';

// Metadata for every object we keep in S3. Listing/ownership is driven by this
// collection rather than by scanning the bucket — that's the DB doing real work.
const imageSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    kind: { type: String, enum: ['upload', 'processed'], required: true },
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    size: Number,
    contentType: String,
    sourceKey: String, // processed images: the upload they came from
    operations: Object, // processed images: the transforms applied
  },
  { timestamps: true }
);

imageSchema.methods.toJSON = function () {
  return {
    id: this._id,
    kind: this.kind,
    key: this.key,
    name: this.name,
    size: this.size,
    contentType: this.contentType,
    sourceKey: this.sourceKey,
    operations: this.operations,
    createdAt: this.createdAt,
  };
};

export const Image = mongoose.model('Image', imageSchema);
