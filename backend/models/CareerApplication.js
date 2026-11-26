const mongoose = require('mongoose');

const careerApplicationStatuses = ['new', 'shortlisted', 'interview', 'hired', 'rejected'];

const careerApplicationSchema = new mongoose.Schema({
  jobId: { type: mongoose.Schema.Types.ObjectId, ref: 'CareerJob', required: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, trim: true, maxlength: 254 },
  phone: { type: String, trim: true, maxlength: 40, default: '' },
  location: { type: String, trim: true, maxlength: 120, default: '' },
  experience: { type: String, trim: true, maxlength: 100, default: '' },
  note: { type: String, trim: true, maxlength: 2000, default: '' },
  status: { type: String, enum: careerApplicationStatuses, default: 'new' },
  resumeName: { type: String, required: true, maxlength: 120 },
  resumeSize: { type: Number },
  resume: { type: Buffer, required: true, select: false },
}, { timestamps: { createdAt: true, updatedAt: false } });

careerApplicationSchema.index({ jobId: 1, createdAt: -1, _id: -1 });
careerApplicationSchema.index({ jobId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('CareerApplication', careerApplicationSchema);
module.exports.careerApplicationStatuses = careerApplicationStatuses;
