// models/Log.js
import mongoose from 'mongoose'
const { Schema, model, models } = mongoose

const LogSchema = new Schema({
  type: { type: String, enum: ['receive', 'consume', 'bundle_issue'], required: true },

  // ปรับให้ยืดหยุ่น: รับได้ทั้ง ObjectId หรือ string (ตอนนี้ lowdb ส่งมาเป็น string)
  itemId:     { type: Schema.Types.Mixed, default: null },
  itemName:   { type: String, default: '' },

  bundleId:   { type: Schema.Types.Mixed, default: null },   // <<<<< จุดสำคัญ
  bundleName: { type: String, default: '' },

  qty:    { type: Number, default: 0 },
  before: { type: Number, default: null },
  after:  { type: Number, default: null },
  note:   { type: String,  default: '' },

  at: { type: Date, default: () => new Date() }
}, { timestamps: true })

// ป้องกัน OverwriteModelError ตอน dev/hot-reload
export default models.Log || model('Log', LogSchema)
