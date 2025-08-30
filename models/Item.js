import mongoose from 'mongoose'

const ItemSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, index: true },
  stock: { type: Number, required: true, default: 0 }
}, { timestamps: true })

export default mongoose.model('Item', ItemSchema)
