const express = require('express');
const mongoose = require('mongoose');
const multer = require('multer');
const { body, validationResult } = require('express-validator');
const CareerJob = require('../models/CareerJob');
const CareerApplication = require('../models/CareerApplication');
const { careerApplicationStatuses } = CareerApplication;
const { protect, authorizeAdminExplicit } = require('../middleware/auth');
const { uploadRateLimiter } = require('../middleware/rateLimit');
const { pickAllowed } = require('../utils/security');
const { resumeSizeLimit, resumeFilename } = require('../utils/careerResume');

const publicCareers = express.Router();
const adminCareers = express.Router();
const jobFields = [
  'title', 'department', 'location', 'employmentType', 'workMode', 'experience', 'compensation',
  'description', 'responsibilities', 'requirements', 'deadline',
];
const publicJobFields = `${jobFields.join(' ')} createdAt`;
const applicantFields = 'name email phone location experience note status resumeName resumeSize createdAt';
const newestFirst = { createdAt: -1, _id: -1 };
const applicationsPerPage = 10;
const indiaDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
const today = () => indiaDate.format(new Date());
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: resumeSizeLimit, files: 1, fields: 6, fieldSize: 8192, parts: 8 },
}).single('resume');

const currentDeadline = () => ({
  $or: [{ deadline: { $in: ['', null] } }, { deadline: { $gte: today() } }],
});

const acceptingApplications = () => ({ isOpen: true, isDraft: { $ne: true }, ...currentDeadline() });

const jobWithStatus = (job) => {
  let status = 'open';
  if (job.isDraft) status = 'draft';
  else if (!job.isOpen) status = 'closed';
  else if (job.deadline && job.deadline < today()) status = 'expired';
  return { ...job, status };
};

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const reply = (res, data, status = 200) => res.status(status).json({ success: true, data });
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return fail(res, 400, errors.array()[0].msg);
  return next();
};

const textField = (key, label, max, required = true) => {
  const field = body(key);
  if (!required) field.optional();
  return field.isString().withMessage(`${label} must be text.`).bail().trim()
    .custom((value) => value.length <= max && (!required || value.length > 0)).withMessage(
      required ? `${label} is required and must be at most ${max} characters.` : `${label} must be at most ${max} characters.`,
    );
};

const jobValidation = [
  textField('title', 'Job title', 120),
  textField('department', 'Department', 100, false),
  textField('location', 'Location', 120),
  textField('employmentType', 'Employment type', 60),
  body('workMode').optional().isString().bail().isIn(['', 'On-site', 'Hybrid', 'Remote']).withMessage('Select a valid work arrangement.'),
  textField('experience', 'Experience', 100, false),
  textField('compensation', 'Pay range', 100, false),
  textField('description', 'Job description', 8000),
  textField('responsibilities', 'Responsibilities', 8000, false),
  textField('requirements', 'Qualifications', 8000, false),
  body('deadline').optional().isString().bail().custom((value) => value === '' || /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(value).toJSON()?.slice(0, 10) === value).withMessage('Enter a valid application deadline.'),
  validate,
];

const uploadResume = (req, res, next) => {
  if (!req.is('multipart/form-data')) return fail(res, 415, 'Submit the application with a PDF or Word resume.');
  return upload(req, res, (error) => {
    if (error?.code === 'LIMIT_FILE_SIZE' || req.file?.size >= resumeSizeLimit) return fail(res, 413, 'Choose a resume smaller than 10 MB.');
    if (!error) return next();
    return fail(res, 400, 'The upload could not be read. Attach one PDF, DOC, or DOCX resume and try again.');
  });
};

const validateId = (_req, res, next, id) => {
  if (!mongoose.isObjectIdOrHexString(id)) return fail(res, 400, 'Invalid career record reference.');
  return next();
};

publicCareers.param('jobId', validateId);
publicCareers.get('/jobs', asyncRoute(async (_req, res) => {
  const jobs = await CareerJob.find(acceptingApplications()).select(publicJobFields).sort(newestFirst).lean();
  reply(res, jobs);
}));

publicCareers.get('/jobs/:jobId', asyncRoute(async (req, res) => {
  const job = await CareerJob.findOne({ _id: req.params.jobId, ...acceptingApplications() }).select(publicJobFields).lean();
  if (!job) return fail(res, 404, 'This job is no longer accepting applications.');
  return reply(res, job);
}));

publicCareers.post('/jobs/:jobId/applications',
  uploadRateLimiter,
  uploadResume,
  textField('name', 'Full name', 120),
  textField('email', 'Email address', 254).bail().isEmail().withMessage('Enter a valid email address.'),
  textField('phone', 'Phone number', 40, false),
  textField('location', 'Current location', 120, false),
  textField('experience', 'Relevant experience', 100, false),
  textField('note', 'Application note', 2000, false),
  validate,
  asyncRoute(async (req, res) => {
    const file = req.file;
    const resumeName = resumeFilename(file);
    if (!resumeName) return fail(res, 400, 'Attach a valid PDF, DOC, or DOCX resume.');

    const { jobId } = req.params;
    if (!await CareerJob.exists({ _id: jobId, ...acceptingApplications() })) {
      return fail(res, 404, 'This job is no longer accepting applications.');
    }

    await CareerApplication.create({
      ...pickAllowed(req.body, ['name', 'email', 'phone', 'location', 'experience', 'note']),
      jobId, resumeName, resumeSize: file.size,
      resume: file.buffer,
    });
    return res.status(201).json({ success: true, message: 'Application received.' });
  }),
);

adminCareers.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
}, protect, authorizeAdminExplicit('manage_careers'));
adminCareers.param('jobId', validateId);
adminCareers.param('applicationId', validateId);

adminCareers.get('/jobs', asyncRoute(async (_req, res) => {
  const jobs = await CareerJob.find().select(`${publicJobFields} isOpen isDraft`).sort(newestFirst).lean();
  const counts = await CareerApplication.aggregate([
    { $match: { jobId: { $in: jobs.map((job) => job._id) } } },
    { $group: { _id: '$jobId', total: { $sum: 1 } } },
  ]);
  const countsByJob = new Map(counts.map(({ _id, total }) => [String(_id), total]));
  reply(res, jobs.map((job) => ({ ...jobWithStatus(job), applicationCount: countsByJob.get(String(job._id)) || 0 })));
}));

adminCareers.post('/jobs', jobValidation, asyncRoute(async (req, res) => {
  const { isOpen = true } = req.body;
  if (typeof isOpen !== 'boolean') return fail(res, 400, 'Provide a valid job status.');
  if (isOpen && req.body.deadline && req.body.deadline < today()) return fail(res, 400, 'Use an application deadline of today or later to publish this job.');
  const job = await CareerJob.create({ ...pickAllowed(req.body, jobFields), isOpen, isDraft: !isOpen });
  reply(res, jobWithStatus(job.toObject()), 201);
}));

adminCareers.put('/jobs/:jobId', jobValidation, asyncRoute(async (req, res) => {
  const job = await CareerJob.findByIdAndUpdate(req.params.jobId, pickAllowed(req.body, jobFields), { new: true, runValidators: true }).lean();
  if (!job) return fail(res, 404, 'Job not found.');
  return reply(res, jobWithStatus(job));
}));

adminCareers.patch('/jobs/:jobId/status', asyncRoute(async (req, res) => {
  const { isOpen } = req.body || {};
  if (typeof isOpen !== 'boolean') return fail(res, 400, 'Provide a valid job status.');
  const filter = { _id: req.params.jobId, ...(isOpen ? currentDeadline() : {}) };
  const job = await CareerJob.findOneAndUpdate(filter, { isOpen, isDraft: false }, { new: true }).lean();
  if (job) return reply(res, jobWithStatus(job));
  if (isOpen && await CareerJob.exists({ _id: req.params.jobId })) {
    return fail(res, 400, 'Update the application deadline before publishing or reopening this job.');
  }
  return fail(res, 404, 'Job not found.');
}));

adminCareers.get('/jobs/:jobId/applications', asyncRoute(async (req, res) => {
  const job = await CareerJob.findById(req.params.jobId).select('title isOpen isDraft deadline department location').lean();
  if (!job) return fail(res, 404, 'Job not found.');

  const requestedPage = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) return fail(res, 400, 'Invalid page number.');

  const { status = '', search = '' } = req.query;
  if (status !== '' && !careerApplicationStatuses.includes(status)) return fail(res, 400, 'Select a valid application status.');
  if (typeof search !== 'string' || search.length > 100) return fail(res, 400, 'Search terms must be 100 characters or fewer.');
  const filter = { jobId: job._id };
  if (status) filter.status = status === 'new' ? { $in: ['new', null] } : status;
  if (search.trim()) {
    const term = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: term }, { email: term }, { location: term }];
  }
  const total = await CareerApplication.countDocuments(filter);
  const totalApplications = status || filter.$or ? await CareerApplication.countDocuments({ jobId: job._id }) : total;
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(total / applicationsPerPage)));
  const applications = await CareerApplication.find(filter).select(applicantFields)
    .sort(newestFirst).skip((page - 1) * applicationsPerPage).limit(applicationsPerPage).lean();
  return reply(res, { job: jobWithStatus(job), applications, page, pageSize: applicationsPerPage, total, totalApplications });
}));

adminCareers.patch('/jobs/:jobId/applications/:applicationId/status', asyncRoute(async (req, res) => {
  const { status } = req.body || {};
  if (!careerApplicationStatuses.includes(status)) return fail(res, 400, 'Select a valid application status.');
  const application = await CareerApplication.findOneAndUpdate(
    { _id: req.params.applicationId, jobId: req.params.jobId }, { status }, { new: true, runValidators: true },
  ).select(applicantFields).lean();
  if (!application) return fail(res, 404, 'Application not found.');
  return reply(res, application);
}));

adminCareers.get('/jobs/:jobId/applications/:applicationId/resume', asyncRoute(async (req, res) => {
  const { jobId, applicationId } = req.params;
  const application = await CareerApplication.findOne({ _id: applicationId, jobId }).select('resumeName resume');
  if (!application?.resume) return fail(res, 404, 'Resume not found.');

  res.set('X-Content-Type-Options', 'nosniff');
  return res.attachment(application.resumeName).send(application.resume);
}));

module.exports = { publicCareers, adminCareers };
