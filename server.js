// server.js — CheckStock (MongoDB 100%)
import express from 'express'
import path from 'path'
import { fileURLToPath } from 'url'
import methodOverride from 'method-override'

import dotenv from 'dotenv'
import mongoose from 'mongoose'
dotenv.config()

// Models
import Item from './models/Item.js'
import Bundle from './models/Bundle.js'
import Log from './models/Log.js'

// Time
import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc.js'
import timezone from 'dayjs/plugin/timezone.js'
dayjs.extend(utc); dayjs.extend(timezone)

// ---------- App & View ----------
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
app.set('view engine', 'ejs')
app.set('views', path.join(__dirname, 'views'))

app.use(express.urlencoded({ extended: true }))
app.use(express.json())
app.use(methodOverride('_method'))
app.use(express.static(path.join(__dirname, 'public')))

// ---------- Routes ----------

// เข้าเว็บให้เด้งไปหน้า "รายการสินค้า"
app.get('/', (_req, res) => res.redirect('/items'))

// Health check
app.get('/healthz', (_req, res) => res.status(200).send('ok ' + dayjs().toISOString()))

// ================================================== ITEMS (Mongo) ==================================================

// รายการสินค้า
app.get('/items', async (req, res) => {
  const items = await Item.find({}).sort({ name: 1 }).lean()
  res.render('items/index', { items, active: 'items' })
})

// ฟอร์มเพิ่มสินค้าใหม่
app.get('/items/new', (req, res) => {
  res.render('items/new', { error: null, old: { name: '', stock: '' }, active: 'items' })
})

// บันทึกเพิ่มสินค้าใหม่
app.post('/items', async (req, res) => {
  let { name, stock } = req.body
  name = (name || '').trim()
  stock = Number(stock)
  if (!name) {
    return res.status(400).render('items/new', { error: 'กรุณากรอกชื่อสินค้า', old: { name, stock: isNaN(stock) ? '' : stock }, active: 'items' })
  }
  if (isNaN(stock) || stock < 0) {
    return res.status(400).render('items/new', { error: 'จำนวนสต็อกต้องเป็นตัวเลข ≥ 0', old: { name, stock: isNaN(stock) ? '' : stock }, active: 'items' })
  }

  await Item.create({ name, stock })
  res.redirect('/items')
})

// ฟอร์มแก้ไขสินค้า
app.get('/items/:id/edit', async (req, res) => {
  const item = await Item.findById(req.params.id).lean()
  if (!item) return res.status(404).send('Item not found')
  res.render('items/edit', { item, error: null, active: 'items' })
})

// อัปเดตสินค้า
app.put('/items/:id', async (req, res) => {
  const name = (req.body.name || '').trim()
  if (!name) {
    const item = await Item.findById(req.params.id).lean()
    return res.status(400).render('items/edit', { item, error: 'กรุณากรอกชื่อสินค้า', active: 'items' })
  }
  await Item.findByIdAndUpdate(req.params.id, { name })
  res.redirect('/items')
})

// ลบสินค้า
app.delete('/items/:id', async (req, res) => {
  await Item.findByIdAndDelete(req.params.id)
  res.redirect('/items')
})

// ปรับสต็อก (รับเข้า/ตัดออก) + หมายเหตุ
app.post('/items/:id/adjust', async (req, res) => {
  const wantsJSON = String(req.headers.accept || '').includes('application/json');

  const item = await Item.findById(req.params.id)
  if (!item) {
    return wantsJSON
      ? res.status(404).json({ error: 'Item not found' })
      : res.status(404).send('Item not found');
  }

  const delta = Number(req.body.delta)
  if (!Number.isInteger(delta)) {
    const msg = 'จำนวนต้องเป็นตัวเลขจำนวนเต็ม';
    return wantsJSON ? res.status(400).json({ error: msg }) : res.status(400).send(msg);
  }

  const before = Number(item.stock) || 0
  const after = before + delta
  if (after < 0) {
    const msg = 'สต็อกไม่พอที่จะตัดออก';
    return wantsJSON ? res.status(400).json({ error: msg }) : res.status(400).send(msg);
  }

  item.stock = after
  await item.save()

  const note = (req.body.note || '').trim()

  await Log.create({
    type: delta >= 0 ? 'receive' : 'consume',
    itemId: item._id,
    itemName: item.name,
    qty: Math.abs(delta),
    before,
    after,
    note,
    at: new Date()
  })

  // สำเร็จ
  return wantsJSON
    ? res.json({ ok: true })
    : res.redirect('/items')
})


// ================================================== BUNDLES (Mongo) ==================================================

// รายการชุด + แสดงชิ้นส่วน
app.get('/bundles', async (req, res) => {
  const bundles = await Bundle.find({})
    .populate('components.itemId', 'name')
    .sort({ createdAt: -1 })
    .lean()

  const viewBundles = bundles.map(b => ({
    _id: b._id,
    name: b.name,
    components: (b.components || []).map(c => ({
      qty: c.qty,
      item: c.itemId ? { _id: c.itemId._id, name: c.itemId.name } : { name: '(ถูกลบแล้ว)' }
    }))
  }))

  res.render('bundles/index', {
    bundles: viewBundles,
    msg: req.query.msg || null,
    err: req.query.err || null,
    active: 'bundles' // << เพิ่มบรรทัดนี้
  })
})


// ฟอร์มสร้างชุด
app.get('/bundles/new', async (req, res) => {
  const items = await Item.find({}).sort({ name: 1 }).lean()
  if (items.length === 0) return res.redirect('/items')
  res.render('bundles/new', { items, error: null, old: { name: '', rows: [{ itemId: items[0]._id, qty: 1 }] }, active: 'bundles' })
})

// บันทึกสร้างชุด
app.post('/bundles', async (req, res) => {
  let { name, itemIds = [], qtys = [] } = req.body
  name = (name || '').trim()
  if (!Array.isArray(itemIds)) itemIds = [itemIds]
  if (!Array.isArray(qtys)) qtys = [qtys]

  const rows = []
  for (let i = 0; i < itemIds.length; i++) {
    const id = String(itemIds[i] || '').trim()
    const q = Number(qtys[i])
    if (!id || !mongoose.isValidObjectId(id)) continue
    if (!Number.isInteger(q) || q <= 0) {
      const items = await Item.find({}).sort({ name: 1 }).lean()
      return res.status(400).render('bundles/new', { items, error: 'จำนวนต่อชิ้นต้องเป็นจำนวนเต็ม ≥ 1', old: { name, rows }, active: 'bundles' })
    }
    rows.push({ itemId: id, qty: q })
  }

  if (!name) {
    const items = await Item.find({}).sort({ name: 1 }).lean()
    return res.status(400).render('bundles/new', { items, error: 'กรุณาตั้งชื่อชุด', old: { name, rows }, active: 'bundles' })
  }
  if (rows.length === 0) {
    const items = await Item.find({}).sort({ name: 1 }).lean()
    return res.status(400).render('bundles/new', { items, error: 'ต้องมีอย่างน้อย 1 ชิ้นส่วน', old: { name, rows }, active: 'bundles' })
  }

  await Bundle.create({ name, components: rows })
  res.redirect('/bundles?msg=' + encodeURIComponent('สร้างชุดเรียบร้อย'))
})

// ฟอร์มแก้ไขชุด
app.get('/bundles/:id/edit', async (req, res) => {
  const bundle = await Bundle.findById(req.params.id).lean()
  if (!bundle) return res.status(404).send('Bundle not found')
  const items = await Item.find({}).sort({ name: 1 }).lean()
  res.render('bundles/edit', { bundle, items, error: null, active: 'bundles' })
})

// อัปเดตชุด
app.put('/bundles/:id', async (req, res) => {
  let { name, itemIds = [], qtys = [] } = req.body
  name = (name || '').trim()
  if (!Array.isArray(itemIds)) itemIds = [itemIds]
  if (!Array.isArray(qtys)) qtys = [qtys]

  const rows = []
  for (let i = 0; i < itemIds.length; i++) {
    const id = String(itemIds[i] || '').trim()
    const q = Number(qtys[i])
    if (!id || !mongoose.isValidObjectId(id)) continue
    if (!Number.isInteger(q) || q <= 0) {
      const bundle = await Bundle.findById(req.params.id).lean()
      const items = await Item.find({}).sort({ name: 1 }).lean()
      return res.status(400).render('bundles/edit', { bundle, items, error: 'จำนวนต่อชิ้นต้องเป็นจำนวนเต็ม ≥ 1', active: 'bundles' })
    }
    rows.push({ itemId: id, qty: q })
  }

  if (!name || rows.length === 0) {
    const bundle = await Bundle.findById(req.params.id).lean()
    const items = await Item.find({}).sort({ name: 1 }).lean()
    return res.status(400).render('bundles/edit', { bundle, items, error: 'กรอกข้อมูลให้ครบ', active: 'bundles' })
  }

  await Bundle.findByIdAndUpdate(req.params.id, { name, components: rows })
  res.redirect('/bundles?msg=' + encodeURIComponent('อัปเดตอุปกรณ์เรียบร้อย'))
})

// ลบชุด
app.delete('/bundles/:id', async (req, res) => {
  await Bundle.findByIdAndDelete(req.params.id)
  res.redirect('/bundles?msg=' + encodeURIComponent('ลบอุปกรณ์เรียบร้อย'))
})

// เบิกชุด: ตรวจสต็อก + ตัด + log ต่อชิ้น (มี before/after) + รองรับหมายเหตุ
app.post('/bundles/:id/issue', async (req, res) => {
  const qty = Number(req.body.qty);
  const noteRaw = (req.body.note || '').trim();   // << รับหมายเหตุจากฟอร์ม

  if (!Number.isInteger(qty) || qty <= 0) {
    return res.redirect('/bundles?err=' + encodeURIComponent('จำนวนต้องเป็นจำนวนเต็ม ≥ 1'));
  }

  const bundle = await Bundle.findById(req.params.id)
    .populate('components.itemId', 'name stock')
    .lean();

  if (!bundle) {
    return res.redirect('/bundles?err=' + encodeURIComponent('ไม่พบชุดที่ต้องการ'));
  }

  // ตรวจสต๊อก
  const shortages = [];
  const work = [];
  for (const c of bundle.components) {
    const item = await Item.findById(c.itemId?._id);     // กัน null เวลา populate แล้วหาไม่เจอ
    if (!item) {
      shortages.push(`ไม่พบสินค้า: ${c.itemId?.name || c.itemId}`);
      continue;
    }
    const need = Number(c.qty) * qty;
    const before = Number(item.stock) || 0;
    if (before < need) {
      shortages.push(`${item.name} ต้องใช้ ${need} มีอยู่ ${before}`);
      continue;
    }
    work.push({ item, need, before, after: before - need });
  }

  if (shortages.length) {
    return res.redirect('/bundles?err=' + encodeURIComponent('สต็อกไม่พอ: ' + shortages.join(' | ')));
  }

  // ตัด + log
  for (const w of work) {
    w.item.stock = w.after;
    await w.item.save();

    await Log.create({
      type: 'bundle_issue',
      bundleId: bundle._id,
      bundleName: bundle.name,
      itemId: w.item._id,
      itemName: w.item.name,
      qty: w.need,
      before: w.before,
      after: w.after,
      note: noteRaw,                                // << เก็บหมายเหตุลง log
      at: new Date()
    });
  }

  return res.redirect('/bundles?msg=' + encodeURIComponent(`เบิกชุด “${bundle.name}” จำนวน ${qty} ชุด เรียบร้อย`));
});


// =================================================== LOGS (Mongo) ===================================================
app.get('/logs', async (req, res) => {
  const TZ = 'Asia/Bangkok'
  const raw = await Log.find({}).sort({ at: -1, createdAt: -1 }).lean()
  const logs = raw.map(l => ({
    ...l,
    atFmt: dayjs(l.at || l.createdAt).tz(TZ).format('DD/MM/YYYY HH:mm')
  }))
  res.render('logs/index', { logs, active: 'logs' })
})

// ---------- Mongo Connect ----------
const MONGO_URI = process.env.MONGO_URI
try {
  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 5000 })
  console.log('✅ MongoDB connected')
} catch (err) {
  console.error('❌ MongoDB connect error:', err.message)
}

// ทดสอบการเชื่อมต่อ MongoDB
app.get('/mongoz', async (_req, res) => {
  try {
    const [items, bundles, logs] = await Promise.all([
      Item.countDocuments(),
      Bundle.countDocuments(),
      Log.countDocuments()
    ])
    res.status(200).send(`Mongo OK • items:${items} • bundles:${bundles} • logs:${logs}`)
  } catch (e) {
    res.status(500).send('Mongo error: ' + e.message)
  }
})

// ---------- Start ----------
const PORT = process.env.PORT || 3000
app.listen(PORT, () => console.log(`CheckStock running: http://localhost:${PORT}`))
