const mongoose = require('mongoose');

const careerJobSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  department: { type: String, trim: true, maxlength: 100, default: '' },
  location: { type: String, required: true, trim: true, maxlength: 120 },
  employmentType: { type: String, required: true, trim: true, maxlength: 60 },
  workMode: { type: String, enum: ['', 'On-site', 'Hybrid', 'Remote'], default: '' },
  experience: { type: String, trim: true, maxlength: 100, default: '' },
  compensation: { type: String, trim: true, maxlength: 100, default: '' },
  description: { type: String, required: true, trim: true, maxlength: 8000 },
  responsibilities: { type: String, trim: true, maxlength: 8000, default: '' },
  requirements: { type: String, trim: true, maxlength: 8000, default: '' },
  deadline: { type: String, default: '' },
  isOpen: { type: Boolean, default: true },
  isDraft: { type: Boolean, default: false },
}, { timestamps: true });

careerJobSchema.index({ isOpen: 1, createdAt: -1, _id: -1 });
careerJobSchema.index({ isOpen: 1, isDraft: 1, deadline: 1, createdAt: -1 });

module.exports = mongoose.model('CareerJob', careerJobSchema);
