import mongoose from 'mongoose'

const BundleSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  components: [{
    itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
    qty: { type: Number, required: true, min: 1 }
  }]
}, { timestamps: true })

export default mongoose.model('Bundle', BundleSchema)
