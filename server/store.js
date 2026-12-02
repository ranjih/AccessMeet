import mongoose from 'mongoose';
const roomSchema = new mongoose.Schema({
  code: { type: String, unique: true }, title: String, passwordHash: String,
  expiresAt: { type: Date, index: { expires: 0 } }, createdAt: { type: Date, default: Date.now }
});
const messageSchema = new mongoose.Schema({
  room: { type: String, index: true }, id: String, name: String, text: String,
  spoken: Boolean, at: Number, expiresAt: { type: Date, index: { expires: 0 } }
});
const Room = mongoose.model('Room', roomSchema);
const Message = mongoose.model('Message', messageSchema);
export const mongoStore = {
  async create(room) { await Room.create(room); },
  async get(code) { return Room.findOne({ code, expiresAt: { $gt: new Date() } }).lean(); },
  async history(room) { return (await Message.find({ room, expiresAt: { $gt: new Date() } }).sort({ at: -1 }).limit(100).lean()).reverse().map(({ id, name, text, spoken, at }) => ({ id, name, text, spoken, at })); },
  async message(room, message, expiresAt) { await Message.create({ room, ...message, expiresAt }); }
};
